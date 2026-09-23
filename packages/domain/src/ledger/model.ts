import type { AccountId, CategoryId, TransactionId } from '../shared/ids';
import type { CurrencyCode } from '../shared/money';
import type { SyncMetadata, WorkspaceOwned } from '../shared/sync';

export const ACCOUNT_TYPES = [
  'CASH',
  'DEBIT',
  'BANK',
  'SAVINGS',
  'CREDIT_CARD',
  'BROKERAGE',
  'INVESTMENT',
  'DIGITAL_WALLET',
  'OTHER',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export interface Account extends SyncMetadata, WorkspaceOwned {
  readonly id: AccountId;
  readonly name: string;
  readonly type: AccountType;
  readonly currency: CurrencyCode;
  /** Signed: negative for liabilities (e.g. an existing credit card balance). */
  readonly openingBalanceMinor: bigint;
  readonly archivedAt: string | null;
}

export interface Category extends SyncMetadata, WorkspaceOwned {
  readonly id: CategoryId;
  readonly name: string;
  readonly kind: 'EXPENSE' | 'INCOME';
  readonly parentId: CategoryId | null;
}

export const TRANSACTION_TYPES = ['EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'ADJUSTMENT'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const TRANSACTION_SOURCES = [
  'MANUAL',
  'AI_TEXT',
  'AI_VOICE',
  'RECEIPT',
  'RECURRING',
  'SHORTCUT',
  'IMPORT',
] as const;
export type TransactionSource = (typeof TRANSACTION_SOURCES)[number];

/**
 * Source-of-truth ledger row (spec §118, §151). Balances are derived from these.
 * `amountMinor` is always positive; `type` (and `adjustmentDirection` for
 * adjustments) determines the sign of its effect.
 */
export interface Transaction extends SyncMetadata, WorkspaceOwned {
  readonly id: TransactionId;
  readonly type: TransactionType;
  readonly amountMinor: bigint;
  readonly currency: CurrencyCode;
  readonly accountId: AccountId;
  readonly destinationAccountId: AccountId | null;
  readonly categoryId: CategoryId | null;
  readonly adjustmentDirection: 'INCREASE' | 'DECREASE' | null;
  readonly merchantName: string | null;
  readonly note: string | null;
  /** When the movement happened (ISO-8601 UTC). */
  readonly occurredAt: string;
  readonly source: TransactionSource;
}
