import type { ApiTokenId, MembershipId, UserId, WorkspaceId } from '../shared/ids';
import type { CurrencyCode } from '../shared/money';
import type { SyncMetadata } from '../shared/sync';
import type { Scope, WorkspaceRole } from './scopes';

/**
 * A User is an identity that authenticates. It does NOT own financial rows
 * directly: financial data belongs to a Workspace, and users reach it through
 * memberships. See docs/adr/0001-multi-user-readiness.md.
 */
export interface User extends SyncMetadata {
  readonly id: UserId;
  readonly displayName: string;
  /**
   * LOCAL: created on-device, no server account yet (single-user Alpha).
   * LINKED: bound to a server identity; the id is kept, never re-keyed.
   */
  readonly identityKind: 'LOCAL' | 'LINKED';
}

/**
 * A Workspace ("espacio financiero") is the unit of ownership, isolation and
 * sync. PERSONAL workspaces have exactly one member; SHARED workspaces can have
 * several. Both use the same ledger tables — shared spaces need no migration.
 */
export interface Workspace extends SyncMetadata {
  readonly id: WorkspaceId;
  readonly kind: 'PERSONAL' | 'SHARED';
  readonly name: string;
  readonly baseCurrency: CurrencyCode;
  readonly createdBy: UserId;
}

export interface WorkspaceMembership extends SyncMetadata {
  readonly id: MembershipId;
  readonly workspaceId: WorkspaceId;
  readonly userId: UserId;
  readonly role: WorkspaceRole;
  readonly status: 'ACTIVE' | 'REVOKED';
}

/**
 * Device / API token (spec §194). Always bound to one user AND one workspace;
 * the raw secret is never stored, only its hash.
 */
export interface ApiToken {
  readonly id: ApiTokenId;
  readonly userId: UserId;
  readonly workspaceId: WorkspaceId;
  readonly name: string;
  readonly scopes: readonly Scope[];
  readonly tokenHash: string;
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
  readonly expiresAt: string | null;
  readonly revokedAt: string | null;
}

/**
 * Identity data is not workspace-scoped: it is what the authorization layer
 * consults to decide which workspace a principal may enter. It must never be
 * exposed directly to clients.
 */
export interface IdentityRepository {
  getUser(id: UserId): Promise<User | null>;
  saveUser(user: User): Promise<void>;
  getWorkspace(id: WorkspaceId): Promise<Workspace | null>;
  saveWorkspace(workspace: Workspace): Promise<void>;
  getMembership(workspaceId: WorkspaceId, userId: UserId): Promise<WorkspaceMembership | null>;
  listMembershipsForUser(userId: UserId): Promise<WorkspaceMembership[]>;
  listMembers(workspaceId: WorkspaceId): Promise<WorkspaceMembership[]>;
  saveMembership(membership: WorkspaceMembership): Promise<void>;
}
