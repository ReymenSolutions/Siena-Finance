import type { AccessContext } from '../access/access-context';
import { assertAccessContext } from '../access/access-context';
import type { IdentityRepository, User, Workspace, WorkspaceMembership } from '../identity/model';
import type { Account, Category, Transaction } from '../ledger/model';
import type { LedgerStore, ScopedRepository, TransactionRepository, WorkspaceRepositories } from '../ledger/repositories';
import { assertOwnedBy } from '../ledger/scoping';
import { DomainError } from '../shared/errors';
import type { UserId, WorkspaceId } from '../shared/ids';
import type { WorkspaceOwned } from '../shared/sync';

type Row = WorkspaceOwned & { readonly id: string };

/**
 * Reference implementation of the persistence ports. Used by domain tests and
 * as the executable specification that other stores are checked against.
 */
export class InMemoryStore implements IdentityRepository, LedgerStore {
  private readonly users = new Map<string, User>();
  private readonly workspaces = new Map<string, Workspace>();
  private readonly memberships = new Map<string, WorkspaceMembership>();
  private readonly accounts = new Map<string, Account>();
  private readonly categories = new Map<string, Category>();
  private readonly transactions = new Map<string, Transaction>();

  async getUser(id: UserId) {
    return this.users.get(id) ?? null;
  }
  async saveUser(user: User) {
    this.users.set(user.id, user);
  }
  async getWorkspace(id: WorkspaceId) {
    return this.workspaces.get(id) ?? null;
  }
  async saveWorkspace(workspace: Workspace) {
    this.workspaces.set(workspace.id, workspace);
  }
  async getMembership(workspaceId: WorkspaceId, userId: UserId) {
    for (const m of this.memberships.values()) {
      if (m.workspaceId === workspaceId && m.userId === userId) return m;
    }
    return null;
  }
  async listMembershipsForUser(userId: UserId) {
    return [...this.memberships.values()].filter((m) => m.userId === userId);
  }
  async listMembers(workspaceId: WorkspaceId) {
    return [...this.memberships.values()].filter((m) => m.workspaceId === workspaceId);
  }
  async saveMembership(membership: WorkspaceMembership) {
    const existing = await this.getMembership(membership.workspaceId, membership.userId);
    if (existing && existing.id !== membership.id) this.memberships.delete(existing.id);
    this.memberships.set(membership.id, membership);
  }

  forWorkspace(ctx: AccessContext): WorkspaceRepositories {
    assertAccessContext(ctx);
    const workspaceId = ctx.workspaceId;
    const accounts = this.scoped(this.accounts, workspaceId);
    const categories = this.scoped(this.categories, workspaceId, (c) => {
      if (c.parentId !== null) this.requireRef(this.categories, c.parentId, workspaceId);
    });
    const txBase = this.scoped(this.transactions, workspaceId, (t) => {
      this.requireRef(this.accounts, t.accountId, workspaceId);
      if (t.destinationAccountId !== null) this.requireRef(this.accounts, t.destinationAccountId, workspaceId);
      if (t.categoryId !== null) this.requireRef(this.categories, t.categoryId, workspaceId);
    });
    const transactions: TransactionRepository = {
      ...txBase,
      query: async (q) =>
        (await txBase.list())
          .filter((t) => q.includeDeleted === true || t.deletedAt === null)
          .filter((t) => q.accountId === undefined || t.accountId === q.accountId || t.destinationAccountId === q.accountId)
          .filter((t) => q.from === undefined || t.occurredAt >= q.from)
          .filter((t) => q.to === undefined || t.occurredAt < q.to)
          .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id)),
    };
    return { workspaceId, accounts, categories, transactions };
  }

  private scoped<T extends Row>(
    table: Map<string, T>,
    workspaceId: WorkspaceId,
    checkRefs: (entity: T) => void = () => {},
  ): ScopedRepository<T, T['id'] & string> {
    return {
      get: async (id) => {
        const row = table.get(id);
        return row && row.workspaceId === workspaceId ? row : null;
      },
      list: async () => [...table.values()].filter((row) => row.workspaceId === workspaceId),
      save: async (entity) => {
        assertOwnedBy(entity, workspaceId);
        const existing = table.get(entity.id);
        if (existing && existing.workspaceId !== workspaceId) {
          throw new DomainError('FORBIDDEN', 'El registro pertenece a otro espacio');
        }
        checkRefs(entity);
        table.set(entity.id, entity);
      },
    };
  }

  /** Mirrors the composite (workspace_id, id) foreign keys of the SQL schemas. */
  private requireRef(table: Map<string, Row>, id: string, workspaceId: WorkspaceId): void {
    if (table.get(id)?.workspaceId !== workspaceId) {
      throw new DomainError('FORBIDDEN', 'Referencia a un registro de otro espacio');
    }
  }
}
