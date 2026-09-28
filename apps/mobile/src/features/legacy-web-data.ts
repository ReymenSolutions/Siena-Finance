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

export interface LegacyWebData {
  readonly path: string;
  readonly noAccount: boolean;
  readonly ledger: Uint8Array;
  /** Its preferences database, when found (Frecuentes live there). */
  readonly kv: Uint8Array | null;
}

async function poolFiles(): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return out;
  let dir: FileSystemDirectoryHandle;
  try {
    dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('expo-sqlite');
  } catch {
    return out; // never used here
  }
  for await (const [, handle] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
    if (handle.kind !== 'file') continue;
    try {
      const file = await (handle as FileSystemFileHandle).getFile();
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
  return out;
}

/** The previous version's data for this account (or from before accounts), if any. */
export async function findLegacyWebData(accountKey: string | null): Promise<LegacyWebData | null> {
  const files = await poolFiles();
  if (files.size === 0) return null;
  const old = files.get('siena.db');
  // The owner from before accounts (no key) always used siena.db: it is theirs.
  if (!accountKey) return old ? { path: 'siena.db', noAccount: false, ledger: old, kv: files.get('ExpoSQLiteStorage') ?? null } : null;
  const mine = files.get(`siena-${accountKey}.db`);
  if (mine) return { path: `siena-${accountKey}.db`, noAccount: false, ledger: mine, kv: files.get(`siena-kv-${accountKey}`) ?? null };
  if (old) return { path: 'siena.db', noAccount: true, ledger: old, kv: files.get('ExpoSQLiteStorage') ?? null };
  return null;
}
