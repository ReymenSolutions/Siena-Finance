import type { AccessContext, SienaServices, User, UserId, Workspace, WorkspaceId } from '@siena/domain';
import { authorize, createServices, PURE_SERVICE_METHODS, serializeCalls, systemClock, uuidv7Generator } from '@siena/domain';
import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { kv as Storage } from './kv';
import { openStore } from './db';
import type { DevicePrefs } from './prefs';
import { DEFAULT_PREFS, readPrefsAsync, writePref } from './prefs';
import { readOnlySpaces } from './space-roles';
import type { AccountRef } from '../features/shortcuts-relay';
import { resolveLocalAccount } from './account';
import { diag } from '../features/diag';

type Status = 'loading' | 'onboarding' | 'ready' | 'error' | 'signedOut';

export interface Session {
  readonly status: Status;
  readonly error: string | null;
  readonly services: SienaServices;
  readonly ctx: AccessContext | null;
  /** Full access to the open workspace, only for applying synced data (a read-only member still receives updates). */
  readonly syncCtx: AccessContext | null;
  readonly workspace: Workspace | null;
  readonly user: User | null;
  /** Bumped after every write so screens re-read derived data. */
  readonly version: number;
  readonly prefs: DevicePrefs;
  /** The server account whose data this device has open (null: local only, or the owner from before accounts paired with the code). */
  readonly account: AccountRef | null;
  refresh(): void;
  /** Opens again from scratch (after this phone signed in with another account). */
  restart(): void;
  setPref<K extends keyof DevicePrefs>(key: K, value: DevicePrefs[K]): void;
  /** Creates the local owner + personal workspace, runs `setup` with its access context, then enters. */
  onboard(input: { displayName: string; baseCurrency: string }, setup: (ctx: AccessContext) => Promise<void>): Promise<void>;
  /** Spaces this user can open on this device: Personal first, then shared ones. */
  listWorkspaces(): Promise<Workspace[]>;
  /** Creates a shared space on this device, runs `setup` in it (it is not opened). */
  createSharedWorkspace(input: { name: string; baseCurrency: string }, setup: (ctx: AccessContext) => Promise<void>): Promise<Workspace>;
  switchWorkspace(id: string): Promise<void>;
  /** Hides a shared space you left (its local copy is no longer shown). */
  leaveWorkspace(id: string): Promise<void>;
  /** Re-reads access for the open workspace (after its role on this device changed). */
  reenter(): Promise<void>;
  /** Deletes every local row and preference, and goes back to onboarding. */
  eraseDevice(): Promise<void>;
  /** Display name of whoever created a row (shared spaces). */
  authorName(userId: string): Promise<string | null>;
  /** Changes the name this device greets you with (kept in sync with the account's name). */
  renameMe(displayName: string): Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const storeRef = useRef<Awaited<ReturnType<typeof openStore>> | null>(null);
  const [services, setServices] = useState<SienaServices | null>(null);
  const [prefs, setPrefs] = useState<DevicePrefs>(DEFAULT_PREFS);
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<string | null>(null);
  const [ctx, setCtx] = useState<AccessContext | null>(null);
  const [syncCtx, setSyncCtx] = useState<AccessContext | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [version, setVersion] = useState(0);
  const [account, setAccount] = useState<AccountRef | null>(null);
  const [boot, setBoot] = useState(0);

  const enter = useCallback(
    async (userId: string, workspaceId: string) => {
      const store = storeRef.current!;
      const principal = { kind: 'local-device', userId: userId as UserId } as const;
      const full = await authorize(store, principal, workspaceId as WorkspaceId);
      const access = readOnlySpaces().includes(workspaceId) ? await authorize(store, principal, workspaceId as WorkspaceId, { maxRole: 'VIEWER' }) : full;
      setUser(await store.getUser(userId as UserId));
      setWorkspace(await store.getWorkspace(workspaceId as WorkspaceId));
      setSyncCtx(full);
      setCtx(access);
      setStatus('ready');
    },
    [],
  );

  useEffect(() => {
    (async () => {
      // First: whose data this is (each account has its own local database and settings).
      diag('arranque');
      const { account: localAccount, dbName, signedOut } = await resolveLocalAccount();
      diag('cuenta', localAccount ? 'con cuenta' : signedOut ? 'sesión cerrada' : 'sin cuenta');
      // Nobody signed in on a server with accounts: no data opens (whoever holds the device sees nothing).
      if (signedOut) {
        setStatus('signedOut');
        return;
      }
      setAccount(localAccount);
      const store = await openStore(dbName);
      diag('base abierta');
      storeRef.current = store;
      // One operation at a time: a background sync can never interleave with a save (docs/security.md §34).
      setServices(serializeCalls(createServices({ store, identity: store, ids: uuidv7Generator, clock: systemClock }), PURE_SERVICE_METHODS));
      const loaded = await readPrefsAsync();
      diag('preferencias leídas');
      setPrefs(loaded);
      if (!loaded.userId || !loaded.workspaceId) {
        diag('bienvenida (sin datos en este navegador)');
        setStatus('onboarding');
        return;
      }
      await enter(loaded.userId, loaded.workspaceId);
      diag('datos listos');
    })().catch((e: unknown) => {
      diag('no se pudo abrir', e);
      setError(e instanceof Error ? e.message : String(e));
      setStatus('error');
    });
  }, [enter, boot]);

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

  const listWorkspaces = useCallback(async () => {
    const store = storeRef.current;
    if (!store || !user) return [];
    const memberships = (await store.listMembershipsForUser(user.id)).filter((m) => m.status === 'ACTIVE');
    const spaces = (await Promise.all(memberships.map((m) => store.getWorkspace(m.workspaceId)))).filter((w): w is Workspace => !!w && w.deletedAt === null);
    return spaces.sort((a, b) => Number(a.kind === 'SHARED') - Number(b.kind === 'SHARED') || a.createdAt.localeCompare(b.createdAt));
  }, [user]);

  const createSharedWorkspace = useCallback(
    async (input: { name: string; baseCurrency: string }, setup: (ctx: AccessContext) => Promise<void>) => {
      const store = storeRef.current!;
      const w = await services!.workspaces.createSharedWorkspace(user!.id, input);
      await setup(await authorize(store, { kind: 'local-device', userId: user!.id }, w.id));
      return w;
    },
    [services, user],
  );

  const switchWorkspace = useCallback(
    async (id: string) => {
      setPref('workspaceId', id);
      await enter(user!.id, id);
      setVersion((v) => v + 1);
    },
    [enter, setPref, user],
  );

  const leaveWorkspace = useCallback(
    async (id: string) => {
      const store = storeRef.current!;
      const membership = await store.getMembership(id as WorkspaceId, user!.id);
      if (membership) await store.saveMembership({ ...membership, status: 'REVOKED', updatedAt: new Date().toISOString(), version: membership.version + 1 });
      if (ctx?.workspaceId === id) {
        const personal = (await listWorkspaces()).find((w) => w.kind === 'PERSONAL');
        if (personal) await switchWorkspace(personal.id);
      }
    },
    [ctx, listWorkspaces, switchWorkspace, user],
  );

  const reenter = useCallback(async () => {
    if (user && ctx) await enter(user.id, ctx.workspaceId);
    setVersion((v) => v + 1);
  }, [enter, user, ctx]);

  const eraseDevice = useCallback(async () => {
    storeRef.current?.eraseAllData();
    await Storage.clearAsync().catch(() => undefined);
    setPrefs(DEFAULT_PREFS);
    setCtx(null);
    setSyncCtx(null);
    setUser(null);
    setWorkspace(null);
    setStatus('onboarding');
  }, []);

  const authorName = useCallback(async (userId: string) => (await storeRef.current?.getUser(userId as UserId))?.displayName ?? null, []);

  const renameMe = useCallback(
    async (displayName: string) => {
      const store = storeRef.current;
      const name = displayName.trim().slice(0, 80);
      if (!store || !user || !name || name === user.displayName) return;
      const renamed: User = { ...user, displayName: name, updatedAt: new Date().toISOString(), version: user.version + 1 };
      await store.saveUser(renamed);
      setUser(renamed);
    },
    [user],
  );

  // Started without a name («Yo»), or signed in with an account: greet with the account's name.
  useEffect(() => {
    if (account?.name && user?.displayName === 'Yo') void renameMe(account.name).catch(() => undefined);
  }, [account, user, renameMe]);

  const value = useMemo<Session>(
    () => ({
      status: services ? status : status === 'error' || status === 'signedOut' ? status : 'loading',
      error,
      services: services as SienaServices,
      ctx,
      syncCtx,
      workspace,
      user,
      version,
      prefs,
      account,
      refresh: () => setVersion((v) => v + 1),
      restart: () => {
        setStatus('loading');
        setServices(null);
        setCtx(null);
        setSyncCtx(null);
        setUser(null);
        setWorkspace(null);
        setBoot((b) => b + 1);
      },
      setPref,
      onboard,
      listWorkspaces,
      createSharedWorkspace,
      switchWorkspace,
      leaveWorkspace,
      authorName,
      renameMe,
      reenter,
      eraseDevice,
    }),
    [status, error, services, ctx, syncCtx, workspace, user, version, prefs, account, setPref, onboard, listWorkspaces, createSharedWorkspace, switchWorkspace, leaveWorkspace, authorName, renameMe, reenter, eraseDevice],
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
  // UX-004: a failed load keeps the previous data and says so; `reload` tries again without touching any stored data.
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => {
    setState((s) => ({ ...s, error: null, loading: true }));
    setAttempt((n) => n + 1);
  }, []);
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
  }, [session.version, session.ctx, attempt, ...deps]);
  return { ...state, reload };
}
