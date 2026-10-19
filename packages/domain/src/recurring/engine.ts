import type { Transaction } from '../ledger/model';
import type { LocalDate } from '../shared/dates';
import { addDays, addMonths, daysInMonth, makeLocalDate, parts } from '../shared/dates';
import { roundHalfEven } from '../shared/decimal';
import type { RecurringRule } from './model';

const MAX_ITERATIONS = 10_000;

/**
 * What `rule` charges on `date`: its `amountMinor`, except the last payment of a purchase a meses that knows its
 * principal, which carries the rounding remainder so that the payments add up to the total (FIN-004).
 */
export function occurrenceAmountMinor(rule: RecurringRule, date: LocalDate): bigint {
  const { installmentMonths: months, installmentTotalMinor: total } = rule;
  if (months === null || total === null || rule.endOn !== date) return rule.amountMinor;
  return total - rule.amountMinor * BigInt(months - 1);
}

/** All scheduled dates of `rule` within [from, to] (inclusive). */
export function occurrencesBetween(rule: RecurringRule, from: LocalDate, to: LocalDate): LocalDate[] {
  const end = rule.endOn !== null && rule.endOn < to ? rule.endOn : to;
  const result: LocalDate[] = [];
  const interval = Math.max(1, rule.interval);
  const push = (date: LocalDate) => {
    if (date >= rule.startOn && date >= from && date <= end) result.push(date);
  };

  if (rule.frequency === 'SEMI_MONTHLY') {
    const start = parts(rule.startOn);
    for (let i = 0; i < MAX_ITERATIONS; i++) {
      const monthStart = addMonths(makeLocalDate(start.year, start.month, 1), i);
      if (monthStart > end) break;
      const { year, month } = parts(monthStart);
      push(makeLocalDate(year, month, 15));
      push(makeLocalDate(year, month, daysInMonth(year, month)));
    }
    return result;
  }

  for (let k = 0; k < MAX_ITERATIONS; k++) {
    const date = nthOccurrence(rule, k * interval);
    if (date > end) break;
    push(date);
  }
  return result;
}

function nthOccurrence(rule: RecurringRule, steps: number): LocalDate {
  switch (rule.frequency) {
    case 'DAILY':
      return addDays(rule.startOn, steps);
    case 'WEEKLY':
      return addDays(rule.startOn, steps * 7);
    case 'YEARLY':
      return addMonths(rule.startOn, steps * 12);
    case 'MONTHLY': {
      const shifted = addMonths(makeLocalDate(parts(rule.startOn).year, parts(rule.startOn).month, 1), steps);
      const { year, month } = parts(shifted);
      const last = daysInMonth(year, month);
      const day = rule.dayOfMonth === 'LAST' ? last : Math.min(rule.dayOfMonth ?? parts(rule.startOn).day, last);
      return makeLocalDate(year, month, day);
    }
    case 'SEMI_MONTHLY':
      throw new Error('handled separately');
  }
}

export interface PendingOccurrence {
  readonly rule: RecurringRule;
  readonly date: LocalDate;
  readonly overdue: boolean;
}

/**
 * Scheduled occurrences that have not been registered yet, from `lookbackDays`
 * ago (overdue) up to `until`.
 */
export function pendingOccurrences(
  rules: readonly RecurringRule[],
  transactions: readonly Transaction[],
  today: LocalDate,
  until: LocalDate,
  lookbackDays = 31,
): PendingOccurrence[] {
  const posted = new Set(
    transactions
      .filter((t) => t.deletedAt === null && t.recurringRuleId !== null && t.recurrenceOn !== null)
      .map((t) => `${t.recurringRuleId}|${t.recurrenceOn}`),
  );
  const from = addDays(today, -lookbackDays);
  const result: PendingOccurrence[] = [];
  for (const rule of rules) {
    if (!rule.isActive || rule.deletedAt !== null) continue;
    for (const date of occurrencesBetween(rule, from, until)) {
      if (!posted.has(`${rule.id}|${date}`)) result.push({ rule, date, overdue: date < today });
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.rule.name.localeCompare(b.rule.name));
}

/** Approximate yearly cost of a rule (spec §37): 365 days, 52 weeks, 12 months, 24 quincenas. */
export function yearlyAmountMinor(rule: RecurringRule): bigint {
  const interval = BigInt(Math.max(1, rule.interval));
  const perYear = { DAILY: 365n, WEEKLY: 52n, MONTHLY: 12n, YEARLY: 1n, SEMI_MONTHLY: 24n }[rule.frequency];
  return roundHalfEven(rule.amountMinor * perYear, interval);
}

export function monthlyAmountMinor(rule: RecurringRule): bigint {
  return roundHalfEven(yearlyAmountMinor(rule), 12n);
}
