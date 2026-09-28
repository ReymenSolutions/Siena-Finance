/**
 * Web: device key-value storage (preferences, sync cursors, UI choices) in
 * localStorage, one namespace per account. It never holds financial records,
 * passwords or session tokens (the session is an HttpOnly cookie).
 *
 * Before, this lived in expo-sqlite's browser storage (OPFS), which only one
 * tab can hold and which froze on iPhone (docs/adr/0003).
 */
export interface KvStore {
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string): void;
  removeItemSync(key: string): void;
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  removeItemAsync(key: string): Promise<void>;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  clearAsync(): Promise<void>;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

class LocalKv implements KvStore {
  constructor(private readonly prefix: string) {}

  getItemSync(key: string): string | null {
    return storage()?.getItem(this.prefix + key) ?? null;
  }
  setItemSync(key: string, value: string): void {
    storage()?.setItem(this.prefix + key, value);
  }
  removeItemSync(key: string): void {
    storage()?.removeItem(this.prefix + key);
  }
  async getItemAsync(key: string) {
    return this.getItemSync(key);
  }
  async setItemAsync(key: string, value: string) {
    this.setItemSync(key, value);
  }
  async removeItemAsync(key: string) {
    this.removeItemSync(key);
  }
  getItem(key: string) {
    return this.getItemAsync(key);
  }
  setItem(key: string, value: string) {
    return this.setItemAsync(key, value);
  }
  removeItem(key: string) {
    return this.removeItemAsync(key);
  }
  async clearAsync() {
    const s = storage();
    if (!s) return;
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(this.prefix)) keys.push(k);
    }
    for (const k of keys) s.removeItem(k);
  }
}

const DEVICE = new LocalKv('siena-kv:');
let current: KvStore = DEVICE;

export function selectAccountStorage(accountKey: string | null): void {
  current = accountKey ? new LocalKv(`siena-kv-${accountKey}:`) : DEVICE;
}

/** Storage shared by every account on this browser (only which account was last used). */
export const deviceStorage: KvStore = DEVICE;

export const kv = new Proxy({} as KvStore, {
  get(_target, key) {
    const value = (current as unknown as Record<string | symbol, unknown>)[key];
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(current) : value;
  },
});
