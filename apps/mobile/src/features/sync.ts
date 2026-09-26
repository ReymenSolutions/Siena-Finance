import type { AccessContext, Backup, SienaServices, VaultEnvelope, VaultKey } from '@siena/domain';
import { base64ToBytes, bytesToBase64, deriveVaultKey, openVault, parseBackup, sealVault, serializeBackup } from '@siena/domain';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import * as SecureStore from 'expo-secure-store';
import Storage from 'expo-sqlite/kv-store';
import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { useSession } from '../data/session';
import { isPaired, RelayError, syncCall } from './shortcuts-relay';

/**
 * Encrypted sync through your own Siena server (Alpha 0.5, docs/sync.md).
 *
 * The whole workspace travels as one sealed envelope (the same JSON as a
 * backup, encrypted on the phone). Each device downloads the latest version,
 * merges it into its local data (last change wins per row; deletions travel as
 * soft deletes), then uploads its merged copy. The server only sees ciphertext
 * and uses versions so two devices never overwrite each other blindly.
 *
 * Only the derived key is kept (keychain), never the passphrase.
 */

const KEY = 'siena.sync.key';
const STATE = 'siena.sync.state';
const EVERY_MS = 2 * 60_000;

interface SyncState {
  readonly enabled: boolean;
  readonly version: number | null;
  readonly lastSyncAt: string | null;
  /** Hash of the last uploaded data, so unchanged data is not re-uploaded. */
  readonly dataHash: string | null;
}

export interface VersionMeta {
  readonly version: number;
  readonly deviceName: string;
  readonly size: number;
  readonly createdAt: string;
}

interface RemoteVault {
  readonly latest: VersionMeta | null;
  readonly envelope?: VaultEnvelope;
}

export interface SyncResult {
  readonly version: number;
  /** Rows written locally from other devices. */
  readonly received: number;
  readonly uploaded: boolean;
  readonly at: string;
}

const EMPTY_STATE: SyncState = { enabled: false, version: null, lastSyncAt: null, dataHash: null };

export function syncState(): SyncState {
  try {
    const raw = Storage.getItemSync(STATE);
    return raw ? { ...EMPTY_STATE, ...(JSON.parse(raw) as Partial<SyncState>) } : EMPTY_STATE;
  } catch {
    return EMPTY_STATE;
  }
}

function saveState(patch: Partial<SyncState>): SyncState {
  const next = { ...syncState(), ...patch };
  Storage.setItemSync(STATE, JSON.stringify(next));
  return next;
}

async function readKey(): Promise<VaultKey | null> {
  try {
    const raw = Platform.OS === 'web' ? await Storage.getItemAsync(KEY) : await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    const k = JSON.parse(raw) as { key: string; salt: string; iterations: number };
    return { key: base64ToBytes(k.key), salt: k.salt, iterations: k.iterations };
  } catch {
    return null;
  }
}

async function writeKey(k: VaultKey | null): Promise<void> {
  const raw = k ? JSON.stringify({ key: bytesToBase64(k.key), salt: k.salt, iterations: k.iterations }) : null;
  if (Platform.OS === 'web') {
    if (raw) await Storage.setItemAsync(KEY, raw);
    else await Storage.removeItemAsync(KEY);
  } else if (raw) {
    await SecureStore.setItemAsync(KEY, raw, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  } else {
    await SecureStore.deleteItemAsync(KEY);
  }
}

export async function hasSyncKey(): Promise<boolean> {
  return (await readKey()) !== null;
}

/** Does the server already hold a vault (another device set it up)? */
export async function remoteVault(): Promise<VersionMeta | null> {
  return (await syncCall<RemoteVault>('/vault')).latest;
}

export async function vaultHistory(): Promise<VersionMeta[]> {
  return (await syncCall<{ versions: VersionMeta[] }>('/vault/history')).versions;
}

/** Hash of the content only (not the export time): unchanged data is not re-uploaded. */
function hashData(backup: Backup): string {
  return bytesToBase64(sha256(utf8ToBytes(serializeBackup({ ...backup, exportedAt: '' }))));
}

function decrypt(k: VaultKey, envelope: VaultEnvelope): Backup {
  if (envelope.kdf.salt !== k.salt || envelope.kdf.iterations !== k.iterations) {
    throw new RelayError(0, 'La frase secreta cambió en otro dispositivo. Vuelve a escribirla en Sincronización.');
  }
  let text: string;
  try {
    text = openVault(k, envelope);
  } catch {
    throw new RelayError(0, 'No pudimos descifrar los datos del servidor con tu frase secreta.');
  }
  return parseBackup(text);
}

/**
 * First device: creates the key (new salt). Joining device: derives it with the
 * server's salt and checks it opens the latest version before keeping it.
 * PBKDF2 is slow on purpose; it runs once per device.
 */
export async function setUpSync(services: SienaServices, ctx: AccessContext, passphrase: string): Promise<SyncResult | null> {
  const remote = await syncCall<RemoteVault>('/vault?data=1');
  let key: VaultKey;
  if (remote.envelope) {
    key = await deriveVaultKey(passphrase, remote.envelope.kdf.salt, remote.envelope.kdf.iterations);
    const incoming = decrypt(key, remote.envelope);
    await dropSeededDuplicates(services, ctx, incoming);
  } else {
    key = await deriveVaultKey(passphrase);
  }
  await writeKey(key);
  saveState({ enabled: true, version: null, dataHash: null });
  return syncNow(services, ctx, { force: true });
}

/**
 * A device that joins has its own freshly seeded default categories (with
 * different ids). Unused local ones that match a category from the server by
 * name and kind are removed so the merge does not duplicate them.
 */
async function dropSeededDuplicates(services: SienaServices, ctx: AccessContext, incoming: Backup): Promise<void> {
  const remote = new Set(incoming.data.categories.filter((c) => c.deletedAt === null).map((c) => `${c.kind}:${c.name.toLowerCase()}`));
  const remoteIds = new Set(incoming.data.categories.map((c) => c.id as string));
  const local = await services.backup.createBackup(ctx);
  const used = new Set<string>();
  for (const t of local.data.transactions) if (t.categoryId) used.add(t.categoryId);
  for (const b of local.data.budgets) for (const id of b.categoryIds) used.add(id);
  for (const r of local.data.recurringRules) if (r.categoryId) used.add(r.categoryId);
  for (const m of local.data.merchantRules) if (m.categoryId) used.add(m.categoryId);
  const candidates = local.data.categories.filter((c) => c.deletedAt === null && !remoteIds.has(c.id) && remote.has(`${c.kind}:${c.name.toLowerCase()}`) && !used.has(c.id));
  // Children first: a parent with live children cannot be deleted.
  for (const c of [...candidates].sort((a, b) => Number(a.parentId === null) - Number(b.parentId === null))) {
    if (local.data.categories.some((x) => x.parentId === c.id && x.deletedAt === null && !candidates.includes(x))) continue;
    await services.categories.deleteCategory(ctx, c.id).catch(() => undefined);
  }
}

let inFlight: Promise<SyncResult | null> | null = null;

/**
 * Download → merge → upload. Retries when another device uploaded in between
 * (409). Does nothing when sync is off, unpaired, or ran recently (unless
 * `force`).
 */
export function syncNow(services: SienaServices, ctx: AccessContext, { force = false } = {}): Promise<SyncResult | null> {
  inFlight ??= (async () => {
    try {
      const state = syncState();
      if (!state.enabled || !(await isPaired())) return null;
      if (!force && state.lastSyncAt && Date.now() - Date.parse(state.lastSyncAt) < EVERY_MS) return null;
      const key = await readKey();
      if (!key) throw new RelayError(0, 'Escribe tu frase secreta en Sincronización para continuar.');
      let received = 0;
      for (let attempt = 0; attempt < 3; attempt++) {
        const remote = await syncCall<RemoteVault>('/vault?data=1');
        if (remote.envelope && remote.latest && remote.latest.version !== state.version) {
          received += (await services.backup.restoreBackup(ctx, decrypt(key, remote.envelope))).totalWritten;
        }
        const local = await services.backup.createBackup(ctx, { app: 'Siena sync', schemaVersion: 2 });
        const hash = hashData(local);
        const at = new Date().toISOString();
        if (remote.latest && hash === state.dataHash && remote.latest.version === state.version) {
          saveState({ lastSyncAt: at });
          return { version: remote.latest.version, received, uploaded: false, at };
        }
        const envelope = sealVault(key, serializeBackup(local));
        try {
          const put = await syncCall<{ version: number }>('/vault', { method: 'PUT', body: { baseVersion: remote.latest?.version ?? null, envelope } });
          saveState({ version: put.version, lastSyncAt: at, dataHash: hash });
          return { version: put.version, received, uploaded: true, at };
        } catch (e) {
          if (e instanceof RelayError && e.status === 409) continue;
          throw e;
        }
      }
      throw new RelayError(409, 'Otro dispositivo está sincronizando. Intenta de nuevo en un momento.');
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

export async function disableSync(): Promise<void> {
  await writeKey(null);
  saveState({ ...EMPTY_STATE });
}

/** One past version, decrypted, to save as a regular backup file. */
export async function downloadVersion(version: number): Promise<Backup> {
  const key = await readKey();
  if (!key) throw new RelayError(0, 'Escribe tu frase secreta en Sincronización para continuar.');
  const res = await syncCall<RemoteVault>(`/vault/history/${version}`);
  if (!res.envelope) throw new RelayError(404, 'Versión no encontrada');
  return decrypt(key, res.envelope);
}

const POLL_MS = 30_000;
const UPLOAD_DELAY_MS = 4_000;

/**
 * Keeps devices close to real time without push: while Siena is open it asks
 * the server every 30 s whether another device uploaded (metadata only, a few
 * bytes) and then merges; local changes are uploaded a few seconds after they
 * are made; and it syncs when the app returns to the foreground. Renders nothing.
 */
export function SyncAgent(): null {
  const session = useSession();
  const ready = session.status === 'ready' && !!session.ctx;
  const ref = useRef(session);
  const ownRefresh = useRef(false);
  const lastVersion = useRef<number | null>(null);
  useEffect(() => {
    ref.current = session;
  });

  const run = useCallback(async (force: boolean) => {
    const s = ref.current;
    if (!s.ctx || !syncState().enabled) return;
    try {
      const r = await syncNow(s.services, s.ctx, { force });
      if (r && r.received > 0) {
        ownRefresh.current = true;
        s.refresh();
      }
    } catch {
      // Offline or server down: the next attempt catches up, nothing is lost.
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    void run(false);
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active' || !syncState().enabled) return;
      void remoteVault()
        .then((latest) => (latest && latest.version !== syncState().version ? run(true) : undefined))
        .catch(() => undefined);
    }, POLL_MS);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && void run(false));
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [ready, run]);

  // Every local write bumps session.version: upload shortly after (debounced).
  useEffect(() => {
    if (!ready) return;
    const first = lastVersion.current === null;
    lastVersion.current = session.version;
    if (first) return;
    if (ownRefresh.current) {
      ownRefresh.current = false;
      return;
    }
    if (!syncState().enabled) return;
    const timer = setTimeout(() => void run(true), UPLOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [ready, session.version, run]);

  return null;
}
