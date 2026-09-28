import type { Database, SqlJsStatic } from 'sql.js';
import type { SqlDriver, SqlRow, SqlValue } from '@siena/storage-sqlite';
import { migrate, SqliteStore } from '@siena/storage-sqlite';
import { diag } from '../features/diag';

/**
 * Web: the local copy of the ledger is SQLite in memory (sql.js, on the page's
 * own thread: no worker, no shared memory, no files another tab could hold),
 * saved to IndexedDB shortly after every change and when the page is hidden,
 * so Siena opens offline. The server is the source of truth (account sync,
 * docs/adr/0003); this copy is a cache.
 *
 * Replaces expo-sqlite's OPFS storage on the web, which froze on iPhone
 * (WebKit) and let only one tab open the data.
 */

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const SAVE_AFTER_MS = 800;

function toBind(value: SqlValue): string | number | null {
  if (typeof value === 'bigint') {
    if (value > MAX_SAFE || value < -MAX_SAFE) throw new Error('Monto fuera de rango');
    return Number(value);
  }
  return value;
}

// ---------------------------------------------------------------- sql.js

let engine: Promise<SqlJsStatic> | null = null;

/** Loads sql.js from /sqljs/ (copied there at build time: scripts/copy-sqljs.mjs). */
export function loadSqlJs(): Promise<SqlJsStatic> {
  engine ??= new Promise<SqlJsStatic>((resolve, reject) => {
    const init = () => {
      const factory = (window as unknown as { initSqlJs?: (config: { locateFile: (f: string) => string }) => Promise<SqlJsStatic> }).initSqlJs;
      if (!factory) return reject(new Error('No se pudo cargar el motor de datos (sql.js)'));
      factory({ locateFile: (file) => `/sqljs/${file}` }).then(resolve, reject);
    };
    if ((window as unknown as { initSqlJs?: unknown }).initSqlJs) return init();
    const script = document.createElement('script');
    script.src = '/sqljs/sql-wasm-browser.js';
    script.async = true;
    script.onload = init;
    script.onerror = () => reject(new Error('No se pudo descargar el motor de datos (sql.js)'));
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    engine = null;
    throw error;
  });
  return engine;
}

// ---------------------------------------------------------------- IndexedDB

const IDB_NAME = 'siena';
const IDB_STORE = 'databases';

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB'));
  });
}

async function idbGet(key: string): Promise<Uint8Array | null> {
  const db = await idb();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as Uint8Array | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB'));
    });
  } finally {
    db.close();
  }
}

async function idbPut(key: string, value: Uint8Array | null): Promise<void> {
  const db = await idb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      if (value) tx.objectStore(IDB_STORE).put(value, key);
      else tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB'));
    });
  } finally {
    db.close();
  }
}

/** Deletes a saved local copy (erase this device). */
export function deleteLocalCopy(name: string): Promise<void> {
  return idbPut(name, null);
}

// ---------------------------------------------------------------- driver

interface WebDb {
  readonly driver: SqlDriver;
  /** Saves the copy now (on hide, before sign-out). */
  flush(): Promise<void>;
}

function driverFor(db: Database, onWrite: () => void, txDepth: { n: number }): SqlDriver {
  const all = (sql: string, params: readonly SqlValue[] = []): SqlRow[] => {
    const stmt = db.prepare(sql);
    try {
      stmt.bind(params.map(toBind));
      const rows: SqlRow[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as SqlRow);
      return rows;
    } finally {
      stmt.free();
    }
  };
  return {
    exec: (sql) => {
      const s = sql.trim().toUpperCase();
      if (s.startsWith('BEGIN')) txDepth.n++;
      db.exec(sql);
      if (s.startsWith('COMMIT') || s.startsWith('ROLLBACK') || s.startsWith('END')) txDepth.n = Math.max(0, txDepth.n - 1);
      onWrite();
    },
    run: (sql, params = []) => {
      db.run(sql, params.map(toBind));
      const changes = db.getRowsModified();
      if (changes > 0) onWrite();
      return { changes };
    },
    get: (sql, params = []) => all(sql, params)[0],
    all,
    transaction: (fn) => {
      db.exec('BEGIN');
      txDepth.n++;
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      } finally {
        txDepth.n = Math.max(0, txDepth.n - 1);
        onWrite();
      }
    },
  };
}

function openWebDb(SQL: SqlJsStatic, name: string, bytes: Uint8Array | null): WebDb {
  const db = bytes ? new SQL.Database(bytes) : new SQL.Database();
  db.exec('PRAGMA foreign_keys = ON;');
  const tx = { n: 0 };
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  let saving: Promise<void> = Promise.resolve();

  const save = (): Promise<void> => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!dirty) return saving;
    // Never in the middle of a transaction: try again right after it.
    if (tx.n > 0) {
      schedule();
      return saving;
    }
    dirty = false;
    // export() closes and reopens the database: foreign keys must be turned on again.
    const snapshot = db.export();
    db.exec('PRAGMA foreign_keys = ON;');
    saving = saving.then(() => idbPut(name, snapshot)).catch((e: unknown) => {
      dirty = true;
      diag('no se pudo guardar la copia local', e);
    });
    return saving;
  };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void save(), SAVE_AFTER_MS);
  };
  const onWrite = () => {
    dirty = true;
    schedule();
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && void save());
    window.addEventListener('pagehide', () => void save());
  }
  return { driver: driverFor(db, onWrite, tx), flush: save };
}

const open = new Map<string, WebDb>();

/** Saves every open local copy now (before signing out or erasing). */
export async function flushLocalCopies(): Promise<void> {
  await Promise.all([...open.values()].map((d) => d.flush()));
}

export async function openStore(name = 'siena.db'): Promise<SqliteStore> {
  const SQL = await loadSqlJs();
  let web = open.get(name);
  if (!web) {
    const bytes = await idbGet(name).catch((e: unknown) => {
      diag('no se pudo leer la copia local', e);
      return null;
    });
    web = openWebDb(SQL, name, bytes);
    open.set(name, web);
    diag(bytes ? `copia local abierta (${Math.round(bytes.length / 1024)} KB)` : 'copia local nueva');
  }
  migrate(web.driver);
  return new SqliteStore(web.driver);
}

/** The personal space found in a database copied from elsewhere. */
export interface SnapshotOwner {
  readonly userId: string;
  readonly workspaceId: string;
  readonly baseCurrency: string;
  readonly displayName: string;
}

/**
 * Opens a raw SQLite file (bytes) in memory, apart from the app's own copy:
 * used to read the data the previous version kept in the browser's OPFS
 * storage, for migration. Nothing is saved from it.
 */
export async function openSnapshot(bytes: Uint8Array): Promise<{ store: SqliteStore; owner: SnapshotOwner | null }> {
  const SQL = await loadSqlJs();
  const db = new SQL.Database(bytes);
  db.exec('PRAGMA foreign_keys = ON;');
  const driver = driverFor(db, () => undefined, { n: 0 });
  migrate(driver);
  const row = driver.get(
    `SELECT w.id AS workspace_id, w.base_currency, w.created_by, u.display_name
       FROM workspaces w LEFT JOIN users u ON u.id = w.created_by
      WHERE w.kind = 'PERSONAL' AND w.deleted_at IS NULL ORDER BY w.created_at LIMIT 1`,
  );
  const owner = row
    ? { userId: String(row.created_by), workspaceId: String(row.workspace_id), baseCurrency: String(row.base_currency), displayName: String(row.display_name ?? '') }
    : null;
  return { store: new SqliteStore(driver), owner };
}

/** Key → value of a preferences database copied from the old browser storage. */
export async function readKvSnapshot(bytes: Uint8Array): Promise<Map<string, string>> {
  const SQL = await loadSqlJs();
  const db = new SQL.Database(bytes);
  try {
    const rows = db.exec('SELECT key, value FROM storage')[0]?.values ?? [];
    return new Map(rows.map(([k, v]) => [String(k), String(v ?? '')]));
  } catch {
    return new Map();
  } finally {
    db.close();
  }
}
