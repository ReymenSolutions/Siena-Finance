import { z } from 'zod';
import { nameText } from '../shared/schemas';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { DomainError } from '../shared/errors';
import type { IdGenerator, MembershipId, UserId, WorkspaceId } from '../shared/ids';
import { isSupportedCurrency } from '../shared/money';
import type { Clock } from '../shared/sync';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { IdentityRepository, User, Workspace, WorkspaceMembership } from './model';
import type { WorkspaceRole } from './scopes';

const spaceInput = z.object({
  name: nameText(80),
  baseCurrency: z.string().refine(isSupportedCurrency, 'Moneda no soportada'),
});

const localOwnerInput = spaceInput.extend({
  displayName: z.string().trim().min(1).max(80),
});

export interface WorkspaceServiceDeps {
  readonly identity: IdentityRepository;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}

export class WorkspaceService {
  constructor(private readonly deps: WorkspaceServiceDeps) {}

  /**
   * First-launch bootstrap for the single-user Alpha: creates a local identity,
   * its personal workspace and an OWNER membership. The app persists the
   * returned ids in local settings.
   */
  async createLocalOwner(input: z.input<typeof localOwnerInput>): Promise<{ user: User; workspace: Workspace }> {
    const data = parseInput(localOwnerInput, input);
    const user: User = {
      id: this.deps.ids.next() as UserId,
      displayName: data.displayName,
      identityKind: 'LOCAL',
      ...newSyncMetadata(this.deps.clock),
    };
    await this.deps.identity.saveUser(user);
    const workspace = await this.createWorkspace(user.id, 'PERSONAL', data);
    return { user, workspace };
  }

  /**
   * Any authenticated user may open a new space they own. The caller's user id
   * must come from a verified principal, never from request input.
   */
  async createSharedWorkspace(ownerId: UserId, input: z.input<typeof spaceInput>): Promise<Workspace> {
    return this.createWorkspace(ownerId, 'SHARED', parseInput(spaceInput, input));
  }

  async addMember(ctx: AccessContext, userId: UserId, role: Exclude<WorkspaceRole, 'OWNER'>): Promise<WorkspaceMembership> {
    requireScope(ctx, 'members:manage');
    const workspace = await this.deps.identity.getWorkspace(ctx.workspaceId);
    if (!workspace) throw new DomainError('NOT_FOUND', 'Espacio no encontrado');
    if (workspace.kind === 'PERSONAL') {
      throw new DomainError('FORBIDDEN', 'Un espacio personal no admite otros miembros');
    }
    if (!(await this.deps.identity.getUser(userId))) {
      throw new DomainError('NOT_FOUND', 'Usuario no encontrado');
    }
    const existing = await this.deps.identity.getMembership(ctx.workspaceId, userId);
    if (existing?.status === 'ACTIVE') {
      throw new DomainError('CONFLICT', 'El usuario ya es miembro de este espacio');
    }
    const membership = this.newMembership(ctx.workspaceId, userId, role);
    await this.deps.identity.saveMembership(membership);
    return membership;
  }

  async revokeMember(ctx: AccessContext, userId: UserId): Promise<void> {
    requireScope(ctx, 'members:manage');
    const membership = await this.deps.identity.getMembership(ctx.workspaceId, userId);
    if (!membership || membership.status !== 'ACTIVE') {
      throw new DomainError('NOT_FOUND', 'Miembro no encontrado');
    }
    if (membership.role === 'OWNER') {
      throw new DomainError('FORBIDDEN', 'No se puede revocar al propietario del espacio');
    }
    const now = this.deps.clock.now().toISOString();
    await this.deps.identity.saveMembership({
      ...membership,
      status: 'REVOKED',
      updatedAt: now,
      version: membership.version + 1,
    });
  }

  private async createWorkspace(
    ownerId: UserId,
    kind: Workspace['kind'],
    data: z.output<typeof spaceInput>,
  ): Promise<Workspace> {
    const workspace: Workspace = {
      id: this.deps.ids.next() as WorkspaceId,
      kind,
      name: data.name,
      baseCurrency: data.baseCurrency,
      createdBy: ownerId,
      ...newSyncMetadata(this.deps.clock),
    };
    await this.deps.identity.saveWorkspace(workspace);
    await this.deps.identity.saveMembership(this.newMembership(workspace.id, ownerId, 'OWNER'));
    return workspace;
  }

  private newMembership(workspaceId: WorkspaceId, userId: UserId, role: WorkspaceRole): WorkspaceMembership {
    return {
      id: this.deps.ids.next() as MembershipId,
      workspaceId,
      userId,
      role,
      status: 'ACTIVE',
      ...newSyncMetadata(this.deps.clock),
    };
  }
}
