import type { IdentityRepository } from '../identity/model';
import type { Scope } from '../identity/scopes';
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
export async function authorize(
  identity: IdentityRepository,
  principal: Principal,
  workspaceId: WorkspaceId,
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

  const roleScopes = scopesForRole(membership.role);
  const scopes: ReadonlySet<Scope> =
    principal.kind === 'api-token'
      ? new Set(principal.scopes.filter((s) => roleScopes.has(s)))
      : roleScopes;

  return issueAccessContext({
    userId: principal.userId,
    workspaceId,
    role: membership.role,
    scopes,
    principalKind: principal.kind,
  });
}
