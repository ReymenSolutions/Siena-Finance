import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useSession } from '../data/session';
import { PullRefreshContext } from '../ui/pull-refresh';
import { useToast } from '../ui/feedback';
import type { SyncSession } from './account-sync';
import { accountSyncStatus, isLinked, syncNow } from './account-sync';
import { diag } from './diag';
import { refreshMarket } from './market';
import { isOnline } from './offline';

/**
 * What «desliza hacia abajo para actualizar» does, on any screen:
 * 1. a new version of Siena on the server → load it;
 * 2. send and receive this account's changes;
 * 3. prices and exchange rates;
 * 4. read the screen's data again.
 */
/** A fetch that gives up after `ms`: a Wi‑Fi that is connected but not working would otherwise hang. */
async function fetchWithin(url: string, ms: number, init: RequestInit = {}): Promise<Response> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: abort.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The new version's page, once its code is already downloaded (and kept by the
 * service worker): reloading before that could leave a blank screen if the
 * connection drops halfway.
 */
async function newVersionReady(): Promise<boolean> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return false;
  try {
    const res = await fetchWithin('/', 6000, { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok || res.redirected) return false;
    const html = await res.text();
    const entry = /\/_expo\/static\/js\/web\/entry-[a-z0-9]+\.js/.exec(html)?.[0];
    if (!entry || [...document.scripts].some((s) => s.src.includes(entry))) return false;
    const assets = [...html.matchAll(/(?:src|href)="(\/_expo\/[^"]+)"/g)].map((m) => m[1]!);
    const loaded = await Promise.all(assets.map((a) => fetchWithin(a, 15000, { credentials: 'same-origin' }).then((r) => r.ok, () => false)));
    return loaded.every(Boolean);
  } catch {
    return false; // offline: keep the version we have
  }
}

export function AppRefreshProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const toast = useToast();
  const ref = useRef(session);
  useEffect(() => {
    ref.current = session;
  });

  const refresh = useCallback(async () => {
    if (!isOnline()) {
      toast({ message: 'Sin conexión. Se muestran tus datos guardados.' });
      ref.current.refresh();
      return;
    }
    if (await newVersionReady()) {
      diag('versión nueva: recargando');
      await navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => undefined);
      window.location.reload();
      return;
    }
    const s = ref.current;
    if (s.status !== 'ready' || !s.ctx) return;
    const problems: string[] = [];
    if (s.syncCtx && s.workspace && isLinked()) {
      const sync: SyncSession = { services: s.services, syncCtx: s.syncCtx, workspace: s.workspace, user: s.user };
      await syncNow(sync);
      const st = accountSyncStatus().state;
      if (st === 'offline') problems.push('Sin conexión');
      else if (st === 'error') problems.push('No se pudo sincronizar');
    }
    const market = await refreshMarket(s.services, s.ctx, { force: true }).catch(() => null);
    if (market && market.problems.length > 1) problems.push('Precios no disponibles');
    ref.current.refresh();
    if (problems.length > 0) toast({ message: `${problems.join(' · ')}. Se muestran tus datos guardados.` });
  }, [toast]);

  return <PullRefreshContext.Provider value={refresh}>{children}</PullRefreshContext.Provider>;
}
