import { DomainError } from '../shared/errors';
import type { WorkspaceId } from '../shared/ids';

/** Guard for repository writes: an entity may only be saved into its own workspace. */
export function assertOwnedBy(entity: { readonly workspaceId: WorkspaceId }, workspaceId: WorkspaceId): void {
  if (entity.workspaceId !== workspaceId) {
    throw new DomainError('FORBIDDEN', 'El registro pertenece a otro espacio');
  }
}
