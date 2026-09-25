import type { AccessContext, SienaServices, User, UserId, Workspace, WorkspaceId } from '@siena/domain';
import { authorize, createServices, systemClock, uuidv7Generator } from '@siena/domain';
import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { openStore } from './db';
import type { DevicePrefs } from './prefs';
import { DEFAULT_PREFS, readPrefs, writePref } from './prefs';

type Status = 'loading' | 'onboarding' | 'ready' | 'error';

export interface Session {
  readonly status: Status;
  readonly error: string | null;
  readonly services: SienaServices;
  readonly ctx: AccessContext | null;
  readonly workspace: Workspace | null;
  readonly user: User | null;
  /** Bumped after every write so screens re-read derived data. */
  readonly version: number;
  readonly prefs: DevicePrefs;
  refresh(): void;
  setPref<K extends keyof DevicePrefs>(key: K, value: DevicePrefs[K]): void;
  /** Creates the local owner + personal workspace, runs `setup` with its access context, then enters. */
  onboard(input: { displayName: string; baseCurrency: string }, setup: (ctx: AccessContext) => Promise<void>): Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const storeRef = useRef<Awaited<ReturnType<typeof openStore>> | null>(null);
  const [services, setServices] = useState<SienaServices | null>(null);
  const [prefs, setPrefs] = useState<DevicePrefs>(DEFAULT_PREFS);
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<string | null>(null);
  const [ctx, setCtx] = useState<AccessContext | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [version, setVersion] = useState(0);

  const enter = useCallback(
    async (userId: string, workspaceId: string) => {
      const store = storeRef.current!;
      const access = await authorize(store, { kind: 'local-device', userId: userId as UserId }, workspaceId as WorkspaceId);
      setUser(await store.getUser(userId as UserId));
      setWorkspace(await store.getWorkspace(workspaceId as WorkspaceId));
      setCtx(access);
      setStatus('ready');
    },
    [],
  );

  useEffect(() => {
    (async () => {
      const store = await openStore();
      storeRef.current = store;
      setServices(createServices({ store, identity: store, ids: uuidv7Generator, clock: systemClock }));
      const loaded = readPrefs();
      setPrefs(loaded);
      if (!loaded.userId || !loaded.workspaceId) {
        setStatus('onboarding');
        return;
      }
      await enter(loaded.userId, loaded.workspaceId);
    })().catch((e: unknown) => {
      setError(e instanceof Error ? e.message : String(e));
      setStatus('error');
    });
  }, [enter]);

  const setPref = useCallback(<K extends keyof DevicePrefs>(key: K, value: DevicePrefs[K]) => {
    writePref(key, value);
    setPrefs((p) => ({ ...p, [key]: value }));
  }, []);

  const onboard = useCallback(
    async (input: { displayName: string; baseCurrency: string }, setup: (ctx: AccessContext) => Promise<void>) => {
      const store = storeRef.current!;
      const { user: u, workspace: w } = await services!.workspaces.createLocalOwner({ ...input, name: 'Personal' });
      const access = await authorize(store, { kind: 'local-device', userId: u.id }, w.id);
      await setup(access);
      setPref('userId', u.id);
      setPref('workspaceId', w.id);
      await enter(u.id, w.id);
    },
    [enter, services, setPref],
  );

  const value = useMemo<Session>(
    () => ({
      status: services ? status : status === 'error' ? 'error' : 'loading',
      error,
      services: services as SienaServices,
      ctx,
      workspace,
      user,
      version,
      prefs,
      refresh: () => setVersion((v) => v + 1),
      setPref,
      onboard,
    }),
    [status, error, services, ctx, workspace, user, version, prefs, setPref, onboard],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('SessionProvider missing');
  return s;
}

/** A ready session: screens under the tabs only render once onboarding is done. */
export function useReady(): Session & { ctx: AccessContext; workspace: Workspace } {
  const s = useSession();
  if (!s.ctx || !s.workspace) throw new Error('Session not ready');
  return s as Session & { ctx: AccessContext; workspace: Workspace };
}

/**
 * Loads derived data and reloads it whenever the ledger changes.
 */
export function useData<T>(load: (s: Session & { ctx: AccessContext; workspace: Workspace }) => Promise<T>, deps: readonly unknown[] = []) {
  const session = useReady();
  const [state, setState] = useState<{ data: T | undefined; error: unknown; loading: boolean }>({
    data: undefined,
    error: null,
    loading: true,
  });
  useEffect(() => {
    let cancelled = false;
    load(session).then(
      (data) => !cancelled && setState({ data, error: null, loading: false }),
      (error: unknown) => !cancelled && setState((s) => ({ data: s.data, error, loading: false })),
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.version, session.ctx, ...deps]);
  return state;
}
