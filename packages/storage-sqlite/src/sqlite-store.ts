import { monitoringRuleSchema,type MonitoringRule } from '@siena/domain';
import { savedOpportunitySchema,type SavedOpportunity } from '@siena/domain';
import { thesisRevisionSchema } from '@siena/domain';
import type { InvestmentThesisRevision } from '@siena/domain';
import { investmentRiskPolicySchema } from '@siena/domain';
import type { InvestmentRiskPolicy } from '@siena/domain';
import type {
  AccessContext,
  Account,
  Asset,
  AuditEvent,
  Budget,
  Category,
  ExchangeRate,
  IdentityRepository,
  InvestmentTransaction,
  InvestmentPositionStrategy,
  InvestmentThesis,
  LedgerStore,
  PriceSnapshot,
  RecurringRule,
  ScopedRepository,
  SyncMetadata,
  Tag,
  Transaction,
  TransactionQuery,
  TransactionRepository,
  User,
  UserId,
  Workspace,
  WorkspaceId,
  WorkspaceMembership,
  WorkspaceRepositories,
  MerchantRule,
  Notification,
  NotificationRepository,
  ShortcutIntegration,
  TransactionImport,
  WorkspaceSettings,
} from '@siena/domain';
import { DomainError, assertAccessContext, assertOwnedBy, investmentStrategyRowSchema, investmentThesisRowSchema, validateAssetIdentity } from '@siena/domain';
import type { SqlDriver, SqlRow, SqlValue } from './driver';

/**
 * Column kinds:
 *  text   — string | null
 *  int    — JS number (small integers, versions, days)
 *  money  — bigint minor units stored as INTEGER
 *  fixed8 — bigint fixed-point stored as TEXT (exact in every JS driver)
 *  bool   — boolean stored as 0/1
 *  json   — arrays stored as JSON text
 *  day    — number 1–31 or the string 'LAST'
 *  tiers  — yield tiers, JSON with the limits as strings ([{"upToMinor":"2500000","rateBps":1300}]); NULL when not tracked
 */
type Kind = 'text' | 'int' | 'real' | 'money' | 'fixed8' | 'bool' | 'json' | 'object' | 'nullable-object' | 'day' | 'tiers';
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

const OWNED = [
  ['id', 'id', 'text'],
  ['workspaceId', 'workspace_id', 'text'],
  ['createdBy', 'created_by', 'text'],
] as const;

const STRATEGIES = spec<InvestmentPositionStrategy>('investment_strategies', [
  ...OWNED, ['accountId', 'account_id', 'text'], ['assetId', 'asset_id', 'text'],
  ['strategy', 'strategy', 'text'], ['timeHorizon', 'time_horizon', 'object'],
  ['targetReturn', 'target_return', 'nullable-object'], ['maxPositionSizeBps', 'max_position_size_bps', 'int'], ['riskLevel', 'risk_level', 'text'], ['targetAllocationBps', 'target_allocation_bps', 'int'], ['effectiveThesisId', 'effective_thesis_id', 'text'],
]);
const RISK_POLICIES = spec<InvestmentRiskPolicy>('investment_risk_policies', [
  ...OWNED, ['accountIds', 'account_ids', 'json'], ['baseCurrency', 'base_currency', 'text'], ['maxSinglePositionBps', 'max_single_position_bps', 'int'], ['maxSectorExposureBps', 'max_sector_exposure_bps', 'int'], ['maxHighRiskExposureBps', 'max_high_risk_exposure_bps', 'int'], ['reserve', 'reserve', 'object'], ['riskTolerance', 'risk_tolerance', 'text'], ['origin', 'origin', 'text'],
]);
const THESES = spec<InvestmentThesis>('investment_theses', [
  ...OWNED, ['strategyId', 'strategy_id', 'text'], ['accountId', 'account_id', 'text'], ['assetId', 'asset_id', 'text'],
  ['entryPrice', 'entry_price', 'text'], ['initialPositionSizeMinor', 'initial_position_size_minor', 'text'], ['currency', 'currency', 'text'],
  ['investmentReasons', 'investment_reasons', 'json'], ['bullCase', 'bull_case', 'text'], ['baseCase', 'base_case', 'text'], ['bearCase', 'bear_case', 'text'],
  ['risks', 'risks', 'json'], ['invalidationConditions', 'invalidation_conditions', 'json'], ['targetPrices', 'target_prices', 'json'],
  ['reviewEvents', 'review_events', 'json'], ['notes', 'notes', 'text'], ['status', 'status', 'text'], ['thesisDetails', 'thesis_details', 'nullable-object'],
]);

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
  ...OWNED,
  ['name', 'name', 'text'],
  ['type', 'type', 'text'],
  ['currency', 'currency', 'text'],
  ['openingBalanceMinor', 'opening_balance_minor', 'money'],
  ['includeInLiquidity', 'include_in_liquidity', 'bool'],
  ['institution', 'institution', 'text'],
  ['last4', 'last4', 'text'],
  ['creditLimitMinor', 'credit_limit_minor', 'money'],
  ['statementDay', 'statement_day', 'int'],
  ['paymentDueDay', 'payment_due_day', 'int'],
  ['notes', 'notes', 'text'],
  ['archivedAt', 'archived_at', 'text'],
  ['purpose', 'purpose', 'text'],
  ['targetMinor', 'target_minor', 'money'],
  ['dueOn', 'due_on', 'text'],
  ['installmentMinor', 'installment_minor', 'money'],
  ['interestRateBps', 'interest_rate_bps', 'int'],
  ['interestVat', 'interest_vat', 'bool'],
  ['interestVatBps', 'interest_vat_bps', 'int'],
  ['yieldTiers', 'yield_tiers', 'tiers'],
  ['yieldRatesOn', 'yield_rates_on', 'text'],
  ['goalAccountIds', 'goal_account_ids', 'json'],
  ['lendRateBps', 'lend_rate_bps', 'int'],
  ['lendPeriod', 'lend_period', 'text'],
  ['lendStartOn', 'lend_start_on', 'text'],
  ['lendPeriodsCharged', 'lend_periods_charged', 'int'],
  ['lendInterestMinor', 'lend_interest_minor', 'money'],
]);
const CATEGORIES = spec<Category>('categories', [
  ...OWNED,
  ['name', 'name', 'text'],
  ['kind', 'kind', 'text'],
  ['parentId', 'parent_id', 'text'],
  ['icon', 'icon', 'text'],
  ['color', 'color', 'text'],
  ['sortOrder', 'sort_order', 'int'],
]);
const TAGS = spec<Tag>('tags', [...OWNED, ['name', 'name', 'text'], ['color', 'color', 'text']]);
/** `tagIds` lives in transaction_tags and is handled separately. */
const TRANSACTIONS = spec<Transaction>('transactions', [
  ...OWNED,
  ['type', 'type', 'text'],
  ['amountMinor', 'amount_minor', 'money'],
  ['currency', 'currency', 'text'],
  ['accountId', 'account_id', 'text'],
  ['destinationAccountId', 'destination_account_id', 'text'],
  ['destinationAmountMinor', 'destination_amount_minor', 'money'],
  ['categoryId', 'category_id', 'text'],
  ['adjustmentDirection', 'adjustment_direction', 'text'],
  ['merchantName', 'merchant_name', 'text'],
  ['note', 'note', 'text'],
  ['occurredAt', 'occurred_at', 'text'],
  ['occurredOn', 'occurred_on', 'text'],
  ['source', 'source', 'text'],
  ['exchangeRate', 'exchange_rate', 'text'],
  ['baseAmountMinor', 'base_amount_minor', 'money'],
  ['recurringRuleId', 'recurring_rule_id', 'text'],
  ['recurrenceOn', 'recurrence_on', 'text'],
]);
const BUDGETS = spec<Budget>('budgets', [
  ...OWNED,
  ['name', 'name', 'text'],
  ['scope', 'scope', 'text'],
  ['categoryIds', 'category_ids', 'json'],
  ['amountMinor', 'amount_minor', 'money'],
  ['period', 'period', 'text'],
  ['customStart', 'custom_start', 'text'],
  ['customEnd', 'custom_end', 'text'],
  ['startsOn', 'starts_on', 'text'],
  ['closedOn', 'closed_on', 'text'],
  ['recurring', 'recurring', 'bool'],
  ['alertThresholds', 'alert_thresholds', 'json'],
]);
const RULES = spec<RecurringRule>('recurring_rules', [
  ...OWNED,
  ['name', 'name', 'text'],
  ['type', 'type', 'text'],
  ['amountMinor', 'amount_minor', 'money'],
  ['currency', 'currency', 'text'],
  ['accountId', 'account_id', 'text'],
  ['destinationAccountId', 'destination_account_id', 'text'],
  ['categoryId', 'category_id', 'text'],
  ['merchantName', 'merchant_name', 'text'],
  ['frequency', 'frequency', 'text'],
  ['interval', 'interval', 'int'],
  ['startOn', 'start_on', 'text'],
  ['endOn', 'end_on', 'text'],
  ['dayOfMonth', 'day_of_month', 'day'],
  ['isSubscription', 'is_subscription', 'bool'],
  ['isActive', 'is_active', 'bool'],
  ['autoPost', 'auto_post', 'bool'],
  ['autoPostSince', 'auto_post_since', 'text'],
  ['installmentMonths', 'installment_months', 'int'],
  ['installmentTotalMinor', 'installment_total_minor', 'money'],
]);
const RATES = spec<ExchangeRate>('exchange_rates', [
  ...(OWNED as unknown as readonly Field<ExchangeRate>[]),
  ['currency', 'currency', 'text'],
  ['rate', 'rate', 'text'],
  ['baseCurrency', 'base_currency', 'text'],
  ['effectiveOn', 'effective_on', 'text'],
  ['source', 'source', 'text'],
]);
const ASSETS = spec<Asset>('assets', [
  ...OWNED,
  ['symbol', 'symbol', 'text'],
  ['name', 'name', 'text'],
  ['assetType', 'asset_type', 'text'],
  ['currency', 'currency', 'text'],
  ['exchange', 'exchange', 'text'],
  ['isin', 'isin', 'text'],
  ['isFavorite', 'is_favorite', 'bool'],
  ['identity', 'identity', 'nullable-object'],
]);
const INVESTMENTS = spec<InvestmentTransaction>('investment_transactions', [
  ...OWNED,
  ['type', 'type', 'text'],
  ['accountId', 'account_id', 'text'],
  ['assetId', 'asset_id', 'text'],
  ['quantity', 'quantity', 'fixed8'],
  ['unitPrice', 'unit_price', 'fixed8'],
  ['grossAmountMinor', 'gross_amount_minor', 'money'],
  ['feesMinor', 'fees_minor', 'money'],
  ['splitNumerator', 'split_numerator', 'int'],
  ['splitDenominator', 'split_denominator', 'int'],
  ['currency', 'currency', 'text'],
  ['occurredAt', 'occurred_at', 'text'],
  ['occurredOn', 'occurred_on', 'text'],
  ['note', 'note', 'text'],
  ['source', 'source', 'text'],
  ['exchangeRate', 'exchange_rate', 'text'],
  ['baseAmountMinor', 'base_amount_minor', 'money'],
]);
const PRICES = spec<PriceSnapshot>('price_snapshots', [
  ...OWNED,
  ['assetId', 'asset_id', 'text'],
  ['unitPrice', 'unit_price', 'fixed8'],
  ['currency', 'currency', 'text'],
  ['asOf', 'as_of', 'text'],
  ['source', 'source', 'text'],
]);
const SETTINGS = spec<WorkspaceSettings>('workspace_settings', [
  ['workspaceId', 'workspace_id', 'text'],
  ['protectedReserveMinor', 'protected_reserve_minor', 'money'],
  ['defaultAccountId', 'default_account_id', 'text'],
  ['budgetPlan', 'budget_plan', 'object'],
  ['quickAccounts', 'quick_accounts', 'object'],
  ['contingencyPlans', 'contingency_plans', 'json'],
  ['watchlist', 'watchlist', 'json'],
]);
const AUDIT: TableSpec<AuditEvent> = {
  table: 'audit_events',
  fields: [
    ['id', 'id', 'text'],
    ['workspaceId', 'workspace_id', 'text'],
    ['actorUserId', 'actor_user_id', 'text'],
    ['action', 'action', 'text'],
    ['entityType', 'entity_type', 'text'],
    ['entityId', 'entity_id', 'text'],
    ['principalKind', 'principal_kind', 'text'],
    ['at', 'at', 'text'],
  ],
};

const INTEGRATIONS = spec<ShortcutIntegration>('shortcut_integrations', [
  ...OWNED,
  ['name', 'name', 'text'],
  ['accountId', 'account_id', 'text'],
  ['saveLocation', 'save_location', 'bool'],
  ['notify', 'notify', 'bool'],
  ['autoRegister', 'auto_register', 'bool'],
  ['relayUrl', 'relay_url', 'text'],
  ['remoteIntegrationId', 'remote_integration_id', 'text'],
  ['tokenPreview', 'token_preview', 'text'],
  ['connectedAt', 'connected_at', 'text'],
  ['disconnectedAt', 'disconnected_at', 'text'],
  ['lastEventAt', 'last_event_at', 'text'],
  ['lastTestAt', 'last_test_at', 'text'],
  ['cardAccounts', 'card_accounts', 'json'],
]);
const IMPORTS = spec<TransactionImport>('transaction_imports', [
  ...OWNED,
  ['transactionId', 'transaction_id', 'text'],
  ['integrationId', 'integration_id', 'text'],
  ['externalEventId', 'external_event_id', 'text'],
  ['importStatus', 'import_status', 'text'],
  ['reviewedAt', 'reviewed_at', 'text'],
  ['paymentMethod', 'payment_method', 'text'],
  ['rawMerchant', 'raw_merchant', 'text'],
  ['suggestedCategoryId', 'suggested_category_id', 'text'],
  ['categoryConfidence', 'category_confidence', 'real'],
  ['latitude', 'latitude', 'real'],
  ['longitude', 'longitude', 'real'],
  ['locationAccuracy', 'location_accuracy', 'real'],
  ['formattedAddress', 'formatted_address', 'text'],
  ['receivedAt', 'received_at', 'text'],
  ['cardName', 'card_name', 'text'],
]);
const MERCHANT_RULES = spec<MerchantRule>('merchant_rules', [
  ...OWNED,
  ['pattern', 'pattern', 'text'],
  ['normalizedMerchant', 'normalized_merchant', 'text'],
  ['categoryId', 'category_id', 'text'],
  ['source', 'source', 'text'],
  ['hits', 'hits', 'int'],
]);
const NOTIFICATIONS = spec<Notification>('notifications', [
  ...OWNED,
  ['recipientUserId', 'recipient_user_id', 'text'],
  ['type', 'type', 'text'],
  ['title', 'title', 'text'],
  ['message', 'message', 'text'],
  ['readAt', 'read_at', 'text'],
  ['relatedEntityType', 'related_entity_type', 'text'],
  ['relatedEntityId', 'related_entity_id', 'text'],
  ['metadata', 'metadata', 'object'],
  ['dedupeKey', 'dedupe_key', 'text'],
]);

function decode(kind: Kind, value: SqlValue | undefined): unknown {
  if (value === null || value === undefined) return kind === 'json' ? [] : kind === 'object' ? {} : null;
  switch (kind) {
    case 'int':
    case 'real':
      return Number(value);
    case 'money':
    case 'fixed8':
      return BigInt(value);
    case 'bool':
      return Number(value) === 1;
    case 'json':
    case 'object':
    case 'nullable-object':
      return JSON.parse(String(value));
    case 'day':
      return value === 'LAST' ? 'LAST' : Number(value);
    case 'tiers':
      return (JSON.parse(String(value)) as { upToMinor: string | null; rateBps: number }[]).map((t) => ({
        upToMinor: t.upToMinor === null ? null : BigInt(t.upToMinor),
        rateBps: Number(t.rateBps),
      }));
    case 'text':
      return String(value);
  }
}

function encode(kind: Kind, value: unknown): SqlValue {
  if (value === null || value === undefined) return kind === 'json' ? '[]' : kind === 'object' ? '{}' : null;
  switch (kind) {
    case 'bool':
      return value ? 1 : 0;
    case 'json':
    case 'object':
    case 'nullable-object':
      return JSON.stringify(value);
    case 'fixed8':
      return (value as bigint).toString();
    case 'day':
      return String(value);
    case 'tiers':
      return JSON.stringify((value as { upToMinor: bigint | null; rateBps: number }[]).map((t) => ({ upToMinor: t.upToMinor === null ? null : t.upToMinor.toString(), rateBps: t.rateBps })));
    default:
      return value as SqlValue;
  }
}

function fromRow<T>(s: TableSpec<T>, row: SqlRow): T {
  const entity: Record<string, unknown> = {};
  for (const [key, column, kind] of s.fields) entity[key] = decode(kind, row[column]);
  return entity as T;
}

function toParams<T>(s: TableSpec<T>, entity: T): SqlValue[] {
  return s.fields.map(([key, , kind]) => encode(kind, entity[key]));
}

function upsertSql<T>(s: TableSpec<T>, conflictKey = 'id', guard?: string): string {
  const columns = s.fields.map(([, c]) => c);
  const updates = columns.filter((c) => c !== conflictKey).map((c) => `${c} = excluded.${c}`);
  return `INSERT INTO ${s.table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
    ON CONFLICT (${conflictKey}) DO UPDATE SET ${updates.join(', ')}${guard ? ` WHERE ${guard}` : ''}`;
}

function select<T>(s: TableSpec<T>): string {
  return `SELECT ${s.fields.map(([, c]) => c).join(', ')} FROM ${s.table}`;
}

function translateConstraintError(error: unknown): never {
  if (error instanceof Error && /FOREIGN KEY constraint failed/i.test(error.message)) {
    throw new DomainError('FORBIDDEN', 'Referencia a un registro de otro espacio');
  }
  if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
    throw new DomainError('CONFLICT', 'El registro ya existe');
  }
  throw error;
}

type OwnedRow = { id: string; workspaceId: WorkspaceId };

/**
 * SQLite implementation of the identity and ledger ports. Every ledger query
 * carries `workspace_id = ?` bound from the AccessContext; the schema's
 * composite foreign keys enforce the same boundary at the database level.
 */
export class SqliteStore implements IdentityRepository, LedgerStore {
  constructor(private readonly db: SqlDriver) {}

  /**
   * «Delete all my data» on this device: every row of every table (schema and
   * migration history stay, so the app can start over), then VACUUM so the
   * freed pages no longer hold the old data in the file.
   */
  eraseAllData(): void {
    const tables = this.db
      .all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations'")
      .map((r) => String(r.name));
    this.db.exec('PRAGMA foreign_keys = OFF');
    try {
      this.db.transaction(() => {
        for (const t of tables) this.db.run(`DELETE FROM "${t.replace(/"/g, '""')}"`);
      });
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON');
    }
    try {
      this.db.exec('VACUUM');
    } catch {
      // Best effort (e.g. a slow browser worker): the rows are already gone.
    }
  }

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
    this.maybeTransaction(() => {
      this.db.run('DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND id <> ?', [
        membership.workspaceId,
        membership.userId,
        membership.id,
      ]);
      this.db.run(upsertSql(MEMBERS), toParams(MEMBERS, membership));
    });
  }

  private inAtomic = false;

  /**
   * All writes made by `work` commit together or roll back together. The
   * driver is synchronous and single-connection, so an explicit BEGIN/COMMIT
   * around the awaited work is safe; nested calls join the outer transaction.
   */
  async atomically<T>(work: () => Promise<T>): Promise<T> {
    if (this.inAtomic) return work();
    this.inAtomic = true;
    this.db.exec('BEGIN');
    try {
      const result = await work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    } finally {
      this.inAtomic = false;
    }
  }

  forWorkspace(ctx: AccessContext): WorkspaceRepositories {
    assertAccessContext(ctx);
    const ws = ctx.workspaceId;
    return {
      workspaceId: ws,
      accounts: this.scoped(ACCOUNTS, ws),
      categories: this.scoped(CATEGORIES, ws),
      tags: this.scoped(TAGS, ws),
      transactions: this.transactions(ws),
      budgets: this.scoped(BUDGETS, ws),
      recurringRules: this.scoped(RULES, ws),
      exchangeRates: this.scoped(RATES, ws),
      assets: {
        ...this.scoped(ASSETS, ws),
        save: async (r) => {
          assertOwnedBy(r, ws);
          validateAssetIdentity(r, await this.scoped(ACCOUNTS, ws).list(), this.db.get('SELECT kind FROM workspaces WHERE id = ?', [ws])?.kind === 'PERSONAL');
          this.write(ASSETS, ws, r);
        },
      },
      investmentTransactions: this.scoped(INVESTMENTS, ws),
      priceSnapshots: this.scoped(PRICES, ws),
      investmentStrategies: {
        ...this.scoped(STRATEGIES, ws),
        save: async (r) => {
          assertOwnedBy(r, ws);
          if (!investmentStrategyRowSchema.safeParse(r).success) throw new DomainError('VALIDATION_FAILED', 'Estrategia inválida');
          this.requireIntelligencePosition(ws, r.accountId, r.assetId);
          this.write(STRATEGIES, ws, r);
        },
      },
      monitoringRules: {
        get:async(id)=>{const row=this.db.get('SELECT body FROM monitoring_rules WHERE workspace_id=? AND id=?',[ws,id]);return row?monitoringRuleSchema.parse(JSON.parse(String(row.body))):null;},
        list:async()=>this.db.all('SELECT body FROM monitoring_rules WHERE workspace_id=?',[ws]).map(r=>monitoringRuleSchema.parse(JSON.parse(String(r.body)))),
        save:async(r:MonitoringRule)=>{if(r.workspaceId!==ws)throw new DomainError('FORBIDDEN','Workspace mismatch');monitoringRuleSchema.parse(r);if(this.db.get('SELECT kind FROM workspaces WHERE id=?',[ws])?.kind!=='PERSONAL')throw new DomainError('FORBIDDEN','Personal monitoring only');for(const a of r.selection.accountIds){const account=this.db.get('SELECT type FROM accounts WHERE workspace_id=? AND id=?',[ws,a]);if(account?.type!=='BROKERAGE')throw new DomainError('FORBIDDEN','BROKERAGE required');}if(r.assetId&&!this.db.get('SELECT id FROM assets WHERE workspace_id=? AND id=?',[ws,r.assetId]))throw new DomainError('NOT_FOUND','Asset missing');if(r.thesisId&&!this.db.get('SELECT id FROM investment_theses WHERE workspace_id=? AND id=?',[ws,r.thesisId]))throw new DomainError('NOT_FOUND','Thesis missing');const old=this.db.get('SELECT workspace_id,version,body FROM monitoring_rules WHERE id=?',[r.id]);if(old&&(old.workspace_id!==ws||Number(old.version)>r.version||Number(old.version)===r.version&&old.body!==JSON.stringify(r)))throw new DomainError('CONFLICT','Rule version conflict');this.db.run('INSERT INTO monitoring_rules(id,workspace_id,version,body,updated_at,deleted_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,body=excluded.body,updated_at=excluded.updated_at,deleted_at=excluded.deleted_at',[r.id,ws,r.version,JSON.stringify(r),r.updatedAt,r.deletedAt]);}
      },
      savedOpportunities: {
        get:async(id)=>{const r=this.db.get('SELECT body FROM saved_opportunities WHERE workspace_id=? AND id=?',[ws,id]);return r?savedOpportunitySchema.parse(JSON.parse(String(r.body))) as SavedOpportunity:null;},
        list:async()=>this.db.all('SELECT body FROM saved_opportunities WHERE workspace_id=?',[ws]).map(r=>savedOpportunitySchema.parse(JSON.parse(String(r.body))) as SavedOpportunity),
        save:async(r)=>{assertOwnedBy(r,ws);savedOpportunitySchema.parse(r);if(this.db.get('SELECT kind FROM workspaces WHERE id=?',[ws])?.kind!=='PERSONAL')throw new DomainError('FORBIDDEN','Solo espacios personales');const other=this.db.get('SELECT workspace_id,asset_id,category FROM saved_opportunities WHERE id=?',[r.id]);if(other&&other.workspace_id!==ws)throw new DomainError('FORBIDDEN','Oportunidad de otro espacio');if(other&&(other.asset_id!==r.assetId||other.category!==r.category))throw new DomainError('CONFLICT','Identidad de oportunidad inmutable');try{this.db.run('INSERT INTO saved_opportunities(id,workspace_id,asset_id,category,state,body,created_at,updated_at,deleted_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,body=excluded.body,updated_at=excluded.updated_at,deleted_at=excluded.deleted_at',[r.id,ws,r.assetId,r.category,r.state,JSON.stringify(r),r.createdAt,r.updatedAt,r.deletedAt]);}catch{throw new DomainError('CONFLICT','Oportunidad duplicada o referencia inválida');}}
      },
      investmentRiskPolicies: {
        ...this.scoped(RISK_POLICIES, ws),
        save: async (r) => {
          assertOwnedBy(r, ws);
          if (!investmentRiskPolicySchema.safeParse(r).success || this.db.get('SELECT kind FROM workspaces WHERE id = ?', [ws])?.kind !== 'PERSONAL') throw new DomainError('FORBIDDEN', 'Política personal inválida');
          for (const id of r.accountIds) { const a = this.one(ACCOUNTS, `${select(ACCOUNTS)} WHERE workspace_id = ? AND id = ?`, [ws, id]); if (!a || a.type !== 'BROKERAGE') throw new DomainError('FORBIDDEN', 'Cuenta no brokerage'); }
          this.write(RISK_POLICIES, ws, r);
        },
      },
      investmentThesisRevisions: {
        get: async (id) => { const r = this.db.get('SELECT body FROM investment_thesis_revisions WHERE workspace_id = ? AND id = ?', [ws, id]); return r ? thesisRevisionSchema.parse(JSON.parse(String(r.body))) as InvestmentThesisRevision : null; },
        list: async () => this.db.all('SELECT body FROM investment_thesis_revisions WHERE workspace_id = ? ORDER BY revision_number', [ws]).map((r) => thesisRevisionSchema.parse(JSON.parse(String(r.body))) as InvestmentThesisRevision),
        save: async (r) => {
          assertOwnedBy(r, ws); thesisRevisionSchema.parse(r);
          if (this.db.get('SELECT kind FROM workspaces WHERE id = ?', [ws])?.kind !== 'PERSONAL') throw new DomainError('FORBIDDEN', 'Solo espacios personales');
          const body = JSON.stringify(r), old = this.db.get('SELECT body FROM investment_thesis_revisions WHERE id = ?', [r.id]);
          if (old) { if (old.body !== body) throw new DomainError('CONFLICT', 'Revisión inmutable'); return; }
          try { this.db.run('INSERT INTO investment_thesis_revisions(id,workspace_id,thesis_id,revision_number,body,created_by,created_at,updated_at,version,deleted_at,origin_device_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [r.id,ws,r.thesisId,r.revisionNumber,body,r.createdBy,r.createdAt,r.updatedAt,1,null,r.originDeviceId]); } catch { throw new DomainError('CONFLICT', 'Revisión duplicada o referencia inválida'); }
        },
      },
      investmentTheses: {
        ...this.scoped(THESES, ws),
        save: async (r) => {
          assertOwnedBy(r, ws);
          if (!investmentThesisRowSchema.safeParse(r).success) throw new DomainError('VALIDATION_FAILED', 'Tesis inválida');
          this.requireIntelligencePosition(ws, r.accountId, r.assetId);
          const strategy = this.one(STRATEGIES, `${select(STRATEGIES)} WHERE workspace_id = ? AND id = ?`, [ws, r.strategyId]);
          if (!strategy) throw new DomainError('FORBIDDEN', 'Estrategia de otro espacio');
          if (strategy.accountId !== r.accountId || strategy.assetId !== r.assetId) throw new DomainError('VALIDATION_FAILED', 'Tesis de otra posición');
          const asset = this.one(ASSETS, `${select(ASSETS)} WHERE workspace_id = ? AND id = ?`, [ws, r.assetId]);
          if (asset?.currency !== r.currency) throw new DomainError('CURRENCY_MISMATCH', 'Moneda distinta');
          this.write(THESES, ws, r);
        },
      },
      settings: {
        get: async () => this.one(SETTINGS, `${select(SETTINGS)} WHERE workspace_id = ?`, [ws]),
        save: async (settings) => {
          assertOwnedBy(settings, ws);
          try {
            this.db.run(upsertSql(SETTINGS, 'workspace_id'), toParams(SETTINGS, settings));
          } catch (error) {
            translateConstraintError(error);
          }
        },
      },
      audit: {
        append: async (event) => {
          assertOwnedBy(event, ws);
          this.db.run(
            `INSERT INTO audit_events (${AUDIT.fields.map(([, c]) => c).join(', ')}) VALUES (${AUDIT.fields.map(() => '?').join(', ')})`,
            toParams(AUDIT, event),
          );
        },
        list: async (limit) =>
          this.db
            .all(`${select(AUDIT)} WHERE workspace_id = ? ORDER BY at DESC, id DESC LIMIT ?`, [ws, limit])
            .map((r) => fromRow(AUDIT, r)),
      },
      notifications: this.notifications(ws),
      transactionImports: this.scoped(IMPORTS, ws),
      merchantRules: this.scoped(MERCHANT_RULES, ws),
      shortcutIntegrations: this.scoped(INTEGRATIONS, ws),
    };
  }

  private requireIntelligencePosition(ws: WorkspaceId, accountId: string | null, assetId: string): void {
    if (this.db.get('SELECT kind FROM workspaces WHERE id = ?', [ws])?.kind !== 'PERSONAL') throw new DomainError('FORBIDDEN', 'Solo espacios personales');
    if (!this.db.get('SELECT id FROM assets WHERE workspace_id = ? AND id = ?', [ws, assetId])) throw new DomainError('FORBIDDEN', 'Activo de otro espacio');
    if (accountId !== null && this.db.get('SELECT type FROM accounts WHERE workspace_id = ? AND id = ?', [ws, accountId])?.type !== 'BROKERAGE') throw new DomainError('FORBIDDEN', 'Cuenta de inversión no encontrada');
  }

  private notifications(ws: WorkspaceId): NotificationRepository {
    const base = this.scoped(NOTIFICATIONS, ws);
    const inbox = 'workspace_id = ? AND recipient_user_id = ? AND deleted_at IS NULL';
    return {
      ...base,
      listFor: async (recipient, options = {}) =>
        this.db
          .all(
            `${select(NOTIFICATIONS)} WHERE ${inbox}${options.unreadOnly ? ' AND read_at IS NULL' : ''} ORDER BY created_at DESC, id DESC${
              options.limit !== undefined ? ' LIMIT ?' : ''
            }`,
            options.limit !== undefined ? [ws, recipient, options.limit] : [ws, recipient],
          )
          .map((r) => fromRow(NOTIFICATIONS, r)),
      countUnread: async (recipient) => Number(this.db.get(`SELECT COUNT(*) AS n FROM notifications WHERE ${inbox} AND read_at IS NULL`, [ws, recipient])?.n ?? 0),
      insertOnce: async (n) => {
        assertOwnedBy(n, ws);
        const columns = NOTIFICATIONS.fields.map(([, c]) => c);
        try {
          const { changes } = this.db.run(
            `INSERT INTO notifications (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
             ON CONFLICT (workspace_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
            toParams(NOTIFICATIONS, n),
          );
          return changes > 0;
        } catch (error) {
          translateConstraintError(error);
        }
      },
    };
  }

  private maybeTransaction(fn: () => void): void {
    if (this.inAtomic) fn();
    else this.db.transaction(fn);
  }

  private one<T>(s: TableSpec<T>, sql: string, params: SqlValue[]): T | null {
    const row = this.db.get(sql, params);
    return row ? fromRow(s, row) : null;
  }

  private write<T extends OwnedRow>(s: TableSpec<T>, ws: WorkspaceId, entity: T): void {
    assertOwnedBy(entity, ws);
    let changes: number;
    try {
      ({ changes } = this.db.run(upsertSql(s, 'id', `${s.table}.workspace_id = excluded.workspace_id`), toParams(s, entity)));
    } catch (error) {
      translateConstraintError(error);
    }
    if (changes === 0) {
      // The id exists in another workspace; the guarded upsert refused it.
      throw new DomainError('FORBIDDEN', 'El registro pertenece a otro espacio');
    }
  }

  private scoped<T extends OwnedRow>(s: TableSpec<T>, ws: WorkspaceId): ScopedRepository<T, T['id']> {
    return {
      get: async (id) => this.one(s, `${select(s)} WHERE workspace_id = ? AND id = ?`, [ws, id]),
      list: async () => this.db.all(`${select(s)} WHERE workspace_id = ? ORDER BY created_at, id`, [ws]).map((r) => fromRow(s, r)),
      save: async (entity) => this.write(s, ws, entity),
    };
  }

  private transactions(ws: WorkspaceId): TransactionRepository {
    const withTags = (rows: SqlRow[]): Transaction[] => {
      if (rows.length === 0) return [];
      const tagRows = this.db.all('SELECT transaction_id, tag_id FROM transaction_tags WHERE workspace_id = ? ORDER BY rowid', [ws]);
      const tags = new Map<string, string[]>();
      for (const r of tagRows) {
        const id = String(r.transaction_id);
        tags.set(id, [...(tags.get(id) ?? []), String(r.tag_id)]);
      }
      return rows.map((r) => ({ ...fromRow(TRANSACTIONS, r), tagIds: (tags.get(String(r.id)) ?? []) as unknown as Transaction['tagIds'] }));
    };
    const query = (where: string[], params: SqlValue[]) =>
      withTags(this.db.all(`${select(TRANSACTIONS)} WHERE ${where.join(' AND ')} ORDER BY occurred_on, occurred_at, id`, params));

    return {
      get: async (id) => query(['workspace_id = ?', 'id = ?'], [ws, id])[0] ?? null,
      list: async () => query(['workspace_id = ?'], [ws]),
      query: async (q: TransactionQuery) => {
        const where = ['workspace_id = ?'];
        const params: SqlValue[] = [ws];
        if (q.includeDeleted !== true) where.push('deleted_at IS NULL');
        if (q.accountId !== undefined) {
          where.push('(account_id = ? OR destination_account_id = ?)');
          params.push(q.accountId, q.accountId);
        }
        if (q.from !== undefined) {
          where.push('occurred_on >= ?');
          params.push(q.from);
        }
        if (q.to !== undefined) {
          where.push('occurred_on <= ?');
          params.push(q.to);
        }
        return query(where, params);
      },
      save: async (tx) => {
        this.maybeTransaction(() => {
          this.write(TRANSACTIONS, ws, tx);
          try {
            this.db.run('DELETE FROM transaction_tags WHERE workspace_id = ? AND transaction_id = ?', [ws, tx.id]);
            for (const tagId of tx.tagIds) {
              this.db.run('INSERT INTO transaction_tags (workspace_id, transaction_id, tag_id) VALUES (?, ?, ?)', [ws, tx.id, tagId]);
            }
          } catch (error) {
            translateConstraintError(error);
          }
        });
      },
    };
  }
}
