import type { Account, Transaction } from '../ledger/model';
import { occurrenceAmountMinor, occurrencesBetween } from '../recurring/engine';
import type { RecurringRule } from '../recurring/model';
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
  /**
   * Part of the statement balance that is purchases «a meses» whose payments are not due yet (they come with later
   * statements): already left out of `payToAvoidInterestMinor`.
   */
  readonly deferredMinor: bigint;
  /** Purchases after the cut-off (next statement). */
  readonly newChargesMinor: bigint;
  /** Owed right now, positive. */
  readonly currentOwedMinor: bigint;
  readonly daysLeft: number;
  readonly status: CardStatus;
}

/** When the statement that closed on `statementOn` is due. */
export function statementDueOn(account: Account, statementOn: LocalDate): LocalDate {
  return account.paymentDueDay ? monthlyDateAfter(account.paymentDueDay, statementOn) : addDays(statementOn, DEFAULT_GRACE_DAYS);
}

/**
 * The date of the first payment of a purchase «a meses» made on `purchaseOn`: when the statement that will bill it is
 * due (a purchase on the cut-off day is still in that statement). A card without a cut-off day: a month later.
 */
export function firstInstallmentOn(account: Account, purchaseOn: LocalDate): LocalDate {
  if (!account.statementDay) return addMonths(purchaseOn, 1);
  const cut = previousMonthlyDate(account.statementDay, purchaseOn);
  return statementDueOn(account, purchaseOn <= cut ? cut : monthlyDateAfter(account.statementDay, cut));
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
export function creditCardStatement(account: Account, transactions: readonly Transaction[], today: LocalDate, rules: readonly RecurringRule[] = []): CreditCardStatement | null {
  if (account.type !== 'CREDIT_CARD' || !account.statementDay) return null;
  const statementOn = previousMonthlyDate(account.statementDay, today);
  const nextStatementOn = monthlyDateAfter(account.statementDay, statementOn);
  const dueOn = statementDueOn(account, statementOn);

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
  // Purchases a meses already billed in full in the balance, whose later payments come with later statements.
  const deferred = deferredInstallmentsMinor(account, rules, dueOn);
  const toPay = statementBalance > deferred ? statementBalance - deferred : 0n;
  const remaining = toPay > credits ? toPay - credits : 0n;
  const daysLeft = diffDays(today, dueOn);
  const status: CardStatus =
    toPay === 0n ? 'NONE' : remaining === 0n ? 'PAID' : daysLeft < 0 ? 'OVERDUE' : daysLeft <= CARD_DUE_SOON_DAYS ? 'DUE_SOON' : 'PENDING';
  return {
    account,
    statementOn,
    nextStatementOn,
    dueOn,
    dueEstimated: !account.paymentDueDay,
    statementBalanceMinor: statementBalance,
    paidSinceMinor: credits,
    payToAvoidInterestMinor: remaining,
    deferredMinor: statementBalance < deferred ? statementBalance : deferred,
    newChargesMinor: charges,
    currentOwedMinor: current < 0n ? -current : 0n,
    daysLeft,
    status,
  };
}

/** Every active card with a cut-off day, the most urgent first. */
export function creditCardStatements(accounts: readonly Account[], transactions: readonly Transaction[], today: LocalDate, rules: readonly RecurringRule[] = []): CreditCardStatement[] {
  const rank: Record<CardStatus, number> = { OVERDUE: 0, DUE_SOON: 1, PENDING: 2, PAID: 3, NONE: 4 };
  return accounts
    .filter((a) => a.deletedAt === null && a.archivedAt === null)
    .map((a) => creditCardStatement(a, transactions, today, rules))
    .filter((s): s is CreditCardStatement => s !== null)
    .sort((a, b) => rank[a.status] - rank[b.status] || a.dueOn.localeCompare(b.dueOn));
}

/** The payment rules of the purchases a meses of a card, still running. */
export function cardInstallmentRules(account: Account, rules: readonly RecurringRule[]): RecurringRule[] {
  return rules.filter((r) => r.deletedAt === null && r.isActive && r.installmentMonths !== null && r.type === 'TRANSFER' && r.destinationAccountId === account.id);
}

/**
 * What of the purchases a meses is still to be billed after the statement due on `dueOn`: each payment after that date,
 * for the purchases that are already in the statement balance (their first payment is that statement's, not later).
 */
export function deferredInstallmentsMinor(account: Account, rules: readonly RecurringRule[], dueOn: LocalDate): bigint {
  let total = 0n;
  for (const rule of cardInstallmentRules(account, rules)) {
    if (rule.startOn > dueOn || !rule.endOn) continue;
    for (const date of occurrencesBetween(rule, addDays(dueOn, 1), rule.endOn)) total += occurrenceAmountMinor(rule, date);
  }
  return total;
}

export interface InstallmentStatus {
  readonly total: number;
  /** Payments really recorded (a movement linked to that occurrence, not deleted). */
  readonly paid: number;
  /** Scheduled up to today but with no recorded payment: never counted as paid. */
  readonly overdue: number;
  /** `total - paid`. */
  readonly remaining: number;
  /** The oldest scheduled date with no recorded payment up to today, if any. */
  readonly nextDueOn: LocalDate | null;
  /** The first scheduled date after today with no recorded payment. */
  readonly nextOn: LocalDate | null;
}

/**
 * FIN-005: how a purchase a meses stands according to the LEDGER: a payment counts only when a movement is linked to
 * its occurrence (so a deleted or never-recorded one is not «paid», and a plan whose dates passed without payments
 * stays visible as overdue). `installmentProgress` below is only the calendar.
 */
export function installmentStatus(rule: RecurringRule, today: LocalDate, transactions: readonly Transaction[]): InstallmentStatus {
  const total = rule.installmentMonths ?? 0;
  const dates = rule.endOn ? occurrencesBetween(rule, rule.startOn, rule.endOn) : [];
  const posted = new Set(transactions.filter((t) => t.deletedAt === null && t.recurringRuleId === rule.id && t.recurrenceOn !== null).map((t) => t.recurrenceOn));
  const unpaid = dates.filter((d) => !posted.has(d));
  const due = unpaid.filter((d) => d <= today);
  const paid = dates.length - unpaid.length;
  return { total, paid, overdue: due.length, remaining: Math.max(0, total - paid), nextDueOn: due[0] ?? null, nextOn: unpaid.find((d) => d > today) ?? null };
}

/** How a purchase a meses stands by the CALENDAR only: dates up to today (it does not know whether they were paid). */
export function installmentProgress(rule: RecurringRule, today: LocalDate): { total: number; paid: number; remaining: number; nextOn: LocalDate | null } {
  const total = rule.installmentMonths ?? 0;
  const all = rule.endOn ? occurrencesBetween(rule, rule.startOn, rule.endOn) : [];
  const paid = all.filter((d) => d <= today).length;
  return { total, paid, remaining: Math.max(0, total - paid), nextOn: all.find((d) => d > today) ?? null };
}

/**
 * FIN-004: the monthly payment and the last one, which carries the rounding remainder, so the payments add up to
 * `totalMinor` exactly. Null when there is less than one minor unit per payment (it cannot be split).
 */
export function splitInstallments(totalMinor: bigint, months: number): { paymentMinor: bigint; lastMinor: bigint } | null {
  const n = BigInt(months);
  if (totalMinor < n) return null;
  let paymentMinor = installmentAmountMinor(totalMinor, months);
  // Rounding up can leave nothing (or less than nothing) for the last payment: then round down instead.
  if (totalMinor - paymentMinor * (n - 1n) < 1n) paymentMinor = totalMinor / n;
  return { paymentMinor, lastMinor: totalMinor - paymentMinor * (n - 1n) };
}

/** Payment of each month: the total split in equal parts, rounded to the nearest cent. */
export function installmentAmountMinor(totalMinor: bigint, months: number): bigint {
  const n = BigInt(months);
  return (totalMinor * 2n + n) / (2n * n);
}
