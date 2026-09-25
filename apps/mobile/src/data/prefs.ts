import Storage from 'expo-sqlite/kv-store';

/**
 * Device-level preferences (not synced, not financial data). The local user
 * and workspace ids identify who owns this device's ledger.
 */
export type ThemePref = 'system' | 'light' | 'dark';
export type PrivacyLevel = 'normal' | 'amounts' | 'full';

export interface DevicePrefs {
  userId: string | null;
  workspaceId: string | null;
  theme: ThemePref;
  privacy: PrivacyLevel;
  lockEnabled: boolean;
  /** ISO time of the last JSON backup exported from this device. */
  lastBackupAt: string | null;
  /** "+" menu layout: action ids in display order; ids missing here are hidden. Null = default. */
  addMenu: string[] | null;
}

export const DEFAULT_PREFS: DevicePrefs = { userId: null, workspaceId: null, theme: 'system', privacy: 'normal', lockEnabled: false, lastBackupAt: null, addMenu: null };

const KEYS = {
  userId: 'siena.userId',
  workspaceId: 'siena.workspaceId',
  theme: 'siena.theme',
  privacy: 'siena.privacy',
  lockEnabled: 'siena.lockEnabled',
  lastBackupAt: 'siena.lastBackupAt',
  addMenu: 'siena.addMenu',
} as const;

export function readPrefs(): DevicePrefs {
  const get = (k: string) => {
    try {
      return Storage.getItemSync(k);
    } catch {
      return null;
    }
  };
  return {
    userId: get(KEYS.userId),
    workspaceId: get(KEYS.workspaceId),
    theme: (get(KEYS.theme) as ThemePref | null) ?? 'system',
    privacy: (get(KEYS.privacy) as PrivacyLevel | null) ?? 'normal',
    lockEnabled: get(KEYS.lockEnabled) === '1',
    lastBackupAt: get(KEYS.lastBackupAt),
    addMenu: parseList(get(KEYS.addMenu)),
  };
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
