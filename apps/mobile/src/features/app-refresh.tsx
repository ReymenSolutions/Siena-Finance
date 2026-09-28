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

/**
 * What «desliza hacia abajo para actualizar» does, on any screen:
 * 1. a new version of Siena on the server → load it;
 * 2. send and receive this account's changes;
 * 3. prices and exchange rates;
 * 4. read the screen's data again.
 */
async function newVersionAvailable(): Promise<boolean> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return false;
  try {
    const res = await fetch('/', { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok || res.redirected) return false;
    const entry = /\/_expo\/static\/js\/web\/entry-[a-z0-9]+\.js/.exec(await res.text())?.[0];
    if (!entry) return false;
    return ![...document.scripts].some((s) => s.src.includes(entry));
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
    if (await newVersionAvailable()) {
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
