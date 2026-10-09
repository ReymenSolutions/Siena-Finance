import { Platform } from 'react-native';
import { reportClientError } from './client-log';

/**
 * Web diagnostics: a short timeline of what Siena did on this device (start,
 * storage, unlock, background/foreground) and the errors it hit, kept in
 * localStorage so /diag.html can show it even when the app cannot open.
 * Only step names and error messages: never amounts, names or other data.
 */
const KEY = 'siena.diag';
const MAX = 80;

export function diag(event: string, detail?: unknown): void {
  if (Platform.OS !== 'web' || typeof localStorage === 'undefined') return;
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as { t: string; e: string }[];
    const text = detail === undefined ? '' : ` · ${detail instanceof Error ? `${detail.name}: ${detail.message}` : String(detail)}`;
    list.push({ t: new Date().toISOString(), e: `${event}${text}`.slice(0, 400) });
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
  } catch {
    // Diagnostics never break the app.
  }
}

let installed = false;

/** Records uncaught errors and page lifecycle (web). Call once at startup. */
export function installDiag(): void {
  if (installed || Platform.OS !== 'web' || typeof window === 'undefined') return;
  installed = true;
  diag('página abierta', `${navigator.userAgent.slice(0, 120)} · aislada=${String(window.crossOriginIsolated)}`);
  window.addEventListener('error', (e) => {
    diag('error', e.error ?? e.message);
    reportClientError('error', e.error ?? e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    diag('promesa rechazada', e.reason);
    reportClientError('unhandledrejection', e.reason);
  });
  document.addEventListener('visibilitychange', () => diag(document.visibilityState === 'visible' ? 'visible' : 'en segundo plano'));
  window.addEventListener('pagehide', () => diag('cerrando página'));
}
