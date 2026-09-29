import type { AccountId, CategoryId, MerchantRuleId, ShortcutIntegrationId, TransactionId, TransactionImportId } from '../shared/ids';
import type { SyncMetadata, WorkspaceOwned } from '../shared/sync';

export const IMPORT_STATUSES = ['AUTO_CONFIRMED', 'NEEDS_REVIEW'] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

/** Never card data: only how it was paid, for display. */
export const PAYMENT_METHODS = ['APPLE_PAY', 'MANUAL'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * Provenance of a movement received from an iOS Shortcut. One-to-one with the
 * Transaction it created, which stays a normal ledger row; this record keeps
 * what only imports have (event id, review state, confidence, optional
 * location), so the Transaction model does not change.
 */
export interface TransactionImport extends SyncMetadata, WorkspaceOwned {
  readonly id: TransactionImportId;
  readonly transactionId: TransactionId;
  readonly integrationId: ShortcutIntegrationId;
  /** Idempotency key sent by the Shortcut; unique per integration. */
  readonly externalEventId: string;
  readonly importStatus: ImportStatus;
  readonly reviewedAt: string | null;
  readonly paymentMethod: PaymentMethod;
  /** Merchant as received (sanitised), before normalisation. */
  readonly rawMerchant: string | null;
  /** Suggested when confidence was below the threshold (not applied). */
  readonly suggestedCategoryId: CategoryId | null;
  readonly categoryConfidence: number | null;
  /** Only when the integration allows it; erasable. */
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly locationAccuracy: number | null;
  readonly formattedAddress: string | null;
  readonly receivedAt: string;
  /** Wallet's name for the card it was paid with, when the Shortcut sends it. */
  readonly cardName: string | null;
}

/**
 * Deterministic merchant learning: "STARBUCKS" → Starbucks → Restaurantes.
 * USER rules come from the person's corrections and always win.
 */
export interface MerchantRule extends SyncMetadata, WorkspaceOwned {
  readonly id: MerchantRuleId;
  /** Normalised merchant key (lower case, no accents or punctuation). */
  readonly pattern: string;
  readonly normalizedMerchant: string;
  readonly categoryId: CategoryId | null;
  readonly source: 'USER' | 'SYSTEM';
  readonly hits: number;
}

/**
 * The phone-side half of an iOS Shortcuts integration: which Siena account
 * receives its purchases and the privacy switches. The secret token lives
 * only on the relay (hashed) and in the Shortcut; here only its last 4
 * characters, to recognise it.
 */
export interface ShortcutIntegration extends SyncMetadata, WorkspaceOwned {
  readonly id: ShortcutIntegrationId;
  readonly name: string;
  readonly accountId: AccountId;
  readonly saveLocation: boolean;
  readonly notify: boolean;
  readonly relayUrl: string | null;
  readonly remoteIntegrationId: string | null;
  readonly tokenPreview: string | null;
  readonly connectedAt: string;
  readonly disconnectedAt: string | null;
  readonly lastEventAt: string | null;
  readonly lastTestAt: string | null;
  /** Wallet card → account; purchases from other cards go to `accountId`. */
  readonly cardAccounts: readonly CardAccount[];
}

export interface CardAccount {
  readonly card: string;
  readonly accountId: AccountId;
}

/** Wallet card names compare without case, accents or repeated spaces. */
export function cardKey(card: string): string {
  return card.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
