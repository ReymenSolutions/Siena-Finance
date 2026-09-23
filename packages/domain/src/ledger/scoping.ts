import { DomainError } from '../shared/errors';
import type { WorkspaceId } from '../shared/ids';
import type { WorkspaceOwned } from '../shared/sync';

/** Guard for repository writes: an entity may only be saved into its own workspace. */
export function assertOwnedBy(entity: WorkspaceOwned, workspaceId: WorkspaceId): void {
  if (entity.workspaceId !== workspaceId) {
    throw new DomainError('FORBIDDEN', 'El registro pertenece a otro espacio');
  }
}
