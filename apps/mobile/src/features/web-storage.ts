import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { diag } from './diag';

/**
 * Web only: the local database lives in the browser's private files (OPFS),
 * which only one tab or window of the site can hold at a time.
 *
 * - A tab that cannot open them asks the others (BroadcastChannel) to let go;
 *   the one holding them releases the files and shows «Siena se abrió en
 *   otra pestaña» with «Usar aquí» (like WhatsApp Web).
 * - Coming back from another app, Siena checks that its database still
 *   answers and records it (diagnostics, /diag.html).
 *
 * Everything here is asynchronous on purpose: in WebKit (every iPhone
 * browser) the database worker needs the page's thread to open files, so it
 * must never happen during a synchronous query.
 */

type Control = (type: 'sienaPing' | 'sienaRelease' | 'sienaReclaim') => Promise<boolean | undefined>;

const control = (): Control | null => (globalThis as { __sienaStorageControl?: Control }).__sienaStorageControl ?? null;
const myId = Math.random().toString(36).slice(2);
let channel: BroadcastChannel | null = null;
let released = false;
const listeners = new Set<() => void>();

function setReleased(value: boolean) {
  released = value;
  for (const l of listeners) l();
}

/** True when another tab took the storage: this one shows «Usar aquí» instead of the app. */
export function useStorageReleased(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => released,
    () => false,
  );
}

/** Errors that mean «another tab or window holds the files». */
export function isStorageBusy(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /InvalidStateError|NoModificationAllowedError|en uso|ocupada|SIENA_STORAGE_RELEASED/.test(text);
}

async function release(): Promise<boolean> {
  const c = control();
  if (!c) return false;
  // Not in the middle of a transaction: try again for a moment.
  for (let attempt = 0; attempt < 10; attempt++) {
    if (await c('sienaRelease').catch(() => false)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

/** Asks the tab holding the files to let go. Resolves true once it did (or nobody answered after a while). */
export function requestStorage(timeoutMs = 4000): Promise<boolean> {
  if (!channel) return Promise.resolve(false);
  const ch = channel;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      ch.removeEventListener('message', onMessage);
      resolve(false);
    }, timeoutMs);
    function onMessage(event: MessageEvent) {
      if (event.data?.type === 'released' && event.data.to === myId) {
        clearTimeout(timer);
        ch.removeEventListener('message', onMessage);
        resolve(true);
      }
    }
    ch.addEventListener('message', onMessage);
    diag('pidiendo los datos a otra pestaña');
    ch.postMessage({ type: 'take', from: myId });
  });
}

/** «Usar aquí»: take the storage back from the other tab. */
export function takeStorageHere(): void {
  window.location.reload();
}

let installed = false;

/** Call once at startup (web). */
export function installStorageGuard(): void {
  if (installed || Platform.OS !== 'web' || typeof window === 'undefined') return;
  installed = true;
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('siena-storage');
    channel.addEventListener('message', (event: MessageEvent) => {
      if (event.data?.type !== 'take' || event.data.from === myId || released) return;
      diag('otra pestaña pidió los datos');
      void release().then((ok) => {
        diag(ok ? 'datos cedidos a otra pestaña' : 'no se pudieron ceder los datos');
        if (!ok) return;
        setReleased(true);
        channel?.postMessage({ type: 'released', to: event.data.from });
      });
    });
  }
  // Back from another app: the database must answer; if the browser left it stuck, start over.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || released) return;
    const c = control();
    if (!c) return;
    const started = Date.now();
    const timeout = new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), 8000));
    void Promise.race([c('sienaPing').then(() => 'ok' as const, () => 'ok' as const), timeout]).then((r) => {
      // Recorded only: reloading here could interrupt a page that is simply busy.
      diag(r === 'ok' ? `base responde (${Date.now() - started} ms)` : 'la base no responde');
    });
  });
}
