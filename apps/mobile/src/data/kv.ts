import DefaultStorage, { SQLiteStorage } from 'expo-sqlite/kv-store';

/**
 * Device key-value storage (preferences, sync state, web lock…), one per
 * account: two people signing in on the same browser or phone never see each
 * other's settings. The owner from before accounts keeps the original store.
 * `selectAccountStorage` runs once at startup, before anything reads.
 */
let current: SQLiteStorage = DefaultStorage;

export function selectAccountStorage(accountKey: string | null): void {
  current = accountKey ? new SQLiteStorage(`siena-kv-${accountKey}`) : DefaultStorage;
}

/** Storage shared by every account on this device (only which account was last used). */
export const deviceStorage = DefaultStorage;

export const kv = new Proxy({} as SQLiteStorage, {
  get(_target, key) {
    const value = (current as unknown as Record<string | symbol, unknown>)[key];
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(current) : value;
  },
});
