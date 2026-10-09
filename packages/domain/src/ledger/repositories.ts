import type { MonitoringRule } from '../investments/intelligence/monitoring-schemas';
import type { SavedOpportunity } from '../investments/intelligence/scout-schemas';
import type { InvestmentThesisRevision } from '../investments/intelligence/thesis-schemas';
import type { InvestmentRiskPolicy } from '../investments/intelligence/portfolio-schemas';
import type { AccessContext } from '../access/access-context';
import type { AuditEvent } from '../audit/model';
import type { Budget } from '../budgets/model';
import type { MerchantRule, ShortcutIntegration, TransactionImport } from '../imports/model';
import type { NotificationRepository } from '../notifications/model';
import type { Asset, InvestmentTransaction, PriceSnapshot } from '../investments/model';
import type { InvestmentPositionStrategy, InvestmentThesis } from '../investments/intelligence/model';
import type { RecurringRule } from '../recurring/model';
import type { ExchangeRate, WorkspaceSettings } from '../settings/model';
import type { LocalDate } from '../shared/dates';
import type {
  AccountId,
  AssetId,
  BudgetId,
  CategoryId,
  ExchangeRateId,
  InvestmentTransactionId,
  PriceSnapshotId,
  RecurringRuleId,
  TagId,
  TransactionId,
  WorkspaceId,
  MerchantRuleId,
  ShortcutIntegrationId,
  TransactionImportId,
} from '../shared/ids';
import type { Account, Category, Tag, Transaction } from './model';

/**
 * Repositories bound to one workspace. Implementations must:
 *  - filter every read by the bound workspace id (a row from another workspace
 *    is indistinguishable from a missing row), and
 *  - reject writes whose `workspaceId` differs from the bound one, or that
 *    reference rows of another workspace.
 */
export interface ScopedRepository<T, Id> {
  get(id: Id): Promise<T | null>;
  list(): Promise<T[]>;
  save(entity: T): Promise<void>;
}

export interface TransactionQuery {
  readonly accountId?: AccountId;
  /** Inclusive local-date bounds. */
  readonly from?: LocalDate;
  readonly to?: LocalDate;
  readonly includeDeleted?: boolean;
}

export interface TransactionRepository extends ScopedRepository<Transaction, TransactionId> {
  query(query: TransactionQuery): Promise<Transaction[]>;
}

export interface SettingsRepository {
  get(): Promise<WorkspaceSettings | null>;
  save(settings: WorkspaceSettings): Promise<void>;
}

export interface AuditRepository {
  append(event: AuditEvent): Promise<void>;
  list(limit: number): Promise<AuditEvent[]>;
}

export interface WorkspaceRepositories {
  readonly workspaceId: WorkspaceId;
  readonly accounts: ScopedRepository<Account, AccountId>;
  readonly categories: ScopedRepository<Category, CategoryId>;
  readonly tags: ScopedRepository<Tag, TagId>;
  readonly transactions: TransactionRepository;
  readonly budgets: ScopedRepository<Budget, BudgetId>;
  readonly recurringRules: ScopedRepository<RecurringRule, RecurringRuleId>;
  readonly exchangeRates: ScopedRepository<ExchangeRate, ExchangeRateId>;
  readonly assets: ScopedRepository<Asset, AssetId>;
  readonly investmentTransactions: ScopedRepository<InvestmentTransaction, InvestmentTransactionId>;
  readonly priceSnapshots: ScopedRepository<PriceSnapshot, PriceSnapshotId>;
  readonly investmentStrategies: ScopedRepository<InvestmentPositionStrategy, string>;
  readonly monitoringRules: ScopedRepository<MonitoringRule,string>;
  readonly savedOpportunities: ScopedRepository<SavedOpportunity,string>;
  readonly investmentRiskPolicies: ScopedRepository<InvestmentRiskPolicy, string>;
  readonly investmentThesisRevisions: ScopedRepository<InvestmentThesisRevision, string>;
  readonly investmentTheses: ScopedRepository<InvestmentThesis, string>;
  readonly settings: SettingsRepository;
  readonly audit: AuditRepository;
  readonly notifications: NotificationRepository;
  /** Unique (integrationId, externalEventId): saving a second one throws CONFLICT. */
  readonly transactionImports: ScopedRepository<TransactionImport, TransactionImportId>;
  /** Unique pattern per workspace. */
  readonly merchantRules: ScopedRepository<MerchantRule, MerchantRuleId>;
  readonly shortcutIntegrations: ScopedRepository<ShortcutIntegration, ShortcutIntegrationId>;
}

/**
 * Entry point to ledger persistence. The only way to obtain repositories is
 * with an AccessContext minted by `authorize()`, so unscoped queries cannot be
 * written by accident.
 */
export interface LedgerStore {
  forWorkspace(ctx: AccessContext): WorkspaceRepositories;
  /**
   * Runs `work` so that either all of its writes persist or none do.
   * Used for multi-row operations such as restoring a backup.
   */
  atomically<T>(work: () => Promise<T>): Promise<T>;
}
