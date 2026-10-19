import type { LocalDate } from '../shared/dates';
import type { AccountId, CategoryId, RecurringRuleId } from '../shared/ids';
import type { CurrencyCode } from '../shared/money';
import type { SyncMetadata, WorkspaceOwned } from '../shared/sync';

/**
 * Recurrence (spec §35):
 *  - DAILY / WEEKLY / MONTHLY / YEARLY with `interval` (every N units);
 *  - MONTHLY uses `dayOfMonth` (1–31, clamped) or 'LAST';
 *  - SEMI_MONTHLY is the Mexican quincena schedule: the 15th and the last day.
 */
export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'SEMI_MONTHLY';

export const FREQUENCY_LABELS: Readonly<Record<RecurrenceFrequency, string>> = {
  DAILY: 'Diaria',
  WEEKLY: 'Semanal',
  MONTHLY: 'Mensual',
  YEARLY: 'Anual',
  SEMI_MONTHLY: 'Quincenal (15 y último día)',
};

export interface RecurringRule extends SyncMetadata, WorkspaceOwned {
  readonly id: RecurringRuleId;
  readonly name: string;
  readonly type: 'EXPENSE' | 'INCOME' | 'TRANSFER';
  readonly amountMinor: bigint;
  readonly currency: CurrencyCode;
  readonly accountId: AccountId;
  readonly destinationAccountId: AccountId | null;
  readonly categoryId: CategoryId | null;
  readonly merchantName: string | null;
  readonly frequency: RecurrenceFrequency;
  readonly interval: number;
  /** First occurrence; also anchors weekday / month-day / yearly date. */
  readonly startOn: LocalDate;
  readonly endOn: LocalDate | null;
  /** MONTHLY only: explicit day, or 'LAST' for the last day of the month. */
  readonly dayOfMonth: number | 'LAST' | null;
  /** Shown in "Suscripciones" (spec §37). */
  readonly isSubscription: boolean;
  readonly isActive: boolean;
  /**
   * Charged automatically by the bank (payroll deduction, direct debit): each
   * occurrence on or after `autoPostSince` is recorded by itself when due,
   * without asking. Otherwise every occurrence waits to be confirmed.
   */
  readonly autoPost: boolean;
  readonly autoPostSince: LocalDate | null;
  /**
   * Set when this rule is the monthly payment of a purchase «a meses» on a credit card (the number of payments):
   * a monthly TRANSFER to the card that ends after that many payments. Null: an ordinary recurring.
   */
  readonly installmentMonths: number | null;
  /**
   * FIN-004: the principal of the purchase, so the payments add up exactly: the last one is the total minus the
   * others (`occurrenceAmountMinor`). Null: saved before this (every payment is `amountMinor`).
   */
  readonly installmentTotalMinor: bigint | null;
}
