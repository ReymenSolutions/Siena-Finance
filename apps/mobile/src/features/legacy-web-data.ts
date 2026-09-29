import { Platform } from 'react-native';
import { diag } from './diag';

/**
 * Web: data the previous version kept in the browser's private files (OPFS,
 * expo-sqlite's AccessHandlePool). Each pool file starts with a 4 KB header
 * holding the database path; the SQLite file follows unchanged. It is read
 * without locking it (File snapshot), never modified or deleted here.
 *
 * Found per account: `siena-<account key>.db` (this account's ledger) and
 * `siena-kv-<account key>` (its preferences, including Frecuentes); the owner
 * from before accounts (no key) used `siena.db`. For anyone else, a
 * `siena.db` is reported as `noAccount`, so the app asks before tying it to
 * whoever signed in. Other accounts' files are ignored.
 */

const HEADER = 4096;
/** WebKit can leave these files locked by a closed page: never wait on them for long. */
const FILE_MS = 3000;
const SCAN_MS = 8000;

function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what}: sin respuesta en ${ms / 1000} s`)), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

export interface LegacyWebData {
  readonly path: string;
  readonly noAccount: boolean;
  readonly ledger: Uint8Array;
  /** Its preferences database, when found (Frecuentes live there). */
  readonly kv: Uint8Array | null;
}

async function poolFiles(out: Map<string, Uint8Array>): Promise<void> {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return;
  let dir: FileSystemDirectoryHandle;
  try {
    dir = await within(navigator.storage.getDirectory().then((root) => root.getDirectoryHandle('expo-sqlite')), FILE_MS, 'almacenamiento anterior');
  } catch {
    return; // never used here
  }
  const handles: FileSystemFileHandle[] = [];
  for await (const [, handle] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    if (handle.kind === 'file') handles.push(handle as FileSystemFileHandle);
  }
  for (const handle of handles) {
    try {
      const file = await within(handle.getFile(), FILE_MS, 'archivo anterior');
      if (file.size <= HEADER) continue;
      const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
      const end = head.indexOf(0);
      const path = new TextDecoder().decode(head.subarray(0, end < 0 ? head.length : end));
      if (!path || /-journal$|-wal$|-shm$/.test(path)) continue;
      const bytes = new Uint8Array(await file.slice(HEADER).arrayBuffer());
      // A real SQLite file starts with this magic string.
      if (new TextDecoder().decode(bytes.subarray(0, 15)) !== 'SQLite format 3') continue;
      out.set(path.replace(/^\//, ''), bytes);
    } catch (e) {
      diag('no se pudo leer un archivo del almacenamiento anterior', e);
    }
  }
}

/** The previous version's data for this account (or from before accounts), if any. */
export async function findLegacyWebData(accountKey: string | null): Promise<LegacyWebData | null> {
  const files = new Map<string, Uint8Array>();
  // Whatever was read in time counts; a stuck file never blocks opening Siena.
  await within(poolFiles(files), SCAN_MS, 'almacenamiento anterior').catch((e: unknown) => diag('búsqueda de datos anteriores incompleta', e));
  diag('datos anteriores', files.size ? [...files.keys()].map((k) => k.replace(/^siena-(kv-)?[^.]{6,}/, 'siena-$1<cuenta>')).join(', ') : 'ninguno');
  if (files.size === 0) return null;
  const old = files.get('siena.db');
  // The owner from before accounts (no key) always used siena.db: it is theirs.
  if (!accountKey) return old ? { path: 'siena.db', noAccount: false, ledger: old, kv: files.get('ExpoSQLiteStorage') ?? null } : null;
  const mine = files.get(`siena-${accountKey}.db`);
  if (mine) return { path: `siena-${accountKey}.db`, noAccount: false, ledger: mine, kv: files.get(`siena-kv-${accountKey}`) ?? null };
  if (old) return { path: 'siena.db', noAccount: true, ledger: old, kv: files.get('ExpoSQLiteStorage') ?? null };
  return null;
}

/**
 * Whether another Siena account already used this browser (its preferences
 * are here). Then data from before accounts is not offered to whoever signs
 * in now: on a shared computer it most likely belongs to the other person.
 */
export function browserUsedByAnotherAccount(accountKey: string): boolean {
  if (Platform.OS !== 'web' || typeof localStorage === 'undefined') return false;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? '';
      if (k.startsWith('siena-kv-') && !k.startsWith(`siena-kv-${accountKey}:`)) return true;
      // The owner from before accounts keeps its preferences without a key.
      if (k.startsWith('siena-kv:') && k !== 'siena-kv:siena.lastAccount') return true;
    }
  } catch {
    return true;
  }
  return false;
}
