import type { AccessContext } from '../access/access-context';
import { authorize } from '../access/authorize';
import type { IdentityRepository, User, Workspace } from '../identity/model';
import type { LedgerStore } from '../ledger/repositories';
import { createServices } from '../services';
import type { SienaServices } from '../services';
import { uuidv7Generator } from '../shared/ids';
import type { Clock } from '../shared/sync';
import { InMemoryStore } from './in-memory-store';

export interface TestEnv {
  readonly services: SienaServices;
  readonly ctx: AccessContext;
  readonly user: User;
  readonly workspace: Workspace;
  readonly clock: Clock & { set(iso: string): void };
  readonly store: LedgerStore;
  readonly identity: IdentityRepository;
}

/** A fresh workspace with a local owner, a controllable clock and all services. */
export async function createTestEnv(
  options: { now?: string; baseCurrency?: string; harness?: { store: LedgerStore; identity: IdentityRepository } } = {},
): Promise<TestEnv> {
  let now = new Date(options.now ?? '2026-09-15T18:00:00.000Z');
  const clock = { now: () => new Date(now), set: (iso: string) => (now = new Date(iso)) };
  const memory = new InMemoryStore();
  const store = options.harness?.store ?? memory;
  const identity = options.harness?.identity ?? memory;
  const services = createServices({ store, identity, ids: uuidv7Generator, clock });
  const { user, workspace } = await services.workspaces.createLocalOwner({
    displayName: 'Reynol',
    name: 'Personal',
    baseCurrency: options.baseCurrency ?? 'MXN',
  });
  const ctx = await authorize(identity, { kind: 'local-device', userId: user.id }, workspace.id);
  return { services, ctx, user, workspace, clock, store, identity };
}
