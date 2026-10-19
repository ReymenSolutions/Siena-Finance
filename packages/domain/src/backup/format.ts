import { monitoringRuleSchema, type MonitoringRule } from '../investments/intelligence/monitoring-schemas';
import { savedOpportunitySchema,type SavedOpportunity } from '../investments/intelligence/scout-schemas';
import { thesisRevisionSchema } from '../investments/intelligence/thesis-schemas';
import type { InvestmentThesisRevision } from '../investments/intelligence/thesis-schemas';
import { investmentRiskPolicySchema } from '../investments/intelligence/portfolio-schemas';
import type { InvestmentRiskPolicy } from '../investments/intelligence/portfolio-schemas';
import { z } from 'zod';
import { assetIdentitySchema } from '../investments/identity';
import { ACCOUNT_PURPOSES, ACCOUNT_TYPES, TRANSACTION_SOURCES, TRANSACTION_TYPES } from '../ledger/model';
import type { Account, Category, Tag, Transaction } from '../ledger/model';
import type { Budget } from '../budgets/model';
import { BUDGET_PERIODS } from '../budgets/model';
import type { RecurringRule } from '../recurring/model';
import type { ExchangeRate, WorkspaceSettings } from '../settings/model';
import type { Asset, InvestmentTransaction, PriceSnapshot } from '../investments/model';
import { ASSET_TYPES, INVESTMENT_TRANSACTION_TYPES } from '../investments/model';
import type { InvestmentPositionStrategy, InvestmentThesis } from '../investments/intelligence/model';
import { investmentStrategyRowSchema, investmentThesisRowSchema } from '../investments/intelligence/schemas';
import type { MerchantRule, ShortcutIntegration, TransactionImport } from '../imports/model';
import { IMPORT_STATUSES, PAYMENT_METHODS } from '../imports/model';
import type { Notification } from '../notifications/model';
import { NOTIFICATION_TYPES } from '../notifications/model';
import { isLocalDate } from '../shared/dates';
import { DomainError } from '../shared/errors';
import { isSupportedCurrency } from '../shared/money';

/**
 * Siena backup file (spec §56). Plain JSON, versioned, human-inspectable.
 * bigint values (money, quantities) are written as {"$bigint": "123"} so they
 * survive JSON exactly.
 */
export const BACKUP_FORMAT = 'siena-backup';
export const BACKUP_FORMAT_VERSION = 1;

export interface BackupData {
  readonly accounts: Account[];
  readonly categories: Category[];
  readonly tags: Tag[];
  readonly transactions: Transaction[];
  readonly budgets: Budget[];
  readonly recurringRules: RecurringRule[];
  readonly exchangeRates: ExchangeRate[];
  readonly assets: Asset[];
  readonly investmentTransactions: InvestmentTransaction[];
  readonly priceSnapshots: PriceSnapshot[];
  readonly investmentStrategies: InvestmentPositionStrategy[];
  readonly monitoringRules: MonitoringRule[];
  readonly savedOpportunities: SavedOpportunity[];
  readonly investmentRiskPolicies: InvestmentRiskPolicy[];
  readonly investmentThesisRevisions: InvestmentThesisRevision[];
  readonly investmentTheses: InvestmentThesis[];
  /** Notification history (added after v1 shipped; optional in older files). */
  readonly notifications: Notification[];
  /** Merchant learning and Shortcut import provenance (optional in older files). */
  readonly merchantRules: MerchantRule[];
  readonly transactionImports: TransactionImport[];
  /** Apple Pay / Shortcuts connections: which account each one records to (optional in older files). */
  readonly shortcutIntegrations: ShortcutIntegration[];
  readonly settings: WorkspaceSettings | null;
}

export interface Backup {
  readonly format: typeof BACKUP_FORMAT;
  readonly formatVersion: number;
  /** Local SQLite schema version when the backup was taken (informative). */
  readonly schemaVersion: number;
  readonly exportedAt: string;
  readonly app: string;
  readonly source: { readonly workspaceId: string; readonly workspaceName: string; readonly displayName: string };
  readonly baseCurrency: string;
  /** Who created the rows (shared spaces show «Registrado por …»). Optional in older files. */
  readonly authors?: readonly { readonly id: string; readonly displayName: string }[];
  readonly data: BackupData;
}

export function serializeBackup(backup: Backup): string {
  return JSON.stringify(backup, (_key, value) => (typeof value === 'bigint' ? { $bigint: value.toString() } : value), 2);
}

// ---------------------------------------------------------------- validation

const id = z.string().min(1).max(64);
const nullableId = id.nullable();
const iso = z.string().min(10).max(40);
const localDate = z.string().refine(isLocalDate, 'Fecha inválida');
const currency = z.string().refine(isSupportedCurrency, 'Moneda no soportada');
const big = z.bigint();
const text = (max: number) => z.string().max(max).nullable();

const sync = {
  createdAt: iso,
  updatedAt: iso,
  version: z.number().int().min(1),
  deletedAt: iso.nullable(),
  originDeviceId: nullableId,
};
const owned = { id, workspaceId: id, createdBy: id, ...sync };

const accountSchema = z.object({
  ...owned,
  name: z.string().min(1).max(80),
  type: z.enum(ACCOUNT_TYPES),
  currency,
  openingBalanceMinor: big,
  includeInLiquidity: z.boolean(),
  institution: text(80),
  last4: z.string().regex(/^\d{4}$/).nullable(),
  creditLimitMinor: big.nullable(),
  statementDay: z.number().int().min(1).max(31).nullable(),
  paymentDueDay: z.number().int().min(1).max(31).nullable(),
  notes: text(500),
  archivedAt: iso.nullable(),
  // Alpha 0.3; absent in older backups.
  purpose: z.enum(ACCOUNT_PURPOSES).nullable().default(null),
  targetMinor: big.nullable().default(null),
  dueOn: localDate.nullable().default(null),
  installmentMinor: big.nullable().default(null),
  // Loan interest; absent in older backups.
  interestRateBps: z.number().int().min(0).max(20000).nullable().default(null),
  interestVat: z.boolean().default(false),
  interestVatBps: z.number().int().min(0).max(1600).nullable().default(null),
  // Yield by tiers; absent in older backups.
  yieldTiers: z
    .array(z.object({ upToMinor: big.nullable(), rateBps: z.number().int().min(0).max(10000) }))
    .min(1)
    .max(5)
    .nullable()
    .default(null),
  yieldRatesOn: localDate.nullable().default(null),
  // Goals: accounts that count toward them; absent in older backups.
  goalAccountIds: z.array(id).max(20).default([]),
  // Interest on loans to people (RECEIVABLE); absent in older backups.
  lendRateBps: z.number().int().min(0).max(5000).nullable().default(null),
  lendPeriod: z.enum(['BIWEEKLY', 'MONTHLY']).nullable().default(null),
  lendStartOn: localDate.nullable().default(null),
  lendPeriodsCharged: z.number().int().min(0).default(0),
  lendInterestMinor: big.default(0n),
});
const categorySchema = z.object({
  ...owned,
  name: z.string().min(1).max(60),
  kind: z.enum(['EXPENSE', 'INCOME']),
  parentId: nullableId,
  icon: z.string().min(1).max(16),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  sortOrder: z.number().int(),
});
const tagSchema = z.object({ ...owned, name: z.string().min(1).max(40), color: z.string().nullable() });
const transactionSchema = z.object({
  ...owned,
  type: z.enum(TRANSACTION_TYPES),
  amountMinor: big.refine((v) => v > 0n, 'Monto inválido'),
  currency,
  accountId: id,
  destinationAccountId: nullableId,
  destinationAmountMinor: big.nullable(),
  categoryId: nullableId,
  tagIds: z.array(id).max(20),
  adjustmentDirection: z.enum(['INCREASE', 'DECREASE']).nullable(),
  merchantName: text(120),
  note: text(500),
  occurredAt: iso,
  occurredOn: localDate,
  source: z.enum(TRANSACTION_SOURCES),
  exchangeRate: z.string().nullable(),
  baseAmountMinor: big.nullable(),
  recurringRuleId: nullableId,
  recurrenceOn: localDate.nullable(),
});
const budgetSchema = z.object({
  ...owned,
  name: z.string().min(1).max(60),
  scope: z.enum(['GLOBAL', 'CATEGORIES']),
  categoryIds: z.array(id),
  amountMinor: big,
  period: z.enum(BUDGET_PERIODS),
  customStart: localDate.nullable(),
  customEnd: localDate.nullable(),
  startsOn: localDate.nullable().default(null),
  closedOn: localDate.nullable().default(null),
  recurring: z.boolean().nullable().default(null),
  alertThresholds: z.array(z.number().int().min(1).max(200)),
});
const ruleSchema = z.object({
  ...owned,
  name: z.string().min(1).max(80),
  type: z.enum(['EXPENSE', 'INCOME', 'TRANSFER']),
  amountMinor: big,
  currency,
  accountId: id,
  destinationAccountId: nullableId,
  categoryId: nullableId,
  merchantName: text(120),
  frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY', 'SEMI_MONTHLY']),
  interval: z.number().int().min(1),
  startOn: localDate,
  endOn: localDate.nullable(),
  dayOfMonth: z.union([z.number().int().min(1).max(31), z.literal('LAST')]).nullable(),
  isSubscription: z.boolean(),
  isActive: z.boolean(),
  autoPost: z.boolean().default(false),
  autoPostSince: localDate.nullable().default(null),
  installmentMonths: z.number().int().nullable().default(null),
  installmentTotalMinor: big.nullable().default(null),
});
const rateSchema = z.object({
  ...owned,
  currency,
  rate: z.string().regex(/^\d+(\.\d{1,8})?$/),
  effectiveOn: localDate,
  baseCurrency: currency.nullable().optional(),
  source: z.enum(['MANUAL', 'PROVIDER']),
});
const assetSchema = z.object({
  ...owned,
  symbol: z.string().min(1).max(12),
  name: z.string().min(1).max(120),
  assetType: z.enum(ASSET_TYPES),
  currency,
  exchange: text(20),
  isin: text(20),
  isFavorite: z.boolean(),
  identity: assetIdentitySchema.nullable().default(null),
});
const investmentSchema = z.object({
  ...owned,
  type: z.enum(INVESTMENT_TRANSACTION_TYPES),
  accountId: id,
  assetId: nullableId,
  quantity: big.nullable(),
  unitPrice: big.nullable(),
  grossAmountMinor: big,
  feesMinor: big,
  splitNumerator: z.number().int().positive().nullable(),
  splitDenominator: z.number().int().positive().nullable(),
  currency,
  occurredAt: iso,
  occurredOn: localDate,
  note: text(500),
  source: z.enum(['MANUAL', 'QUICK_ENTRY', 'AI_TEXT', 'AI_VOICE', 'SHORTCUT', 'IMPORT']),
  exchangeRate: z.string().nullable(),
  baseAmountMinor: big.nullable(),
});
const snapshotSchema = z.object({
  ...owned,
  assetId: id,
  unitPrice: big,
  currency,
  asOf: iso,
  source: z.enum(['MANUAL', 'PROVIDER']),
});
const notificationSchema = z.object({
  ...owned,
  recipientUserId: id,
  type: z.enum(NOTIFICATION_TYPES),
  title: z.string().min(1).max(200),
  message: z.string().max(1000),
  readAt: iso.nullable(),
  relatedEntityType: text(40),
  relatedEntityId: nullableId,
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  dedupeKey: text(200),
});
const merchantRuleSchema = z.object({
  ...owned,
  pattern: z.string().min(1).max(120),
  normalizedMerchant: z.string().min(1).max(120),
  categoryId: nullableId,
  source: z.enum(['USER', 'SYSTEM']),
  hits: z.number().int().min(0),
});
const importSchema = z.object({
  ...owned,
  transactionId: id,
  integrationId: id,
  externalEventId: z.string().regex(/^[A-Za-z0-9._:-]{8,100}$/),
  importStatus: z.enum(IMPORT_STATUSES),
  reviewedAt: iso.nullable(),
  paymentMethod: z.enum(PAYMENT_METHODS),
  rawMerchant: text(120),
  suggestedCategoryId: nullableId,
  categoryConfidence: z.number().min(0).max(1).nullable(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  locationAccuracy: z.number().min(0).nullable(),
  formattedAddress: text(200),
  receivedAt: iso,
  cardName: z.string().max(80).nullable().default(null),
});
const integrationSchema = z.object({
  ...owned,
  name: z.string().min(1).max(80),
  accountId: id,
  saveLocation: z.boolean(),
  notify: z.boolean(),
  autoRegister: z.boolean().default(false),
  relayUrl: z.string().max(300).nullable(),
  remoteIntegrationId: z.string().max(100).nullable(),
  tokenPreview: z.string().max(8).nullable(),
  connectedAt: iso,
  disconnectedAt: iso.nullable(),
  lastEventAt: iso.nullable(),
  lastTestAt: iso.nullable(),
  cardAccounts: z.array(z.object({ card: z.string().min(1).max(80), accountId: id })).max(20).default([]),
});
const settingsSchema = z.object({
  workspaceId: id,
  protectedReserveMinor: big,
  defaultAccountId: nullableId,
  budgetPlan: z
    .object({
      mode: z.enum(['FULL', 'INCOME_ONLY']),
      savingsBps: z.number().int().min(0).max(9000),
      excluded: z.array(z.string().max(80)).max(200),
      incomeBasis: z.enum(['AUTO', 'LOWEST', 'MEDIAN', 'AVERAGE']).default('AUTO'),
      businessCategoryIds: z.array(z.string().max(64)).max(50).default([]),
    })
    .default({ mode: 'FULL', savingsBps: 1000, excluded: [], incomeBasis: 'AUTO', businessCategoryIds: [] }),
  // Where the quick expense / income go; absent in older backups.
  quickAccounts: z.object({ expenseAccountId: nullableId, incomeAccountId: nullableId }).default({ expenseAccountId: null, incomeAccountId: null }),
  // «Plan de imprevistos»: budgets trimmed over the next periods; absent in older backups.
  contingencyPlans: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        label: z.string().max(80),
        amountMinor: z.string().regex(/^\d+$/),
        createdOn: localDate,
        periodKind: z.enum(['BIWEEKLY', 'MONTHLY']),
        adjustments: z.array(z.object({ budgetId: z.string().max(64), start: localDate, end: localDate, cutMinor: z.string().regex(/^\d+$/) })).max(400),
      }),
    )
    .max(20)
    .default([]),
  // «Acciones a monitorear»; absent in older backups.
  watchlist: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        symbol: z.string().min(1).max(20),
        name: z.string().max(120),
        currency: z.string().length(3),
        buyBelow: z.number().positive().nullable(),
        sellAbove: z.number().positive().nullable(),
        note: z.string().max(300),
        addedOn: localDate,
        notified: z.enum(['BUY', 'SELL']).nullable().default(null),
        study: z.object({ country: z.string().max(60), sector: z.string().max(60), capTier: z.enum(['LARGE', 'MID', 'SMALL', '']), business: z.string().max(300), growth: z.string().max(300), netWorth: z.string().max(300) }).optional(),
      }),
    )
    .max(60)
    .default([]),
  ...sync,
});

const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  formatVersion: z.number().int().min(1),
  schemaVersion: z.number().int().min(1),
  exportedAt: iso,
  app: z.string(),
  source: z.object({ workspaceId: id, workspaceName: z.string(), displayName: z.string() }),
  baseCurrency: currency,
  authors: z.array(z.object({ id, displayName: z.string().max(80) })).max(200).optional(),
  data: z.object({
    accounts: z.array(accountSchema),
    categories: z.array(categorySchema),
    tags: z.array(tagSchema),
    transactions: z.array(transactionSchema),
    budgets: z.array(budgetSchema),
    recurringRules: z.array(ruleSchema),
    exchangeRates: z.array(rateSchema),
    assets: z.array(assetSchema),
    investmentTransactions: z.array(investmentSchema),
    priceSnapshots: z.array(snapshotSchema),
    investmentStrategies: z.array(investmentStrategyRowSchema).default([]),
    monitoringRules: z.array(monitoringRuleSchema).default([]),
    savedOpportunities: z.array(savedOpportunitySchema).default([]),
    investmentRiskPolicies: z.array(investmentRiskPolicySchema).default([]),
    investmentThesisRevisions: z.array(thesisRevisionSchema).default([]),
    investmentTheses: z.array(investmentThesisRowSchema).default([]),
    notifications: z.array(notificationSchema).default([]),
    merchantRules: z.array(merchantRuleSchema).default([]),
    transactionImports: z.array(importSchema).default([]),
    shortcutIntegrations: z.array(integrationSchema).default([]),
    settings: settingsSchema.nullable(),
  }),
});

/**
 * Parses and validates a backup file. Throws VALIDATION_FAILED with a
 * user-facing message; never returns partially valid data.
 */
export function parseBackup(json: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(json, (_key, value: unknown) => {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const keys = Object.keys(value);
        if (keys.length === 1 && keys[0] === '$bigint') {
          const v = (value as { $bigint: unknown }).$bigint;
          if (typeof v !== 'string' || !/^-?\d+$/.test(v)) throw new Error('bigint');
          return BigInt(v);
        }
      }
      return value;
    });
  } catch {
    throw new DomainError('VALIDATION_FAILED', 'El archivo no es un backup de Siena válido.');
  }
  if (!raw || typeof raw !== 'object' || (raw as { format?: unknown }).format !== BACKUP_FORMAT) {
    throw new DomainError('VALIDATION_FAILED', 'El archivo no es un backup de Siena.');
  }
  const version = (raw as { formatVersion?: unknown }).formatVersion;
  if (typeof version === 'number' && version > BACKUP_FORMAT_VERSION) {
    throw new DomainError('VALIDATION_FAILED', 'Este backup se creó con una versión más nueva de Siena. Actualiza la app para restaurarlo.');
  }
  const result = backupSchema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new DomainError('VALIDATION_FAILED', 'El backup está dañado o incompleto.', {
      issues: result.error.issues.slice(0, 5).map((i) => ({ path: i.path.join('.'), message: i.message })),
      firstPath: issue?.path.join('.') ?? '',
    });
  }
  return result.data as unknown as Backup;
}

/** The schema of one row of each table (account sync validates rows one by one with them). */
export const BACKUP_ROW_SCHEMAS = {
  accounts: accountSchema,
  categories: categorySchema,
  tags: tagSchema,
  transactions: transactionSchema,
  budgets: budgetSchema,
  recurringRules: ruleSchema,
  exchangeRates: rateSchema,
  assets: assetSchema,
  investmentTransactions: investmentSchema,
  priceSnapshots: snapshotSchema,
  investmentStrategies: investmentStrategyRowSchema,
  monitoringRules: monitoringRuleSchema,
  savedOpportunities: savedOpportunitySchema,
  investmentRiskPolicies: investmentRiskPolicySchema,
  investmentThesisRevisions: thesisRevisionSchema,
  investmentTheses: investmentThesisRowSchema,
  notifications: notificationSchema,
  merchantRules: merchantRuleSchema,
  transactionImports: importSchema,
  shortcutIntegrations: integrationSchema,
  settings: settingsSchema,
} as const;
