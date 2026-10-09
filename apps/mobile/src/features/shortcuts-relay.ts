import { reportClientError } from './client-log';
import { diag } from './diag';
import { RelayError, relayFailureDetails, relayHttpError } from './relay-error';
import { agentWorkspaceBody, localAgentWorkspaceResponse } from './agent-workspace';
import type { AccessContext, ImportResult, ShortcutIntegration, SienaServices } from '@siena/domain';
import { isDomainError } from '@siena/domain';
import * as SecureStore from 'expo-secure-store';
import { deviceStorage, kv as Storage } from '../data/kv';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/**
 * Phone side of the iOS Shortcuts relay (docs/apple-pay-shortcuts.md).
 *
 * The phone pairs once with the relay and keeps its device secret in the
 * keychain (SecureStore; on the web build, the browser's storage). With it,
 * it manages its integrations and downloads the purchases Shortcuts sent,
 * which it then records through the domain's TransactionImportService.
 * The Shortcut token itself is never stored here: it is shown once.
 */

const DEVICE_KEY = 'siena.relay.device';
const API = '/api/shortcuts/v1';

export interface DeviceCredentials {
  readonly relayUrl: string;
  readonly deviceId: string;
  readonly deviceSecret: string;
  /** The account this phone signed in with (absent: paired with the legacy code). */
  readonly account?: AccountRef;
}

/** Which account's local data to open: `key` null keeps the original local database (owner from before accounts). */
export interface AccountRef {
  readonly id: string;
  readonly key: string | null;
  readonly email: string;
  readonly name: string;
}

export interface RemoteUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: 'ADMIN' | 'MEMBER';
  readonly legacy: boolean;
  readonly twoFactor: boolean;
  readonly createdAt: string;
  readonly lastLoginAt: string | null;
  /** «IA en la nube» for the account (on all its devices). */
  readonly aiCloud?: boolean;
  /** Last time they used Siena (any session); only in the admin's list of users. */
  readonly lastActiveAt?: string | null;
  /** Siena+ and AI uses this month; only in the admin's list of users. */
  readonly plan?: 'FREE' | 'PLUS';
  readonly planUntil?: string | null;
  readonly aiQuota?: number | null;
  readonly aiUsed?: number;
  readonly aiLimit?: number | null;
  /** An admin blocked this account's AI. */
  readonly aiBlocked?: boolean;
  /** Where its Siena+ comes from (ADMIN, PROMO; later APP_STORE, STRIPE). */
  readonly planSource?: string | null;
  readonly disabled: boolean;
}

export const accountRef = (u: RemoteUser): AccountRef => ({ id: u.id, key: u.legacy ? null : u.id, email: u.email, name: u.name });

export { RelayError } from './relay-error';

/**
 * On the web build the credential is an HttpOnly session cookie set by the
 * server (login or pairing): JavaScript never sees it. These credentials only
 * say "use the cookie"; the check runs once per page load.
 */
let webSession: Promise<boolean | null> | null = null;

/** No credential to use: offline on the web (the session is still there), or really not connected. */
export function notConnected(): RelayError {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false) {
    return new RelayError(0, 'Sin conexión a Internet. Tu sesión sigue abierta; vuelve a intentarlo cuando tengas señal.', 'offline');
  }
  if (Platform.OS === 'web') return new RelayError(401, 'Tu sesión expiró. Vuelve a iniciar sesión en Siena.', 'session_expired');
  return new RelayError(401, 'Este dispositivo aún no está conectado al servidor de Siena', 'device_not_connected');
}
const WEB_CREDENTIALS = (): DeviceCredentials => ({ relayUrl: window.location.origin, deviceId: 'web', deviceSecret: '' });
const isCookie = (c: DeviceCredentials) => c.deviceSecret === '';

async function readCredentials(): Promise<DeviceCredentials | null> {
  if (Platform.OS === 'web') {
    // Older builds kept a device secret in browser storage: drop it, the cookie replaces it.
    await Storage.removeItemAsync(DEVICE_KEY).catch(() => undefined);
    if (typeof window === 'undefined') return null;
    // Offline: nothing to ask (and no failed request logged); the check runs once back online.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    // Only a clear answer is remembered for the page: 204 (signed in) or 401/403 (not). A server that
    // did not answer (an update restarting it, a weak signal) is asked again next time; meanwhile the
    // cookie is used as it is, and a request that the server refuses says so then.
    const check = (webSession ??= fetch(`${window.location.origin}/api/auth/v1/check`, { credentials: 'same-origin', headers: { 'x-siena-request': '1' } }).then(
      (r) => (r.status === 204 ? true : r.status === 401 || r.status === 403 ? false : null),
      () => null,
    ));
    const signedIn = await check;
    if (signedIn === null) {
      if (webSession === check) webSession = null;
      return WEB_CREDENTIALS();
    }
    return signedIn ? WEB_CREDENTIALS() : null;
  }
  try {
    const raw = await SecureStore.getItemAsync(DEVICE_KEY);
    return raw ? (JSON.parse(raw) as DeviceCredentials) : null;
  } catch {
    return null;
  }
}

async function writeCredentials(value: DeviceCredentials | null): Promise<void> {
  if (Platform.OS === 'web') {
    webSession = null;
    return;
  }
  if (value) await SecureStore.setItemAsync(DEVICE_KEY, JSON.stringify(value), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  else await SecureStore.deleteItemAsync(DEVICE_KEY);
}

/** How a call proves who it is: the keychain secret, or the browser's session cookie. */
function authFor(c: DeviceCredentials): { auth?: string; headers?: Record<string, string>; credentials?: RequestCredentials } {
  return isCookie(c) ? { headers: { 'x-siena-request': '1' }, credentials: 'same-origin' } : { auth: `Device ${c.deviceId}.${c.deviceSecret}` };
}

/** `https://siena.tu-dominio` (no trailing slash). On the web build, the same origin serves the relay. */
export function defaultRelayUrl(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return window.location.origin;
  return '';
}

export function normalizeRelayUrl(input: string): string {
  const url = input.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+/i.test(url)) throw new RelayError(0, 'Escribe la dirección del servidor, por ejemplo https://siena.tu-dominio');
  if (url.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url) && Platform.OS !== 'web') {
    throw new RelayError(0, 'Usa https:// para el servidor de Siena');
  }
  return url;
}

/** Existing client log/diag pipeline; only sanitized metadata, never financial payloads. */
function diagnoseRelayFailure(url: string, status: number, code?: string, requestId?: string): void {
  const details = relayFailureDetails(url, status, code, requestId);
  console.warn('[relay] request failure', details);
  if (details.service === 'agent' && code !== 'cancelled') {
    const message = JSON.stringify(details);
    diag('Agent relay failure', message);
    reportClientError('warning', message, `/api/agent/v1/${details.route}`);
  }
}

async function request<T>(url: string, init: RequestInit & { auth?: string; timeoutMs?: number } = {}): Promise<T> {
  const { auth, timeoutMs = 30_000, ...rest } = init;
  // No call may hang forever (a dead network would otherwise block sync or a form).
  const controller = new AbortController();
  const callerAbort = () => controller.abort();
  if (rest.signal?.aborted) controller.abort();
  rest.signal?.addEventListener('abort', callerAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, {
      ...rest,
      signal: controller.signal,
      headers: {
        accept: 'application/json',
        ...(rest.body ? { 'content-type': 'application/json' } : {}),
        ...(auth ? { authorization: auth } : {}),
        ...(rest.headers as Record<string, string> | undefined),
      },
    });
  } catch {
    const code = rest.signal?.aborted ? 'cancelled' : controller.signal.aborted ? 'timeout' : 'offline';
    diagnoseRelayFailure(url, 0, code);
    throw new RelayError(0, controller.signal.aborted ? 'El servidor de Siena tardó demasiado en responder. Intenta de nuevo.' : 'No pudimos conectar con el servidor de Siena. Revisa tu conexión y la dirección.', code);
  } finally {
    clearTimeout(timer);
    rest.signal?.removeEventListener('abort', callerAbort);
  }
  const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  if (res.status === 401 && Platform.OS === 'web') webSession = null;
  if (!res.ok) {
    const error = relayHttpError(res.status, body, res.headers.get('x-request-id'));
    diagnoseRelayFailure(url, error.status, error.code, error.requestId);
    throw error;
  }
  return body as T;
}

async function deviceCall<T>(path: string, init: RequestInit = {}): Promise<T> {
  const creds = await readCredentials();
  if (!creds) throw notConnected();
  const a = authFor(creds);
  return request<T>(`${creds.relayUrl}${API}${path}`, { ...init, ...a, headers: { ...(init.headers as Record<string, string> | undefined), ...a.headers } });
}

/** Market data (Alpha 0.4) through the same paired device credentials. */
export async function marketCall<T>(path: string): Promise<T> {
  const creds = await readCredentials();
  if (!creds) throw notConnected();
  return request<T>(`${creds.relayUrl}/api/market/v1${path}`, authFor(creds));
}

/** Siena AI (Alpha 0.2) through the same paired device credentials. */
export async function aiCall<T>(path: string, body: unknown): Promise<T> {
  const creds = await readCredentials();
  if (!creds) throw notConnected();
  return request<T>(`${creds.relayUrl}/api/ai/v1${path}`, { method: 'POST', body: JSON.stringify(body), timeoutMs: 150_000, ...authFor(creds) });
}

/** This account's AI uses this month and its allowance (null quota: unlimited). */
export interface AiUsage {
  readonly plan: 'FREE' | 'PLUS';
  readonly planUntil: string | null;
  readonly used: number;
  readonly quota: number | null;
  readonly month: string;
  readonly resetsOn: string;
  readonly costs: { readonly parse: number; readonly receipt: number; readonly ask: number; readonly statement?: number };
  /** Whether the server has the AI configured at all. */
  readonly available: boolean;
  /** Paused by an administrator for everyone. */
  readonly paused: boolean;
  /** Blocked by an administrator for this account. */
  readonly blocked?: boolean;
  /** Uses a month of each plan on this server. */
  readonly plans?: { readonly free: number; readonly plus: number };
}

/** Siena+ with a promo code: until when it lasts now. */
export const redeemPromoCode = (code: string) => authCall<{ plan: 'PLUS'; planUntil: string | null; days: number }>('/account/redeem', { method: 'POST', body: { code } });

export interface PromoCode {
  readonly code: string;
  readonly days: number;
  readonly maxUses: number | null;
  readonly uses: number;
  readonly expiresOn: string | null;
  readonly note: string | null;
  readonly createdAt: string;
  readonly active: boolean;
  readonly disabled: boolean;
}

export async function aiUsage(): Promise<AiUsage> {
  const creds = await readCredentials();
  if (!creds) throw notConnected();
  return request<AiUsage>(`${creds.relayUrl}/api/ai/v1/usage`, authFor(creds));
}

/** The phone's own server credential (from pairing), if any. */
export async function mainCredentials(): Promise<DeviceCredentials | null> {
  return readCredentials();
}

/** A call with explicit credentials (a shared space may live on someone else's server). */
export async function credentialCall<T>(creds: DeviceCredentials, path: string, init: { method?: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown } = {}): Promise<T> {
  return request<T>(`${creds.relayUrl}${path}`, {
    method: init.method ?? 'GET',
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    timeoutMs: 90_000,
    ...authFor(creds),
  });
}

/** Accepts a shared-space invitation: the server returns a credential valid only for that space. */
export async function joinSpaceRequest(relayUrl: string, code: string, name: string): Promise<{ spaceId: string; role: 'EDITOR' | 'VIEWER'; deviceId: string; deviceSecret: string }> {
  return request(`${normalizeRelayUrl(relayUrl)}/api/sync/v1/join`, { method: 'POST', body: JSON.stringify({ code, name }) });
}

/** Sessions and security alerts (the owner's phones and browsers). */
export async function authCall<T>(path: string, init: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown } = {}): Promise<T> {
  const creds = await readCredentials();
  if (!creds) throw notConnected();
  return request<T>(`${creds.relayUrl}/api/auth/v1${path}`, {
    method: init.method ?? 'GET',
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    ...authFor(creds),
  });
}

/**
 * Account sync (docs/adr/0003): this account's records on the server. The
 * server decides whose they are from the session; the app never says.
 */
export async function dataCall<T>(path: string, init: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const creds = await readCredentials();
  if (!creds) throw new RelayError(0, 'Sin conexión con el servidor de Siena');
  return request<T>(`${creds.relayUrl}/api/data/v1${path}`, {
    method: init.method ?? 'GET',
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    timeoutMs: init.timeoutMs ?? 60_000,
    ...authFor(creds),
  });
}

/** A paired phone replaces its own secret (the old one stops working at once). */
export async function rotateDeviceSecret(): Promise<void> {
  const creds = await readCredentials();
  if (!creds || isCookie(creds)) return;
  const res = await authCall<{ deviceId: string; deviceSecret: string }>('/sessions/current/rotate', { method: 'POST' });
  await writeCredentials({ ...creds, deviceId: res.deviceId, deviceSecret: res.deviceSecret });
}

/** Encrypted sync (Alpha 0.5): the server only ever sees sealed envelopes. */
export async function syncCall<T>(path: string, init: { method?: 'GET' | 'PUT'; body?: unknown } = {}): Promise<T> {
  const creds = await readCredentials();
  if (!creds) throw notConnected();
  return request<T>(`${creds.relayUrl}/api/sync/v1${path}`, {
    method: init.method ?? 'GET',
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    timeoutMs: 90_000,
    ...authFor(creds),
  });
}

export async function isPaired(): Promise<boolean> {
  return (await readCredentials()) !== null;
}

export async function pairedRelayUrl(): Promise<string | null> {
  return (await readCredentials())?.relayUrl ?? null;
}

/** How this device appears on the server (sync history, audit). */
export function deviceName(): string {
  if (Platform.OS === 'web') return 'Web';
  if (Platform.OS === 'ios') return Platform.isPad ? 'iPad' : 'iPhone';
  return 'Android';
}

/** One-time pairing with the code configured on the server. */
export async function pairDevice(relayUrl: string, pairingCode: string, name: string): Promise<void> {
  const url = normalizeRelayUrl(relayUrl);
  const web = Platform.OS === 'web';
  const res = await request<{ deviceId: string; deviceSecret?: string }>(`${url}${API}/devices`, {
    method: 'POST',
    // A browser asks for an HttpOnly cookie instead of a secret it would have to store.
    headers: { 'x-siena-pairing-code': pairingCode.trim(), ...(web ? { 'x-siena-web': '1', 'x-siena-request': '1' } : {}) },
    ...(web ? { credentials: 'same-origin' as const } : {}),
    body: JSON.stringify({ name }),
  });
  await writeCredentials(web ? null : { relayUrl: url, deviceId: res.deviceId, deviceSecret: res.deviceSecret ?? '' });
}

/**
 * A phone signs in with its owner's account (email, password and, when
 * enabled, the 6-digit code). Returns `twoFactor` when the code is missing.
 */
export async function signInDevice(relayUrl: string, input: { email: string; password: string; code?: string }, name: string): Promise<{ twoFactor: true } | { account: AccountRef }> {
  const url = normalizeRelayUrl(relayUrl);
  const res = await request<{ ok: boolean; twoFactor?: boolean; deviceId?: string; deviceSecret?: string; user?: RemoteUser }>(`${url}/api/auth/v1/devices/login`, {
    method: 'POST',
    body: JSON.stringify({ email: input.email.trim(), password: input.password, ...(input.code ? { code: input.code.trim() } : {}), name }),
  });
  if (!res.ok || !res.deviceId || !res.deviceSecret || !res.user) return { twoFactor: true };
  const account = accountRef(res.user);
  await writeCredentials({ relayUrl: url, deviceId: res.deviceId, deviceSecret: res.deviceSecret, account });
  return { account };
}

/** Who is signed in on this device (null: not connected, or paired without an account). */
export async function remoteMe(): Promise<{ user: RemoteUser | null; twoFactorAvailable: boolean; mail: boolean } | null> {
  if (!(await readCredentials())) return null;
  return authCall('/me');
}

export async function forgetDevice(): Promise<void> {
  if (Platform.OS === 'web') {
    // Signed out on purpose: no «last account» to open offline or when the server does not answer
    // (docs/security.md §2), so this browser never shows the data without signing in again.
    await deviceStorage.removeItemAsync(LAST_ACCOUNT).catch(() => undefined);
    // Ends the session on the server and clears the cookie.
    await request(`${window.location.origin}/api/auth/v1/logout`, { method: 'POST', headers: { 'x-siena-request': '1' }, credentials: 'same-origin' }).catch(() => undefined);
  }
  await writeCredentials(null);
}

/** On the web, the account that last signed in here (data/account.ts). */
export const LAST_ACCOUNT = 'siena.lastAccount';

export interface RemoteIntegration {
  readonly integrationId: string;
  readonly name: string;
  readonly saveLocation: boolean;
  readonly notify: boolean;
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
  /** Why the server refused the last call (cleared when one is accepted). */
  readonly lastError?: { readonly message: string; readonly at: string | null } | null;
  readonly revoked: boolean;
}

export type IssuedToken = RemoteIntegration & { readonly token: string; readonly tokenPreview: string };

export const createRemoteIntegration = (body: { name: string; saveLocation: boolean; notify: boolean }) =>
  deviceCall<IssuedToken>('/integrations', { method: 'POST', body: JSON.stringify(body) });
export const remoteStatus = (id: string) => deviceCall<RemoteIntegration>(`/integrations/${id}`);
export const patchRemote = (id: string, body: { saveLocation?: boolean; notify?: boolean }) =>
  deviceCall<RemoteIntegration>(`/integrations/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const rotateRemoteToken = (id: string) => deviceCall<IssuedToken>(`/integrations/${id}/token`, { method: 'POST' });
export const revokeRemote = (id: string) => deviceCall<{ ok: true }>(`/integrations/${id}`, { method: 'DELETE' });
export const sendRemoteTest = (id: string) => deviceCall<{ eventId: string }>(`/integrations/${id}/test`, { method: 'POST' });
const PUSH_TOKEN = 'siena.push.token';
const PUSH_DISCREET = 'siena.push.discreet';

/** Push without amounts or merchants (default: they can show on a locked screen). */
export function pushDiscreet(): boolean {
  try {
    return Storage.getItemSync(PUSH_DISCREET) !== '0';
  } catch {
    return true;
  }
}

export const registerPushToken = (expoPushToken: string | null) => {
  if (expoPushToken) Storage.setItemSync(PUSH_TOKEN, expoPushToken);
  return deviceCall<{ ok: true }>('/devices/push-token', { method: 'PUT', body: JSON.stringify({ expoPushToken, discreet: pushDiscreet() }) });
};

export async function setPushDiscreet(on: boolean): Promise<void> {
  Storage.setItemSync(PUSH_DISCREET, on ? '1' : '0');
  const token = Storage.getItemSync(PUSH_TOKEN);
  if (token && (await isPaired())) await registerPushToken(token);
}

const ICLOUD_SHORTCUT = /^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}$/;

/** The Apple Pay Shortcut to install in one tap, when the server's admin shared it. */
export async function shortcutInstallUrl(): Promise<string | null> {
  const creds = await readCredentials();
  if (!creds) return null;
  const health = await request<{ shortcutInstallUrl?: string | null }>(`${creds.relayUrl}${API}/health`).catch(() => null);
  const url = health?.shortcutInstallUrl ?? null;
  return url && ICLOUD_SHORTCUT.test(url) ? url : null;
}

/** Admins: the iCloud link of the shared Shortcut (null removes it). */
export async function setShortcutInstallUrl(url: string | null): Promise<void> {
  await authCall('/settings/shortcut', { method: 'PUT', body: { url } });
}

/** Where the Shortcut posts purchases. */
export async function transactionsEndpoint(): Promise<string | null> {
  const url = await pairedRelayUrl();
  return url ? `${url}${API}/transactions` : null;
}

export interface SyncSummary {
  readonly created: number;
  readonly needsReview: number;
  readonly duplicates: number;
  readonly rejected: number;
  readonly tests: number;
  /** Event ids of test events processed in this sync. */
  readonly testEventIds: readonly string[];
}

const EMPTY: SyncSummary = { created: 0, needsReview: 0, duplicates: 0, rejected: 0, tests: 0, testEventIds: [] };
let inFlight: Promise<SyncSummary> | null = null;

/**
 * Downloads pending purchases and records each through the domain import
 * (same validation, dedupe, classification and write path as everything
 * else), then acknowledges them so the relay deletes its copy. Events that can
 * never be imported (invalid, or for a disconnected integration) are
 * acknowledged too, so they do not come back forever.
 */
export function syncInbox(services: SienaServices, ctx: AccessContext): Promise<SyncSummary> {
  inFlight ??= (async () => {
    try {
      if (!(await isPaired())) return EMPTY;
      const { events } = await deviceCall<{ events: { id: string; integrationId: string; eventId: string; receivedAt: string; payload: unknown }[] }>('/inbox');
      if (events.length === 0) return EMPTY;
      const integrations = await services.shortcutIntegrations.list(ctx);
      const done: string[] = [];
      const summary = { ...EMPTY, testEventIds: [] as string[] };
      for (const e of events) {
        const local: ShortcutIntegration | undefined = integrations.find((i) => i.remoteIntegrationId === e.integrationId);
        if (!local || local.disconnectedAt !== null) {
          done.push(e.id);
          continue;
        }
        let result: ImportResult;
        try {
          result = await services.imports.import(ctx, local.id, e.payload, { receivedAt: e.receivedAt });
        } catch (error) {
          if (isDomainError(error) && (error.code === 'VALIDATION_FAILED' || error.code === 'NOT_FOUND')) {
            summary.rejected++;
            done.push(e.id);
            continue;
          }
          throw error; // transient (storage): keep it on the relay and retry next time
        }
        done.push(e.id);
        if (result.status === 'CREATED') {
          summary.created++;
          if (result.record.importStatus === 'NEEDS_REVIEW') summary.needsReview++;
        } else if (result.status === 'DUPLICATE') summary.duplicates++;
        else if (result.status === 'REJECTED') summary.rejected++;
        else {
          summary.tests++;
          summary.testEventIds.push(e.eventId);
        }
      }
      if (done.length > 0) await deviceCall('/inbox/ack', { method: 'POST', body: JSON.stringify({ ids: done }) });
      return summary;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

const ADMIN_KEY = 'siena.isAdmin';

/**
 * Whether the signed-in account administers this server. Remembered per
 * account so it shows right away; confirmed with the server in the background.
 */
export function useIsAdmin(): boolean {
  const [admin, setAdmin] = useState(() => {
    try {
      return Storage.getItemSync(ADMIN_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    let alive = true;
    void remoteMe()
      .then((me) => {
        if (!alive || !me) return;
        const is = me.user?.role === 'ADMIN';
        setAdmin(is);
        try {
          Storage.setItemSync(ADMIN_KEY, is ? '1' : '0');
        } catch {
          // Only a cache.
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return admin;
}

/** Separate Agent endpoints; never calls legacy ClaudeAi/quick-entry. */
export async function agentCall<T>(path: string, body: unknown, method: 'GET' | 'POST' = 'POST', signal?: AbortSignal): Promise<T> {
  const creds = await readCredentials();
  if (!creds) throw notConnected();
  const response=await request<T>(`${creds.relayUrl}/api/agent/v1${path}`, {
    method, signal, ...(method === 'POST' ? { body: JSON.stringify(agentWorkspaceBody(body)) } : {}), timeoutMs: 90_000, ...authFor(creds),
  });
  return localAgentWorkspaceResponse(response);
}

/** Progress-only SSE on web; native retains the existing authenticated JSON transport. */
export async function agentProgressTurn<T>(body: unknown, signal: AbortSignal, progress: (phase: string) => void): Promise<T> {
  if (Platform.OS !== 'web') return agentCall<T>('/chat/turn', body, 'POST', signal);
  const creds = await readCredentials();
  if (!creds) throw notConnected();
  const auth = authFor(creds);
  const res = await fetch(`${creds.relayUrl}/api/agent/v1/chat/turn`, {
    method: 'POST', signal, ...auth,
    headers: { ...auth.headers, ...(auth.auth ? { authorization: auth.auth } : {}), 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify(agentWorkspaceBody(body)),
  }).catch(() => {
    const code = signal.aborted ? 'cancelled' : 'offline';
    diagnoseRelayFailure(`${creds.relayUrl}/api/agent/v1/chat/turn`, 0, code);
    throw new RelayError(0, 'No se pudo completar la conexión con Siena', code);
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { message?: string; error?: string };
    const error = relayHttpError(res.status, body, res.headers.get('x-request-id'));
    diagnoseRelayFailure(`${creds.relayUrl}/api/agent/v1/chat/turn`, error.status, error.code, error.requestId);
    if (res.status === 401) webSession = null;
    throw error;
  }
  const reader = res.body?.getReader(), decoder = new TextDecoder();
  let buffer = '', total = 0, final: T | undefined;
  function consume() {
    let end: number;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const event = buffer.slice(0, end); buffer = buffer.slice(end + 2);
      const line = event.split('\n').find(l => l.startsWith('data: ')); if (!line) continue;
      const data: unknown = JSON.parse(line.slice(6));
      if (event.startsWith('event: progress') && data && typeof data === 'object' && 'phase' in data && typeof data.phase === 'string') progress(data.phase);
      if (event.startsWith('event: final')) final = localAgentWorkspaceResponse(data as T);
      if (event.startsWith('event: error')) throw new Error('La consulta terminó sin respuesta validada. Recupera la conversación.');
    }
  }
  try {
    if (reader) { for (;;) { const chunk = await reader.read(); if (chunk.done) break; total += chunk.value.byteLength; if (total > 2 * 1024 * 1024) throw new Error('Respuesta demasiado grande'); buffer += decoder.decode(chunk.value, { stream: true }); consume(); } }
    else { buffer = await res.text(); consume(); }
    if (!final) throw new Error('Conexión interrumpida; recupera el turno antes de reintentar');
    return final;
  } finally { reader?.releaseLock(); }
}
