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
  /**
   * Register every purchase by itself, with the best category Siena can guess (or none), and never ask to review it.
   * Off: purchases whose merchant Siena does not recognise wait in «Revisar compra» for the person to confirm.
   */
  readonly autoRegister: boolean;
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

/** Words in Wallet card names that say nothing about which bank it is. */
const GENERIC = new Set(['tarjeta', 'tarjetas', 'de', 'del', 'la', 'el', 'credito', 'credit', 'debito', 'debit', 'card', 'visa', 'mastercard', 'master', 'amex', 'american', 'express', 'oro', 'gold', 'platinum', 'platino', 'clasica', 'classic', 'black', 'infinite', 'signature', 'world', 'elite', 'digital', 'cuenta', 'mi', 'tdc', 'tdd', 'nomina', 'y', 'con']);
const words = (s: string) => cardKey(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !GENERIC.has(w) && !/^\d+$/.test(w));

/**
 * The account a Wallet card most likely belongs to, by its last four digits or
 * by the bank's name («Banorte Oro» → «Tarjeta de crédito Banorte»). Only when
 * exactly one account fits: a guess between two would put money in the wrong place.
 */
export function matchCardAccount<A extends { id: string; name: string; type: string; institution: string | null; last4: string | null }>(card: string, accounts: readonly A[]): A | null {
  const usable = accounts.filter((a) => a.type !== 'CASH' && a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT');
  const digits = /(\d{4})(?!.*\d)/.exec(card)?.[1];
  if (digits) {
    const byDigits = usable.filter((a) => a.last4 === digits);
    if (byDigits.length === 1) return byDigits[0]!;
  }
  const cardWords = new Set(words(card));
  if (cardWords.size === 0) return null;
  let matches = usable.filter((a) => words(`${a.name} ${a.institution ?? ''}`).some((w) => cardWords.has(w)));
  if (matches.length > 1) {
    // «Banorte crédito» vs «Banorte débito»: the card's own words decide.
    const key = cardKey(card);
    const credit = /\b(credito|credit|tdc)\b/.test(key);
    const debit = /\b(debito|debit|tdd|nomina)\b/.test(key);
    if (credit !== debit) matches = matches.filter((a) => (a.type === 'CREDIT_CARD') === credit);
  }
  return matches.length === 1 ? matches[0]! : null;
}
