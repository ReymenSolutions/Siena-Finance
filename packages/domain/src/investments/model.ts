import type { AssetIdentity } from './identity';
import type { LocalDate } from '../shared/dates';
import type { Fixed8 } from '../shared/decimal';
import type { AccountId, AssetId, InvestmentTransactionId, PriceSnapshotId } from '../shared/ids';
import type { CurrencyCode } from '../shared/money';
import type { SyncMetadata, WorkspaceOwned } from '../shared/sync';

export const ASSET_TYPES = ['STOCK', 'ETF', 'CRYPTO', 'FUND', 'BOND', 'OTHER'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

export const ASSET_TYPE_LABELS: Readonly<Record<AssetType, string>> = {
  STOCK: 'Acción',
  ETF: 'ETF',
  CRYPTO: 'Cripto',
  FUND: 'Fondo',
  BOND: 'Bono',
  OTHER: 'Otro',
};

export interface Asset extends SyncMetadata, WorkspaceOwned {
  readonly id: AssetId;
  /** Display/listing ticker; never global identity. */
  readonly symbol: string;
  readonly name: string;
  readonly assetType: AssetType;
  readonly currency: CurrencyCode;
  readonly exchange: string | null;
  readonly isin: string | null;
  readonly isFavorite: boolean;
  /** Legacy assets remain unresolved (null/absent); explicit listings preserve stable id. */
  readonly identity?: AssetIdentity | null;
}

/**
 * Investment operations (spec §63). Cash moves to and from the broker as
 * ordinary ledger TRANSFERs into the BROKERAGE account (spec §86); these rows
 * only describe what happens inside it.
 *
 * Implemented in Alpha 0.1: BUY, SELL, DIVIDEND, FEE, STOCK_SPLIT, REVERSE_SPLIT.
 */
export const INVESTMENT_TRANSACTION_TYPES = ['BUY', 'SELL', 'DIVIDEND', 'FEE', 'STOCK_SPLIT', 'REVERSE_SPLIT'] as const;
export type InvestmentTransactionType = (typeof INVESTMENT_TRANSACTION_TYPES)[number];

export interface InvestmentTransaction extends SyncMetadata, WorkspaceOwned {
  readonly id: InvestmentTransactionId;
  readonly type: InvestmentTransactionType;
  readonly accountId: AccountId;
  /** Null only for account-level FEE. */
  readonly assetId: AssetId | null;
  /** BUY/SELL: units traded. Fixed8. */
  readonly quantity: Fixed8 | null;
  /** BUY/SELL: execution price per unit. Fixed8, in `currency`. */
  readonly unitPrice: Fixed8 | null;
  /** BUY/SELL: quantity × price; DIVIDEND: gross dividend. Minor units. */
  readonly grossAmountMinor: bigint;
  /** Commissions (BUY/SELL/FEE) or withholding tax (DIVIDEND). */
  readonly feesMinor: bigint;
  /** STOCK_SPLIT / REVERSE_SPLIT ratio: new shares = old × numerator / denominator. */
  readonly splitNumerator: number | null;
  readonly splitDenominator: number | null;
  readonly currency: CurrencyCode;
  readonly occurredAt: string;
  readonly occurredOn: LocalDate;
  readonly note: string | null;
  readonly source: 'MANUAL' | 'QUICK_ENTRY' | 'AI_TEXT' | 'AI_VOICE' | 'SHORTCUT' | 'IMPORT';
  readonly exchangeRate: string | null;
  readonly baseAmountMinor: bigint | null;
}

/** Manually entered (or, later, provider-supplied) quote (spec §95, §97). */
export interface PriceSnapshot extends SyncMetadata, WorkspaceOwned {
  readonly id: PriceSnapshotId;
  readonly assetId: AssetId;
  readonly unitPrice: Fixed8;
  readonly currency: CurrencyCode;
  readonly asOf: string;
  readonly source: 'MANUAL' | 'PROVIDER';
}
