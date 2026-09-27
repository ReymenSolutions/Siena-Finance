import type { IdentityRepository } from '../identity/model';
import type { Scope, WorkspaceRole } from '../identity/scopes';
import { scopesForRole } from '../identity/scopes';
import { DomainError } from '../shared/errors';
import type { WorkspaceId } from '../shared/ids';
import type { AccessContext } from './access-context';
import { issueAccessContext } from './access-context';
import type { Principal } from './principal';

/**
 * The single gate between an authenticated principal and a workspace's data.
 * Runs on every request server-side, and locally on-device with the same code.
 *
 * Non-membership is reported as NOT_FOUND so callers cannot probe which
 * workspace ids exist.
 */
const RANK: Record<WorkspaceRole, number> = { VIEWER: 0, EDITOR: 1, OWNER: 2 };

export async function authorize(
  identity: IdentityRepository,
  principal: Principal,
  workspaceId: WorkspaceId,
  /** Caps the result (e.g. a read-only member of a shared space on this device). Never widens it. */
  options: { maxRole?: WorkspaceRole } = {},
): Promise<AccessContext> {
  const notFound = () => new DomainError('NOT_FOUND', 'Espacio no encontrado');

  if (principal.kind === 'api-token' && principal.workspaceId !== workspaceId) {
    throw notFound();
  }

  const [user, workspace, membership] = await Promise.all([
    identity.getUser(principal.userId),
    identity.getWorkspace(workspaceId),
    identity.getMembership(workspaceId, principal.userId),
  ]);
  if (!user || user.deletedAt !== null) {
    throw new DomainError('UNAUTHENTICATED', 'Sesión no válida');
  }
  if (!workspace || workspace.deletedAt !== null || !membership || membership.status !== 'ACTIVE') {
    throw notFound();
  }

  const role: WorkspaceRole = options.maxRole && RANK[options.maxRole] < RANK[membership.role] ? options.maxRole : membership.role;
  const roleScopes = scopesForRole(role);
  const scopes: ReadonlySet<Scope> =
    principal.kind === 'api-token'
      ? new Set(principal.scopes.filter((s) => roleScopes.has(s)))
      : roleScopes;

  return issueAccessContext({
    userId: principal.userId,
    workspaceId,
    role,
    scopes,
    principalKind: principal.kind,
  });
}
