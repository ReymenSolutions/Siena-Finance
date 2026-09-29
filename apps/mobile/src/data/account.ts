import { Platform } from 'react-native';
import type { AccountRef } from '../features/shortcuts-relay';
import { accountRef, LAST_ACCOUNT, mainCredentials } from '../features/shortcuts-relay';
import { deviceStorage, selectAccountStorage } from './kv';

const LAST = LAST_ACCOUNT;

/**
 * Which account's data this device opens (docs/security.md §2): on the web,
 * whoever holds the session cookie; on a phone, the account it signed in
 * with. Each account gets its own local database and settings, so two people
 * using the same browser never see each other's finances. Offline, the last
 * account used on this device.
 */
export async function resolveLocalAccount(): Promise<{ account: AccountRef | null; dbName: string; signedOut: boolean }> {
  let account: AccountRef | null = null;
  let signedOut = false;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const web = await webAccount();
    account = web.account;
    signedOut = web.signedOut;
  } else {
    account = (await mainCredentials().catch(() => null))?.account ?? null;
  }
  selectAccountStorage(account?.key ?? null);
  return { account, dbName: account?.key ? `siena-${account.key}.db` : 'siena.db', signedOut };
}

/** Set once this browser has talked to a Siena server with accounts (not a local-only copy of the app). */
const SERVER_MODE = 'siena.serverMode';

/**
 * `signedOut`: this browser belongs to a server with accounts and nobody is
 * signed in (or signed out on purpose and the server cannot confirm otherwise).
 * Then no local data opens at all: the owner from before accounts keeps theirs
 * in the unnamed database, which must not open for whoever holds the device.
 */
async function webAccount(): Promise<{ account: AccountRef | null; signedOut: boolean }> {
  // Async: on the web the storage may not be open yet, and a first synchronous read would block.
  const read = async (key: string): Promise<string | null> => {
    try {
      return await deviceStorage.getItemAsync(key);
    } catch {
      return null;
    }
  };
  // Server unreachable (offline, weak signal, restarting): the last account that signed in here,
  // unless it signed out; then, on a server with accounts, nobody.
  const unreachable = async (): Promise<{ account: AccountRef | null; signedOut: boolean }> => {
    const raw = await read(LAST);
    const last = raw ? (JSON.parse(raw) as AccountRef | null) : null;
    if (raw && raw !== 'null') return { account: last, signedOut: false };
    return { account: null, signedOut: (await read(SERVER_MODE)) === '1' };
  };
  // Offline (installed PWA): no request (it would only fail).
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return unreachable();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${window.location.origin}/api/auth/v1/me`, { credentials: 'same-origin', headers: { 'x-siena-request': '1' }, signal: controller.signal }).finally(() => clearTimeout(timer));
    // Always read the body: an unread response keeps the connection open.
    if (res.status === 401 || res.status === 403) {
      await res.text().catch(() => '');
      return { account: null, signedOut: true };
    }
    // 502–504: a server that is there but not answering (an update restarting it).
    if (res.status >= 500) {
      await res.text().catch(() => '');
      return unreachable();
    }
    // No server behind this copy of the app (404, a plain page): local only.
    if (!res.ok) {
      await res.text().catch(() => '');
      return { account: null, signedOut: false };
    }
    const body = (await res.json()) as { user: Parameters<typeof accountRef>[0] | null; accounts?: boolean };
    const account = body.user ? accountRef(body.user) : null;
    if (body.accounts) await deviceStorage.setItemAsync(SERVER_MODE, '1').catch(() => undefined);
    await deviceStorage.setItemAsync(LAST, JSON.stringify(account)).catch(() => undefined);
    return { account, signedOut: !account && !!body.accounts };
  } catch {
    // No answer at all, or not a Siena server's answer.
    return unreachable();
  }
}
