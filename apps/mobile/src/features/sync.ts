import type { AccessContext, Backup, SienaServices, VaultEnvelope, VaultKey } from '@siena/domain';
import { base64ToBytes, bytesToBase64, deriveVaultKey, openVault, parseBackup, sealVault, serializeBackup } from '@siena/domain';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import * as SecureStore from 'expo-secure-store';
import Storage from 'expo-sqlite/kv-store';
import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { useSession } from '../data/session';
import { setSpaceReadOnly } from '../data/space-roles';
import type { DeviceCredentials } from './shortcuts-relay';
import { credentialCall, isPaired, RelayError, syncCall } from './shortcuts-relay';

/**
 * Encrypted sync through your own Siena server (Alpha 0.5, docs/adr/0002).
 *
 * The whole workspace travels as one sealed envelope (the same JSON as a
 * backup, encrypted on the phone). Each device downloads the latest version,
 * merges it into its local data (last change wins per row; deletions travel as
 * soft deletes), then uploads its merged copy. The server only sees ciphertext
 * and uses versions so two devices never overwrite each other blindly.
 *
 * Each workspace syncs on its own channel: the personal one with the phone's
 * paired credential and a passphrase; a shared space with the credential and
 * random secret that came with its invitation (see features/spaces.ts).
 * Only derived keys and credentials are kept (keychain), never passphrases.
 */

const KEY = 'siena.sync.key';
const STATE = 'siena.sync.state';
const SPACES = 'siena.spaces';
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
  /** This device's access, as decided by the server. */
  readonly role?: 'OWNER' | 'EDITOR' | 'VIEWER';
}

export interface SyncResult {
  readonly version: number;
  /** Rows written locally from other devices. */
  readonly received: number;
  readonly uploaded: boolean;
  readonly at: string;
  /** The server changed this device's access to the space (reopen it). */
  readonly roleChanged?: boolean;
}

/** A shared space's connection, kept in the keychain. `secret` encrypts its data. */
export interface SpaceConfig extends DeviceCredentials {
  readonly spaceId: string;
  readonly secret: string;
}

const EMPTY_STATE: SyncState = { enabled: false, version: null, lastSyncAt: null, dataHash: null };

// --- Secure storage (keychain; the browser's storage on web).

async function secureGet(key: string): Promise<string | null> {
  try {
    return Platform.OS === 'web' ? await Storage.getItemAsync(key) : await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function secureSet(key: string, value: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (value) await Storage.setItemAsync(key, value);
    else await Storage.removeItemAsync(key);
  } else if (value) {
    await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  } else {
    await SecureStore.deleteItemAsync(key);
  }
}

// --- Which workspaces are shared spaces (not secret; lets state be read synchronously).

export function sharedSpaceIds(): string[] {
  try {
    return JSON.parse(Storage.getItemSync(SPACES) ?? '[]') as string[];
  } catch {
    return [];
  }
}

function isShared(workspaceId: string): boolean {
  return sharedSpaceIds().includes(workspaceId);
}

const stateKey = (workspaceId: string) => (isShared(workspaceId) ? `${STATE}.${workspaceId}` : STATE);
const keyKey = (workspaceId: string) => (isShared(workspaceId) ? `${KEY}.${workspaceId}` : KEY);
const spaceKey = (workspaceId: string) => `siena.space.${workspaceId}`;

export function syncState(workspaceId: string): SyncState {
  try {
    const raw = Storage.getItemSync(stateKey(workspaceId));
    return raw ? { ...EMPTY_STATE, ...(JSON.parse(raw) as Partial<SyncState>) } : EMPTY_STATE;
  } catch {
    return EMPTY_STATE;
  }
}

function saveState(workspaceId: string, patch: Partial<SyncState>): SyncState {
  const next = { ...syncState(workspaceId), ...patch };
  Storage.setItemSync(stateKey(workspaceId), JSON.stringify(next));
  return next;
}

async function readKey(workspaceId: string): Promise<VaultKey | null> {
  const raw = await secureGet(keyKey(workspaceId));
  if (!raw) return null;
  try {
    const k = JSON.parse(raw) as { key: string; salt: string; iterations: number };
    return { key: base64ToBytes(k.key), salt: k.salt, iterations: k.iterations };
  } catch {
    return null;
  }
}

async function writeKey(workspaceId: string, k: VaultKey | null): Promise<void> {
  await secureSet(keyKey(workspaceId), k ? JSON.stringify({ key: bytesToBase64(k.key), salt: k.salt, iterations: k.iterations }) : null);
}

export async function spaceConfig(workspaceId: string): Promise<SpaceConfig | null> {
  const raw = await secureGet(spaceKey(workspaceId));
  return raw ? (JSON.parse(raw) as SpaceConfig) : null;
}

/** Registers (or forgets, with null) a workspace as a synced shared space. */
export async function saveSpace(workspaceId: string, config: SpaceConfig | null, key?: VaultKey): Promise<void> {
  await secureSet(spaceKey(workspaceId), config ? JSON.stringify(config) : null);
  const ids = new Set(sharedSpaceIds());
  if (config) ids.add(workspaceId);
  if (config) Storage.setItemSync(SPACES, JSON.stringify([...ids]));
  if (key) await writeKey(workspaceId, key);
  if (config) {
    saveState(workspaceId, { enabled: true, version: null, dataHash: null });
  } else {
    await writeKey(workspaceId, null);
    Storage.removeItemSync(stateKey(workspaceId));
    ids.delete(workspaceId);
    Storage.setItemSync(SPACES, JSON.stringify([...ids]));
  }
}

// --- Channels.

interface Channel {
  readonly shared: boolean;
  call<T>(path: string, init?: { method?: 'GET' | 'PUT'; body?: unknown }): Promise<T>;
}

async function channel(workspaceId: string): Promise<Channel | null> {
  if (!isShared(workspaceId)) return (await isPaired()) ? { shared: false, call: (path, init) => syncCall(path, init) } : null;
  const config = await spaceConfig(workspaceId);
  if (!config) return null;
  return { shared: true, call: (path, init) => credentialCall(config, `/api/sync/v1/spaces/${config.spaceId}${path}`, init) };
}

async function requireChannel(workspaceId: string): Promise<Channel> {
  const c = await channel(workspaceId);
  if (!c) throw new RelayError(401, 'Este dispositivo aún no está conectado al servidor de Siena');
  return c;
}

export async function hasSyncKey(workspaceId: string): Promise<boolean> {
  return (await readKey(workspaceId)) !== null;
}

/** Latest version on the server (metadata only, a few bytes). */
export async function remoteVault(workspaceId: string): Promise<VersionMeta | null> {
  return (await (await requireChannel(workspaceId)).call<RemoteVault>('/vault')).latest;
}

export async function vaultHistory(workspaceId: string): Promise<VersionMeta[]> {
  return (await (await requireChannel(workspaceId)).call<{ versions: VersionMeta[] }>('/vault/history')).versions;
}

/** Hash of the content only (not the export time): unchanged data is not re-uploaded. */
function hashData(backup: Backup): string {
  return bytesToBase64(sha256(utf8ToBytes(serializeBackup({ ...backup, exportedAt: '' }))));
}

export function decryptVault(k: VaultKey, envelope: VaultEnvelope): Backup {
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
 * Personal space. First device: creates the key (new salt). Joining device:
 * derives it with the server's salt and checks it opens the latest version
 * before keeping it. PBKDF2 is slow on purpose; it runs once per device.
 */
export async function setUpSync(services: SienaServices, ctx: AccessContext, passphrase: string): Promise<SyncResult | null> {
  const ws = ctx.workspaceId;
  const remote = await syncCall<RemoteVault>('/vault?data=1');
  let key: VaultKey;
  if (remote.envelope) {
    key = await deriveVaultKey(passphrase, remote.envelope.kdf.salt, remote.envelope.kdf.iterations);
    const incoming = decryptVault(key, remote.envelope);
    await dropSeededDuplicates(services, ctx, incoming);
  } else {
    key = await deriveVaultKey(passphrase);
  }
  await writeKey(ws, key);
  saveState(ws, { enabled: true, version: null, dataHash: null });
  return syncNow(services, ctx, { force: true });
}

/**
 * A device that joins has its own freshly seeded default categories (with
 * different ids). Unused local ones that match a category from the server by
 * name and kind are removed so the merge does not duplicate them.
 */
export async function dropSeededDuplicates(services: SienaServices, ctx: AccessContext, incoming: Backup): Promise<void> {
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

const inFlight = new Map<string, Promise<SyncResult | null>>();

/**
 * Download → merge → upload for the workspace in `ctx`. Retries when another
 * device uploaded in between (409). Does nothing when sync is off for it, it
 * has no connection, or it ran recently (unless `force`).
 */
export function syncNow(services: SienaServices, ctx: AccessContext, { force = false } = {}): Promise<SyncResult | null> {
  const ws = ctx.workspaceId;
  const running = inFlight.get(ws);
  if (running) return running;
  const job = (async () => {
    try {
      const state = syncState(ws);
      if (!state.enabled) return null;
      const ch = await channel(ws);
      if (!ch) return null;
      if (!force && state.lastSyncAt && Date.now() - Date.parse(state.lastSyncAt) < EVERY_MS) return null;
      const key = await readKey(ws);
      if (!key) throw new RelayError(0, 'Escribe tu frase secreta en Sincronización para continuar.');
      let received = 0;
      let roleChanged = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        const remote = await ch.call<RemoteVault>('/vault?data=1');
        if (ch.shared && remote.role) roleChanged = setSpaceReadOnly(ws, remote.role === 'VIEWER') || roleChanged;
        if (remote.envelope && remote.latest && remote.latest.version !== state.version) {
          received += (await services.backup.restoreBackup(ctx, decryptVault(key, remote.envelope), { adoptAuthors: ch.shared })).totalWritten;
        }
        if (remote.role === 'VIEWER') {
          // Read-only: receive only (the server would refuse an upload anyway).
          const at = new Date().toISOString();
          saveState(ws, { version: remote.latest?.version ?? null, lastSyncAt: at });
          return { version: remote.latest?.version ?? 0, received, uploaded: false, at, roleChanged };
        }
        const local = await services.backup.createBackup(ctx, { app: 'Siena sync', schemaVersion: 2 });
        const hash = hashData(local);
        const at = new Date().toISOString();
        if (remote.latest && hash === state.dataHash && remote.latest.version === state.version) {
          saveState(ws, { lastSyncAt: at });
          return { version: remote.latest.version, received, uploaded: false, at, roleChanged };
        }
        const envelope = sealVault(key, serializeBackup(local));
        try {
          const put = await ch.call<{ version: number }>('/vault', { method: 'PUT', body: { baseVersion: remote.latest?.version ?? null, envelope } });
          saveState(ws, { version: put.version, lastSyncAt: at, dataHash: hash });
          return { version: put.version, received, uploaded: true, at, roleChanged };
        } catch (e) {
          if (e instanceof RelayError && e.status === 409) continue;
          throw e;
        }
      }
      throw new RelayError(409, 'Otro dispositivo está sincronizando. Intenta de nuevo en un momento.');
    } finally {
      inFlight.delete(ws);
    }
  })();
  inFlight.set(ws, job);
  return job;
}

export async function disableSync(workspaceId: string): Promise<void> {
  await writeKey(workspaceId, null);
  saveState(workspaceId, { ...EMPTY_STATE });
}

/** One past version, decrypted, to save as a regular backup file. */
export async function downloadVersion(workspaceId: string, version: number): Promise<Backup> {
  const key = await readKey(workspaceId);
  if (!key) throw new RelayError(0, 'Escribe tu frase secreta en Sincronización para continuar.');
  const res = await (await requireChannel(workspaceId)).call<RemoteVault>(`/vault/history/${version}`);
  if (!res.envelope) throw new RelayError(404, 'Versión no encontrada');
  return decryptVault(key, res.envelope);
}

const POLL_MS = 30_000;
const UPLOAD_DELAY_MS = 4_000;

/**
 * Keeps devices close to real time without push: while Siena is open it asks
 * the server every 30 s whether another device uploaded (metadata only, a few
 * bytes) and then merges; local changes are uploaded a few seconds after they
 * are made; and it syncs when the app returns to the foreground. Works on the
 * workspace currently open. Renders nothing.
 */
export function SyncAgent(): null {
  const session = useSession();
  const ws = session.ctx?.workspaceId ?? null;
  const ref = useRef(session);
  const ownRefresh = useRef(false);
  const lastVersion = useRef<number | null>(null);
  useEffect(() => {
    ref.current = session;
  });

  const run = useCallback(async (force: boolean) => {
    const s = ref.current;
    const ctx = s.syncCtx;
    if (!ctx || !syncState(ctx.workspaceId).enabled) return;
    try {
      const r = await syncNow(s.services, ctx, { force });
      if (r?.roleChanged) await s.reenter();
      else if (r && r.received > 0) {
        ownRefresh.current = true;
        s.refresh();
      }
    } catch {
      // Offline or server down: the next attempt catches up, nothing is lost.
    }
  }, []);

  useEffect(() => {
    if (!ws) return;
    lastVersion.current = null;
    void run(false);
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active' || !syncState(ws).enabled) return;
      void remoteVault(ws)
        .then((latest) => (latest && latest.version !== syncState(ws).version ? run(true) : undefined))
        .catch(() => undefined);
    }, POLL_MS);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && void run(false));
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [ws, run]);

  // Every local write bumps session.version: upload shortly after (debounced).
  useEffect(() => {
    if (!ws) return;
    const first = lastVersion.current === null;
    lastVersion.current = session.version;
    if (first) return;
    if (ownRefresh.current) {
      ownRefresh.current = false;
      return;
    }
    if (!syncState(ws).enabled) return;
    const timer = setTimeout(() => void run(true), UPLOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [ws, session.version, run]);

  return null;
}
