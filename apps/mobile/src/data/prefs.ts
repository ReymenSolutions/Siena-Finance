import { kv as Storage } from './kv';

/**
 * Device-level preferences (not synced, not financial data). The local user
 * and workspace ids identify who owns this device's ledger.
 */
export type ThemePref = 'system' | 'light' | 'dark';
export type PrivacyLevel = 'normal' | 'amounts' | 'full';
/** When to ask for Face ID again after leaving Siena: minutes in the background, or only on a cold start. */
export type LockTimeout = '0' | '1' | '5' | '15' | 'launch';

export interface DevicePrefs {
  userId: string | null;
  workspaceId: string | null;
  theme: ThemePref;
  privacy: PrivacyLevel;
  lockEnabled: boolean;
  lockTimeout: LockTimeout;
  /** ISO time of the last JSON backup exported from this device. */
  lastBackupAt: string | null;
  /** "+" menu layout: action ids in display order; ids missing here are hidden. Null = default. */
  addMenu: string[] | null;
}

export const DEFAULT_PREFS: DevicePrefs = { userId: null, workspaceId: null, theme: 'system', privacy: 'normal', lockEnabled: false, lockTimeout: '5', lastBackupAt: null, addMenu: null };

const KEYS = {
  userId: 'siena.userId',
  workspaceId: 'siena.workspaceId',
  theme: 'siena.theme',
  privacy: 'siena.privacy',
  lockEnabled: 'siena.lockEnabled',
  lockTimeout: 'siena.lockTimeout',
  lastBackupAt: 'siena.lastBackupAt',
  addMenu: 'siena.addMenu',
} as const;

export function readPrefs(): DevicePrefs {
  return fromValues((k) => {
    try {
      return Storage.getItemSync(k);
    } catch {
      return null;
    }
  });
}

/**
 * Same, through the async API: at startup on the web, the account's store may
 * have just been opened and a first synchronous read can come back empty.
 */
export async function readPrefsAsync(): Promise<DevicePrefs> {
  // A failing read is an error, never «no preferences»: that would show the welcome screen as if this device were new.
  const entries = await Promise.all(Object.values(KEYS).map(async (k) => [k, await Storage.getItemAsync(k)] as const));
  const values = new Map<string, string | null>(entries);
  return fromValues((k) => values.get(k) ?? null);
}

function fromValues(get: (key: string) => string | null): DevicePrefs {
  return {
    userId: get(KEYS.userId),
    workspaceId: get(KEYS.workspaceId),
    theme: (get(KEYS.theme) as ThemePref | null) ?? 'system',
    privacy: (get(KEYS.privacy) as PrivacyLevel | null) ?? 'normal',
    lockEnabled: get(KEYS.lockEnabled) === '1',
    lockTimeout: parseTimeout(get(KEYS.lockTimeout)),
    lastBackupAt: get(KEYS.lastBackupAt),
    addMenu: parseList(get(KEYS.addMenu)),
  };
}

function parseTimeout(raw: string | null): LockTimeout {
  return raw === '0' || raw === '1' || raw === '5' || raw === '15' || raw === 'launch' ? raw : '5';
}

/** Milliseconds in the background before Siena asks again; null = only when it starts. */
export function lockTimeoutMs(t: LockTimeout): number | null {
  return t === 'launch' ? null : Number(t) * 60_000;
}

function parseList(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : null;
  } catch {
    return null;
  }
}

export function writePref<K extends keyof DevicePrefs>(key: K, value: DevicePrefs[K]): void {
  const k = KEYS[key];
  if (value === null) Storage.removeItemSync(k);
  else if (Array.isArray(value)) Storage.setItemSync(k, JSON.stringify(value));
  else Storage.setItemSync(k, typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
}
