import type { AccessContext } from '../access/access-context';
import type { AccountId, CategoryId, TransactionId, WorkspaceId } from '../shared/ids';
import type { Account, Category, Transaction } from './model';

/**
 * Repositories bound to one workspace. Implementations must:
 *  - filter every read by the bound workspace id (a row from another workspace
 *    is indistinguishable from a missing row), and
 *  - reject writes whose `workspaceId` differs from the bound one.
 */
export interface ScopedRepository<T, Id> {
  get(id: Id): Promise<T | null>;
  list(): Promise<T[]>;
  save(entity: T): Promise<void>;
}

export interface TransactionQuery {
  readonly accountId?: AccountId;
  readonly from?: string;
  readonly to?: string;
  readonly includeDeleted?: boolean;
}

export interface TransactionRepository extends ScopedRepository<Transaction, TransactionId> {
  query(query: TransactionQuery): Promise<Transaction[]>;
}

export interface WorkspaceRepositories {
  readonly workspaceId: WorkspaceId;
  readonly accounts: ScopedRepository<Account, AccountId>;
  readonly categories: ScopedRepository<Category, CategoryId>;
  readonly transactions: TransactionRepository;
}

/**
 * Entry point to ledger persistence. The only way to obtain repositories is
 * with an AccessContext minted by `authorize()`, so unscoped queries cannot be
 * written by accident.
 */
export interface LedgerStore {
  forWorkspace(ctx: AccessContext): WorkspaceRepositories;
}
