import { Platform } from 'react-native';
import type { AccountRef } from '../features/shortcuts-relay';
import { accountRef, mainCredentials } from '../features/shortcuts-relay';
import { deviceStorage, selectAccountStorage } from './kv';

const LAST = 'siena.lastAccount';

/**
 * Which account's data this device opens (docs/security.md §2): on the web,
 * whoever holds the session cookie; on a phone, the account it signed in
 * with. Each account gets its own local database and settings, so two people
 * using the same browser never see each other's finances. Offline, the last
 * account used on this device.
 */
export async function resolveLocalAccount(): Promise<{ account: AccountRef | null; dbName: string }> {
  let account: AccountRef | null = null;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    account = await webAccount();
  } else {
    account = (await mainCredentials().catch(() => null))?.account ?? null;
  }
  selectAccountStorage(account?.key ?? null);
  return { account, dbName: account?.key ? `siena-${account.key}.db` : 'siena.db' };
}

async function webAccount(): Promise<AccountRef | null> {
  // Async: on the web the storage may not be open yet, and a first synchronous read would block.
  const last = async (): Promise<AccountRef | null> => {
    try {
      const raw = await deviceStorage.getItemAsync(LAST);
      return raw ? (JSON.parse(raw) as AccountRef) : null;
    } catch {
      return null;
    }
  };
  // Offline (installed PWA): no request (it would only fail); the last account that signed in here.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return last();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${window.location.origin}/api/auth/v1/me`, { credentials: 'same-origin', headers: { 'x-siena-request': '1' }, signal: controller.signal }).finally(() => clearTimeout(timer));
    // Always read the body: an unread response keeps the connection open.
    if (res.status === 401 || res.status === 403) {
      await res.text().catch(() => '');
      return null;
    }
    if (!res.ok) {
      await res.text().catch(() => '');
      return last();
    }
    const body = (await res.json()) as { user: Parameters<typeof accountRef>[0] | null };
    const account = body.user ? accountRef(body.user) : null;
    await deviceStorage.setItemAsync(LAST, JSON.stringify(account)).catch(() => undefined);
    return account;
  } catch {
    // Offline (installed PWA): the last account that signed in here.
    return last();
  }
}
