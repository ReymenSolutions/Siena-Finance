import { Platform } from 'react-native';

/**
 * Sends the errors this app hits to the Siena server's log (Administración → Registros), so they can be read and
 * fixed. Only the message, a short stack and the screen: never amounts, names or any data. Best effort: a failure
 * to report is silent, duplicates within a minute are dropped and a session sends at most 20.
 */
const recent = new Map<string, number>();
let sent = 0;
const IGNORE = /ResizeObserver loop|Script error\.?$|AbortError|The operation was aborted|Load failed|Failed to fetch|NetworkError|cancelled/i;

export function reportClientError(kind: 'error' | 'unhandledrejection' | 'boundary' | 'warning', error: unknown, route?: string): void {
  if (Platform.OS !== 'web' || sent >= 20) return;
  const message = (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 500);
  if (!message.trim() || IGNORE.test(message)) return;
  const now = Date.now();
  const last = recent.get(message);
  if (last && now - last < 60_000) return;
  recent.set(message, now);
  sent += 1;
  const stack = error instanceof Error ? error.stack?.split('\n').slice(0, 6).join('\n').slice(0, 1500) : undefined;
  const path = route ?? (typeof location === 'undefined' ? undefined : location.pathname.slice(0, 120));
  // Imported on demand: this file is loaded very early and must not pull the server client in with it.
  void import('./shortcuts-relay')
    .then(({ authCall }) => authCall('/client-log', { method: 'POST', body: { kind, message, ...(stack ? { stack } : {}), ...(path ? { route: path } : {}) } }))
    .catch(() => undefined);
}
