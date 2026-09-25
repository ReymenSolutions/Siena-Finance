import type { AccessContext } from '../access/access-context';
import type { AuditEvent } from '../audit/model';
import type { FxTable } from '../engine/fx';
import type { IdentityRepository } from '../identity/model';
import { DomainError } from '../shared/errors';
import type { AuditEventId, IdGenerator } from '../shared/ids';
import type { Clock } from '../shared/sync';
import type { LedgerStore, WorkspaceRepositories } from './repositories';

export interface LedgerServiceDeps {
  readonly store: LedgerStore;
  readonly identity: IdentityRepository;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}

export async function loadFx(deps: LedgerServiceDeps, ctx: AccessContext, repos: WorkspaceRepositories): Promise<FxTable> {
  const workspace = await deps.identity.getWorkspace(ctx.workspaceId);
  if (!workspace) throw new DomainError('NOT_FOUND', 'Espacio no encontrado');
  return { baseCurrency: workspace.baseCurrency, rates: await repos.exchangeRates.list() };
}

export async function recordAudit(
  deps: LedgerServiceDeps,
  ctx: AccessContext,
  repos: WorkspaceRepositories,
  action: AuditEvent['action'],
  entityType: string,
  entityId: string,
): Promise<void> {
  await repos.audit.append({
    id: deps.ids.next() as AuditEventId,
    workspaceId: ctx.workspaceId,
    actorUserId: ctx.userId,
    action,
    entityType,
    entityId,
    principalKind: ctx.principalKind,
    at: deps.clock.now().toISOString(),
  });
}

/** Mutable partial used to build updates of readonly entities. */
export type Patch<T> = { -readonly [K in keyof T]?: T[K] };

/** Returns an updated copy with bumped version and timestamp. */
export function touch<T extends { version: number; updatedAt: string }>(entity: T, clock: Clock, patch: Partial<T>): T {
  return { ...entity, ...patch, version: entity.version + 1, updatedAt: clock.now().toISOString() };
}
