import type { Account, Transaction } from '../ledger/model';
import { occurrenceAmountMinor, occurrencesBetween } from '../recurring/engine';
import type { RecurringRule } from '../recurring/model';
import type { DateRange, LocalDate } from '../shared/dates';
import { addMonths, daysInMonth, makeLocalDate, parts, startOfMonth } from '../shared/dates';
import { calculateAccountBalance } from './balances';

export type CalendarEventKind =
  | 'EXPENSE'
  | 'INCOME'
  | 'TRANSFER'
  | 'CARD_STATEMENT'
  | 'CARD_PAYMENT'
  | 'LOAN_PAYMENT'
  | 'RECEIVABLE_DUE'
  | 'GOAL_DUE'
  | 'LOAN_END';

export interface CalendarEvent {
  readonly key: string;
  readonly date: LocalDate;
  readonly kind: CalendarEventKind;
  readonly title: string;
  /** Positive; null when the amount is not known ahead (e.g. a card payment). */
  readonly amountMinor: bigint | null;
  readonly currency: string | null;
  /** done = already registered; overdue = past and not registered; info = a date to remember. */
  readonly status: 'done' | 'pending' | 'overdue' | 'info';
  readonly ruleId: string | null;
  readonly accountId: string | null;
}

/** Each day `day` (clamped to short months) that falls inside `range`. */
function monthlyDays(day: number, range: DateRange): LocalDate[] {
  const out: LocalDate[] = [];
  for (let m = startOfMonth(range.start); m <= range.end; m = addMonths(m, 1)) {
    const { year, month } = parts(m);
    const d = makeLocalDate(year, month, Math.min(day, daysInMonth(year, month)));
    if (d >= range.start && d <= range.end) out.push(d);
  }
  return out;
}

/**
 * Calendario (Alpha 0.3): recurring movements (registered or not), credit
 * card statement and payment days, loan payments, and the dates promised by
 * people who owe you, loan end dates and goal deadlines.
 */
export function calendarEvents(
  input: { rules: readonly RecurringRule[]; transactions: readonly Transaction[]; accounts: readonly Account[] },
  range: DateRange,
  today: LocalDate,
): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  const posted = new Set(
    input.transactions.filter((t) => t.deletedAt === null && t.recurringRuleId !== null && t.recurrenceOn !== null).map((t) => `${t.recurringRuleId}|${t.recurrenceOn}`),
  );
  const accounts = input.accounts.filter((a) => a.deletedAt === null && a.archivedAt === null);
  const balance = new Map(accounts.map((a) => [a.id, calculateAccountBalance(a, input.transactions)]));
  const scheduledLoans = new Set<string>();

  for (const rule of input.rules) {
    if (!rule.isActive || rule.deletedAt !== null) continue;
    if (rule.type === 'TRANSFER' && rule.destinationAccountId) scheduledLoans.add(rule.destinationAccountId);
    for (const date of occurrencesBetween(rule, range.start, range.end)) {
      const done = posted.has(`${rule.id}|${date}`);
      events.push({
        key: `rule:${rule.id}:${date}`,
        date,
        kind: rule.type,
        title: rule.name,
        amountMinor: occurrenceAmountMinor(rule, date),
        currency: rule.currency,
        status: done ? 'done' : date < today ? 'overdue' : 'pending',
        ruleId: rule.id,
        accountId: rule.accountId,
      });
    }
  }

  const dated = (a: Account, kind: CalendarEventKind, date: LocalDate, title: string, amount: bigint | null, status: CalendarEvent['status']) => {
    if (date < range.start || date > range.end) return;
    events.push({ key: `${kind}:${a.id}:${date}`, date, kind, title, amountMinor: amount, currency: a.currency, status, ruleId: null, accountId: a.id });
  };

  for (const a of accounts) {
    const bal = balance.get(a.id) ?? 0n;
    if (a.type === 'CREDIT_CARD') {
      if (a.statementDay) for (const d of monthlyDays(a.statementDay, range)) dated(a, 'CARD_STATEMENT', d, `Corte ${a.name}`, null, 'info');
      if (a.paymentDueDay) for (const d of monthlyDays(a.paymentDueDay, range)) dated(a, 'CARD_PAYMENT', d, `Pago ${a.name}`, d >= today && bal < 0n ? -bal : null, d < today ? 'info' : 'pending');
    }
    if (a.purpose === 'LOAN' && bal < 0n) {
      // A recurring transfer to the loan already shows each payment.
      if (a.paymentDueDay && !scheduledLoans.has(a.id)) {
        for (const d of monthlyDays(a.paymentDueDay, range)) dated(a, 'LOAN_PAYMENT', d, `Pago ${a.name}`, a.installmentMinor, d < today ? 'info' : 'pending');
      }
      if (a.dueOn) dated(a, 'LOAN_END', a.dueOn, `Termina ${a.name}`, null, 'info');
    }
    if (a.purpose === 'RECEIVABLE' && bal > 0n && a.dueOn) dated(a, 'RECEIVABLE_DUE', a.dueOn, `${a.name} te paga`, bal, a.dueOn < today ? 'overdue' : 'pending');
    if (a.purpose === 'GOAL' && a.dueOn && (a.targetMinor === null || bal < a.targetMinor)) dated(a, 'GOAL_DUE', a.dueOn, `Meta: ${a.name}`, a.targetMinor !== null ? a.targetMinor - bal : null, 'info');
  }

  const order: Record<CalendarEvent['status'], number> = { overdue: 0, pending: 1, info: 2, done: 3 };
  return events.sort((x, y) => x.date.localeCompare(y.date) || order[x.status] - order[y.status] || x.title.localeCompare(y.title));
}
