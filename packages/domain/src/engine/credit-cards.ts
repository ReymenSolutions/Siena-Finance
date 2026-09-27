import type { Account, Transaction } from '../ledger/model';
import type { LocalDate } from '../shared/dates';
import { addDays, addMonths, daysInMonth, diffDays, makeLocalDate, parts } from '../shared/dates';
import { balanceDelta } from './balances';

/** Days before the due date a pending payment counts as «vence pronto». */
export const CARD_DUE_SOON_DAYS = 3;
/** When the card has no payment day: Mexican banks give at least 20 days after the cut-off. */
const DEFAULT_GRACE_DAYS = 20;

export type CardStatus =
  /** Nothing to pay from the last statement. */
  | 'NONE'
  /** The statement balance was already covered. */
  | 'PAID'
  | 'PENDING'
  | 'DUE_SOON'
  | 'OVERDUE';

export interface CreditCardStatement {
  readonly account: Account;
  /** Last cut-off date on or before today. */
  readonly statementOn: LocalDate;
  readonly nextStatementOn: LocalDate;
  /** Payment deadline of the last statement. */
  readonly dueOn: LocalDate;
  /** True when the card has no payment day and `dueOn` is the usual 20 days after the cut-off. */
  readonly dueEstimated: boolean;
  /** What was owed at the cut-off, positive. */
  readonly statementBalanceMinor: bigint;
  /** Payments and refunds since the cut-off. */
  readonly paidSinceMinor: bigint;
  /**
   * «Pago para no generar intereses»: the statement balance minus what was
   * already paid. Purchases after the cut-off go to the next statement.
   */
  readonly payToAvoidInterestMinor: bigint;
  /** Purchases after the cut-off (next statement). */
  readonly newChargesMinor: bigint;
  /** Owed right now, positive. */
  readonly currentOwedMinor: bigint;
  readonly daysLeft: number;
  readonly status: CardStatus;
}

const dayIn = (year: number, month: number, day: number) => makeLocalDate(year, month, Math.min(day, daysInMonth(year, month)));

/** Latest date with day-of-month `day` (clamped) on or before `on`. */
export function previousMonthlyDate(day: number, on: LocalDate): LocalDate {
  const { year, month } = parts(on);
  const here = dayIn(year, month, day);
  if (here <= on) return here;
  const prev = parts(addMonths(makeLocalDate(year, month, 1), -1));
  return dayIn(prev.year, prev.month, day);
}

/** First date with day-of-month `day` (clamped) strictly after `after`. */
function monthlyDateAfter(day: number, after: LocalDate): LocalDate {
  const { year, month } = parts(after);
  const here = dayIn(year, month, day);
  if (here > after) return here;
  const next = parts(addMonths(makeLocalDate(year, month, 1), 1));
  return dayIn(next.year, next.month, day);
}

/**
 * Where a credit card stands against its statement cycle: the balance at the
 * last cut-off, what is left to pay before the due date to avoid interest,
 * and what is already going to the next statement. Null for accounts that are
 * not cards or have no cut-off day.
 */
export function creditCardStatement(account: Account, transactions: readonly Transaction[], today: LocalDate): CreditCardStatement | null {
  if (account.type !== 'CREDIT_CARD' || !account.statementDay) return null;
  const statementOn = previousMonthlyDate(account.statementDay, today);
  const nextStatementOn = monthlyDateAfter(account.statementDay, statementOn);
  const dueOn = account.paymentDueDay ? monthlyDateAfter(account.paymentDueDay, statementOn) : addDays(statementOn, DEFAULT_GRACE_DAYS);

  let atStatement = account.openingBalanceMinor;
  let current = account.openingBalanceMinor;
  let credits = 0n;
  let charges = 0n;
  for (const tx of transactions) {
    const delta = balanceDelta(tx, account.id);
    if (delta === 0n) continue;
    current += delta;
    if (tx.occurredOn <= statementOn) atStatement += delta;
    else if (delta > 0n) credits += delta;
    else charges -= delta;
  }
  const statementBalance = atStatement < 0n ? -atStatement : 0n;
  const remaining = statementBalance > credits ? statementBalance - credits : 0n;
  const daysLeft = diffDays(today, dueOn);
  const status: CardStatus =
    statementBalance === 0n ? 'NONE' : remaining === 0n ? 'PAID' : daysLeft < 0 ? 'OVERDUE' : daysLeft <= CARD_DUE_SOON_DAYS ? 'DUE_SOON' : 'PENDING';
  return {
    account,
    statementOn,
    nextStatementOn,
    dueOn,
    dueEstimated: !account.paymentDueDay,
    statementBalanceMinor: statementBalance,
    paidSinceMinor: credits,
    payToAvoidInterestMinor: remaining,
    newChargesMinor: charges,
    currentOwedMinor: current < 0n ? -current : 0n,
    daysLeft,
    status,
  };
}

/** Every active card with a cut-off day, the most urgent first. */
export function creditCardStatements(accounts: readonly Account[], transactions: readonly Transaction[], today: LocalDate): CreditCardStatement[] {
  const rank: Record<CardStatus, number> = { OVERDUE: 0, DUE_SOON: 1, PENDING: 2, PAID: 3, NONE: 4 };
  return accounts
    .filter((a) => a.deletedAt === null && a.archivedAt === null)
    .map((a) => creditCardStatement(a, transactions, today))
    .filter((s): s is CreditCardStatement => s !== null)
    .sort((a, b) => rank[a.status] - rank[b.status] || a.dueOn.localeCompare(b.dueOn));
}
