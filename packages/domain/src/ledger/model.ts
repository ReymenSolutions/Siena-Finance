import type { LocalDate } from '../shared/dates';
import type { AccountId, CategoryId, RecurringRuleId, TagId, TransactionId } from '../shared/ids';
import type { CurrencyCode } from '../shared/money';
import type { SyncMetadata, WorkspaceOwned } from '../shared/sync';

export const ACCOUNT_TYPES = [
  'CASH',
  'DEBIT',
  'BANK',
  'SAVINGS',
  'HIGH_YIELD',
  'CREDIT_CARD',
  'BROKERAGE',
  'INVESTMENT',
  'DIGITAL_WALLET',
  'OTHER',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_TYPE_LABELS: Readonly<Record<AccountType, string>> = {
  CASH: 'Efectivo',
  DEBIT: 'Débito',
  BANK: 'Banco',
  SAVINGS: 'Ahorro',
  HIGH_YIELD: 'SOFIPO / rendimiento',
  CREDIT_CARD: 'Tarjeta de crédito',
  BROKERAGE: 'Brokerage',
  INVESTMENT: 'Inversión',
  DIGITAL_WALLET: 'Wallet digital',
  OTHER: 'Otro',
};

/**
 * What an account is for, beyond holding money (Alpha 0.3). Modelling these
 * as accounts keeps the ledger whole: lending is a transfer to the person,
 * a repayment a transfer back, a loan payment a transfer to the loan, and a
 * goal contribution a transfer into the goal. Balances, net worth, history
 * and backups need nothing special.
 *
 *   RECEIVABLE — «Me deben»: one person who owes you (positive balance).
 *   LOAN       — «Debo»: a loan, credit or MSI purchase you owe (negative).
 *   GOAL       — «Meta»: money set aside toward a target.
 */
export const ACCOUNT_PURPOSES = ['RECEIVABLE', 'LOAN', 'GOAL'] as const;
export type AccountPurpose = (typeof ACCOUNT_PURPOSES)[number];

/** Whether money in an account of this type counts as everyday liquidity by default. */
export function isLiquidByDefault(type: AccountType): boolean {
  return type === 'CASH' || type === 'DEBIT' || type === 'BANK' || type === 'DIGITAL_WALLET';
}

/**
 * One tier of what an account pays: the balance up to `upToMinor` earns
 * `rateBps` a year (13% → 1300); the next tier starts where this one ends.
 * `upToMinor` null: no upper limit (the last tier). Example (Nu): up to
 * $25,000 at 13%, the rest at 6.8% → [{ 2500000n, 1300 }, { null, 680 }].
 */
export interface YieldTier {
  readonly upToMinor: bigint | null;
  readonly rateBps: number;
}

/** Account types that can pay interest on their balance. */
export function canEarnYield(type: AccountType, purpose: AccountPurpose | null): boolean {
  return type !== 'CREDIT_CARD' && purpose !== 'LOAN' && purpose !== 'RECEIVABLE';
}

export interface Account extends SyncMetadata, WorkspaceOwned {
  readonly id: AccountId;
  readonly name: string;
  readonly type: AccountType;
  readonly currency: CurrencyCode;
  /** Signed: negative for liabilities (e.g. an existing credit card balance). */
  readonly openingBalanceMinor: bigint;
  /** Counts toward "Liquidez" and "Disponible para gastar". */
  readonly includeInLiquidity: boolean;
  readonly institution: string | null;
  /** Optional last four digits; never the full card number (spec §26). */
  readonly last4: string | null;
  readonly creditLimitMinor: bigint | null;
  /** Credit cards: statement ("corte") day and payment due day, 1–31. */
  readonly statementDay: number | null;
  readonly paymentDueDay: number | null;
  readonly notes: string | null;
  readonly archivedAt: string | null;
  /** Null for everyday accounts. */
  readonly purpose: AccountPurpose | null;
  /** GOAL: amount to reach. LOAN: original amount borrowed (informative). Positive. */
  readonly targetMinor: bigint | null;
  /** GOAL: target date. RECEIVABLE: date they promised to pay. LOAN: last payment date. */
  readonly dueOn: LocalDate | null;
  /** LOAN: regular payment amount (monthly), positive. */
  readonly installmentMinor: bigint | null;
  /** LOAN: annual interest rate in basis points (15.49% → 1549). Null: interest not tracked. */
  readonly interestRateBps: number | null;
  /** LOAN: IVA (16%) is charged on the interest, as in Mexican car and personal loans. */
  readonly interestVat: boolean;
  /**
   * LOAN: IVA actually charged, as a share of the interest, in basis points.
   * Banks charge 16% on the *real* interest (interest minus inflation), so it
   * is often less: IVA $116.47 on interest $1,116 → 1044 (10.44%). Null: 16%.
   */
  readonly interestVatBps: number | null;
  /** Annual yield by balance tiers (SOFIPOs, Nu, savings). Null: not tracked. */
  readonly yieldTiers: readonly YieldTier[] | null;
  /** When those rates were last set: they change often, so the app shows how current they are. */
  readonly yieldRatesOn: LocalDate | null;
  /**
   * GOAL: other accounts whose balance counts toward it (e.g. the Nu account where the
   * emergency fund actually sits). Empty for every other account.
   */
  readonly goalAccountIds: readonly AccountId[];
  /** RECEIVABLE: interest charged on what you lent, per period, in basis points (3% → 300). Null: no interest. */
  readonly lendRateBps: number | null;
  /** RECEIVABLE: how often that interest is charged: every 15 days or every month. */
  readonly lendPeriod: LendPeriod | null;
  /** RECEIVABLE: the day the interest starts counting (the loan date). */
  readonly lendStartOn: LocalDate | null;
  /** RECEIVABLE: how many periods have already been charged. */
  readonly lendPeriodsCharged: number;
  /** RECEIVABLE: interest charged so far; it is part of what they owe. */
  readonly lendInterestMinor: bigint;
}

export const LEND_PERIODS = ['BIWEEKLY', 'MONTHLY'] as const;
export type LendPeriod = (typeof LEND_PERIODS)[number];
export const LEND_PERIOD_LABELS: Readonly<Record<LendPeriod, string>> = { BIWEEKLY: 'quincenal', MONTHLY: 'mensual' };

export interface Category extends SyncMetadata, WorkspaceOwned {
  readonly id: CategoryId;
  readonly name: string;
  readonly kind: 'EXPENSE' | 'INCOME';
  readonly parentId: CategoryId | null;
  readonly icon: string;
  readonly color: string;
  readonly sortOrder: number;
}

export interface Tag extends SyncMetadata, WorkspaceOwned {
  readonly id: TagId;
  /** Without the leading "#". Unique per workspace, case-insensitive. */
  readonly name: string;
  readonly color: string | null;
}

export const TRANSACTION_TYPES = ['EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'ADJUSTMENT'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const TRANSACTION_SOURCES = [
  'MANUAL',
  'QUICK_ENTRY',
  'AI_TEXT',
  'AI_VOICE',
  'RECEIPT',
  'RECURRING',
  'SHORTCUT',
  'IMPORT',
] as const;
export type TransactionSource = (typeof TRANSACTION_SOURCES)[number];

export const TRANSACTION_SOURCE_LABELS: Readonly<Record<TransactionSource, string>> = {
  MANUAL: 'Manual',
  QUICK_ENTRY: 'Registro rápido',
  AI_TEXT: 'IA (texto)',
  AI_VOICE: 'Voz',
  RECEIPT: 'Recibo',
  RECURRING: 'Recurrente',
  SHORTCUT: 'Compra auto-detectada',
  IMPORT: 'Importación',
};

/**
 * Source-of-truth ledger row (spec §14, §118, §151). Balances are derived from these.
 * `amountMinor` is always positive and in the account's currency; `type` (and
 * `adjustmentDirection` for adjustments) determines the sign of its effect.
 */
export interface Transaction extends SyncMetadata, WorkspaceOwned {
  readonly id: TransactionId;
  readonly type: TransactionType;
  readonly amountMinor: bigint;
  readonly currency: CurrencyCode;
  readonly accountId: AccountId;
  readonly destinationAccountId: AccountId | null;
  /**
   * Amount credited to the destination account, in its currency. Equals
   * `amountMinor` for same-currency transfers.
   */
  readonly destinationAmountMinor: bigint | null;
  readonly categoryId: CategoryId | null;
  readonly tagIds: readonly TagId[];
  readonly adjustmentDirection: 'INCREASE' | 'DECREASE' | null;
  readonly merchantName: string | null;
  readonly note: string | null;
  /** Instant the movement happened (ISO-8601 UTC). */
  readonly occurredAt: string;
  /** Calendar date of the movement in the user's time zone. */
  readonly occurredOn: LocalDate;
  readonly source: TransactionSource;
  /**
   * Conversion to the workspace base currency, frozen at registration
   * (spec §58). Null when no rate was known; never recomputed later.
   */
  readonly exchangeRate: string | null;
  readonly baseAmountMinor: bigint | null;
  readonly recurringRuleId: RecurringRuleId | null;
  /** The scheduled occurrence date this movement fulfils, for recurring rules. */
  readonly recurrenceOn: LocalDate | null;
}
