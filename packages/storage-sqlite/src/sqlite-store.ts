import type {
  AccessContext,
  Account,
  Category,
  IdentityRepository,
  LedgerStore,
  ScopedRepository,
  SyncMetadata,
  Transaction,
  TransactionQuery,
  TransactionRepository,
  User,
  UserId,
  Workspace,
  WorkspaceId,
  WorkspaceMembership,
  WorkspaceRepositories,
} from '@siena/domain';
import { DomainError, assertAccessContext, assertOwnedBy } from '@siena/domain';
import type { SqlDriver, SqlRow, SqlValue } from './driver';

type Kind = 'text' | 'int' | 'money';
type Field<T> = readonly [keyof T & string, string, Kind];

interface TableSpec<T> {
  readonly table: string;
  readonly fields: readonly Field<T>[];
}

const SYNC_FIELDS: readonly Field<SyncMetadata>[] = [
  ['createdAt', 'created_at', 'text'],
  ['updatedAt', 'updated_at', 'text'],
  ['version', 'version', 'int'],
  ['deletedAt', 'deleted_at', 'text'],
  ['originDeviceId', 'origin_device_id', 'text'],
];

function spec<T extends SyncMetadata>(table: string, fields: readonly Field<T>[]): TableSpec<T> {
  return { table, fields: [...fields, ...(SYNC_FIELDS as readonly Field<T>[])] };
}

const USERS = spec<User>('users', [
  ['id', 'id', 'text'],
  ['displayName', 'display_name', 'text'],
  ['identityKind', 'identity_kind', 'text'],
]);
const WORKSPACES = spec<Workspace>('workspaces', [
  ['id', 'id', 'text'],
  ['kind', 'kind', 'text'],
  ['name', 'name', 'text'],
  ['baseCurrency', 'base_currency', 'text'],
  ['createdBy', 'created_by', 'text'],
]);
const MEMBERS = spec<WorkspaceMembership>('workspace_members', [
  ['id', 'id', 'text'],
  ['workspaceId', 'workspace_id', 'text'],
  ['userId', 'user_id', 'text'],
  ['role', 'role', 'text'],
  ['status', 'status', 'text'],
]);
const ACCOUNTS = spec<Account>('accounts', [
  ['id', 'id', 'text'],
  ['workspaceId', 'workspace_id', 'text'],
  ['createdBy', 'created_by', 'text'],
  ['name', 'name', 'text'],
  ['type', 'type', 'text'],
  ['currency', 'currency', 'text'],
  ['openingBalanceMinor', 'opening_balance_minor', 'money'],
  ['archivedAt', 'archived_at', 'text'],
]);
const CATEGORIES = spec<Category>('categories', [
  ['id', 'id', 'text'],
  ['workspaceId', 'workspace_id', 'text'],
  ['createdBy', 'created_by', 'text'],
  ['name', 'name', 'text'],
  ['kind', 'kind', 'text'],
  ['parentId', 'parent_id', 'text'],
]);
const TRANSACTIONS = spec<Transaction>('transactions', [
  ['id', 'id', 'text'],
  ['workspaceId', 'workspace_id', 'text'],
  ['createdBy', 'created_by', 'text'],
  ['type', 'type', 'text'],
  ['amountMinor', 'amount_minor', 'money'],
  ['currency', 'currency', 'text'],
  ['accountId', 'account_id', 'text'],
  ['destinationAccountId', 'destination_account_id', 'text'],
  ['categoryId', 'category_id', 'text'],
  ['adjustmentDirection', 'adjustment_direction', 'text'],
  ['merchantName', 'merchant_name', 'text'],
  ['note', 'note', 'text'],
  ['occurredAt', 'occurred_at', 'text'],
  ['source', 'source', 'text'],
]);

function fromRow<T>(s: TableSpec<T>, row: SqlRow): T {
  const entity: Record<string, unknown> = {};
  for (const [key, column, kind] of s.fields) {
    const value = row[column];
    entity[key] =
      value === null || value === undefined
        ? null
        : kind === 'int'
          ? Number(value)
          : kind === 'money'
            ? BigInt(value)
            : String(value);
  }
  return entity as T;
}

function toParams<T>(s: TableSpec<T>, entity: T): SqlValue[] {
  return s.fields.map(([key]) => (entity[key] ?? null) as SqlValue);
}

function upsertSql<T>(s: TableSpec<T>, guard?: string): string {
  const columns = s.fields.map(([, c]) => c);
  const updates = columns.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`);
  return `INSERT INTO ${s.table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
    ON CONFLICT (id) DO UPDATE SET ${updates.join(', ')}${guard ? ` WHERE ${guard}` : ''}`;
}

function select<T>(s: TableSpec<T>): string {
  return `SELECT ${s.fields.map(([, c]) => c).join(', ')} FROM ${s.table}`;
}

/**
 * SQLite implementation of the identity and ledger ports. Every ledger query
 * carries `workspace_id = ?` bound from the AccessContext; the schema's
 * composite foreign keys enforce the same boundary at the database level.
 */
export class SqliteStore implements IdentityRepository, LedgerStore {
  constructor(private readonly db: SqlDriver) {}

  async getUser(id: UserId) {
    return this.one(USERS, `${select(USERS)} WHERE id = ?`, [id]);
  }
  async saveUser(user: User) {
    this.db.run(upsertSql(USERS), toParams(USERS, user));
  }
  async getWorkspace(id: WorkspaceId) {
    return this.one(WORKSPACES, `${select(WORKSPACES)} WHERE id = ?`, [id]);
  }
  async saveWorkspace(workspace: Workspace) {
    this.db.run(upsertSql(WORKSPACES), toParams(WORKSPACES, workspace));
  }
  async getMembership(workspaceId: WorkspaceId, userId: UserId) {
    return this.one(MEMBERS, `${select(MEMBERS)} WHERE workspace_id = ? AND user_id = ?`, [workspaceId, userId]);
  }
  async listMembershipsForUser(userId: UserId) {
    return this.db.all(`${select(MEMBERS)} WHERE user_id = ?`, [userId]).map((r) => fromRow(MEMBERS, r));
  }
  async listMembers(workspaceId: WorkspaceId) {
    return this.db.all(`${select(MEMBERS)} WHERE workspace_id = ?`, [workspaceId]).map((r) => fromRow(MEMBERS, r));
  }
  async saveMembership(membership: WorkspaceMembership) {
    this.db.transaction(() => {
      this.db.run('DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND id <> ?', [
        membership.workspaceId,
        membership.userId,
        membership.id,
      ]);
      this.db.run(upsertSql(MEMBERS), toParams(MEMBERS, membership));
    });
  }

  forWorkspace(ctx: AccessContext): WorkspaceRepositories {
    assertAccessContext(ctx);
    const workspaceId = ctx.workspaceId;
    const accounts = this.scoped(ACCOUNTS, workspaceId);
    const categories = this.scoped(CATEGORIES, workspaceId);
    const txBase = this.scoped(TRANSACTIONS, workspaceId);
    const transactions: TransactionRepository = {
      ...txBase,
      query: async (q: TransactionQuery) => {
        const where = ['workspace_id = ?'];
        const params: SqlValue[] = [workspaceId];
        if (q.includeDeleted !== true) where.push('deleted_at IS NULL');
        if (q.accountId !== undefined) {
          where.push('(account_id = ? OR destination_account_id = ?)');
          params.push(q.accountId, q.accountId);
        }
        if (q.from !== undefined) {
          where.push('occurred_at >= ?');
          params.push(q.from);
        }
        if (q.to !== undefined) {
          where.push('occurred_at < ?');
          params.push(q.to);
        }
        return this.db
          .all(`${select(TRANSACTIONS)} WHERE ${where.join(' AND ')} ORDER BY occurred_at, id`, params)
          .map((r) => fromRow(TRANSACTIONS, r));
      },
    };
    return { workspaceId, accounts, categories, transactions };
  }

  private one<T>(s: TableSpec<T>, sql: string, params: SqlValue[]): T | null {
    const row = this.db.get(sql, params);
    return row ? fromRow(s, row) : null;
  }

  private scoped<T extends { id: string; workspaceId: WorkspaceId; createdBy: UserId }>(
    s: TableSpec<T>,
    workspaceId: WorkspaceId,
  ): ScopedRepository<T, T['id']> {
    const upsert = upsertSql(s, `${s.table}.workspace_id = excluded.workspace_id`);
    return {
      get: async (id) => this.one(s, `${select(s)} WHERE workspace_id = ? AND id = ?`, [workspaceId, id]),
      list: async () =>
        this.db.all(`${select(s)} WHERE workspace_id = ? ORDER BY created_at, id`, [workspaceId]).map((r) => fromRow(s, r)),
      save: async (entity) => {
        assertOwnedBy(entity, workspaceId);
        let changes: number;
        try {
          ({ changes } = this.db.run(upsert, toParams(s, entity)));
        } catch (error) {
          if (error instanceof Error && /FOREIGN KEY constraint failed/.test(error.message)) {
            throw new DomainError('FORBIDDEN', 'Referencia a un registro de otro espacio');
          }
          throw error;
        }
        if (changes === 0) {
          // The id exists in another workspace; the guarded upsert refused it.
          throw new DomainError('FORBIDDEN', 'El registro pertenece a otro espacio');
        }
      },
    };
  }
}
