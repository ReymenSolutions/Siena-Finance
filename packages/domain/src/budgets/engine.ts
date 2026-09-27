import type { FxTable } from '../engine/fx';
import { toBase } from '../engine/fx';
import type { Category, Transaction } from '../ledger/model';
import type { DateRange, LocalDate } from '../shared/dates';
import { addDays, diffDays, endOfWeek, fortnightRange, monthRange, quarterRange, rangeLength, startOfWeek } from '../shared/dates';
import { ratio } from '../shared/decimal';
import type { CategoryId } from '../shared/ids';
import type { Budget } from './model';

export function budgetRange(budget: Budget, today: LocalDate): DateRange {
  switch (budget.period) {
    case 'WEEKLY':
      return { start: startOfWeek(today), end: endOfWeek(today) };
    case 'BIWEEKLY':
      return fortnightRange(today);
    case 'MONTHLY':
      return monthRange(today);
    case 'QUARTERLY':
      return quarterRange(today);
    case 'CUSTOM':
      return { start: budget.customStart ?? today, end: budget.customEnd ?? today };
  }
}

/** The given categories plus all their descendants. */
export function expandCategories(ids: readonly CategoryId[], categories: readonly Category[]): Set<CategoryId> {
  const children = new Map<CategoryId, CategoryId[]>();
  for (const c of categories) {
    if (c.parentId) children.set(c.parentId, [...(children.get(c.parentId) ?? []), c.id]);
  }
  const result = new Set<CategoryId>();
  const stack = [...ids];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (result.has(id)) continue;
    result.add(id);
    stack.push(...(children.get(id) ?? []));
  }
  return result;
}

export interface BudgetUsage {
  readonly budget: Budget;
  readonly range: DateRange;
  readonly spentMinor: bigint;
  readonly remainingMinor: bigint;
  /** 0–1+, presentation only. */
  readonly usedRatio: number;
  /** Highest configured threshold that has been reached, if any. */
  readonly reachedThreshold: number | null;
  /** Movements that could not be counted because they lack a base-currency amount. */
  readonly unconvertedCount: number;
  /**
   * If the current pace continues, the date spending would pass the budget
   * (only when that falls inside the period).
   */
  readonly projectedOverrunOn: LocalDate | null;
}

/**
 * Spending counted against a budget: EXPENSE minus REFUND, in base currency,
 * for covered categories (GLOBAL covers everything, including uncategorised).
 */
export function calculateBudgetUsage(
  budget: Budget,
  transactions: readonly Transaction[],
  categories: readonly Category[],
  today: LocalDate,
  fx?: FxTable,
): BudgetUsage {
  const range = budgetRange(budget, today);
  const covered = budget.scope === 'GLOBAL' ? null : expandCategories(budget.categoryIds, categories);
  let spent = 0n;
  let unconvertedCount = 0;
  for (const tx of transactions) {
    if (tx.deletedAt !== null || (tx.type !== 'EXPENSE' && tx.type !== 'REFUND')) continue;
    if (tx.occurredOn < range.start || tx.occurredOn > range.end) continue;
    if (covered && (tx.categoryId === null || !covered.has(tx.categoryId))) continue;
    // Recorded before a rate existed: convert with the rate of that day, else the latest known.
    const base = tx.baseAmountMinor ?? (fx ? toBase(fx, tx.amountMinor, tx.currency, tx.occurredOn) ?? toBase(fx, tx.amountMinor, tx.currency) : null);
    if (base === null) {
      unconvertedCount++;
      continue;
    }
    spent += tx.type === 'EXPENSE' ? base : -base;
  }
  const usedRatio = ratio(spent, budget.amountMinor) ?? 0;
  const reached = [...budget.alertThresholds].sort((a, b) => b - a).find((t) => usedRatio * 100 >= t) ?? null;

  let projectedOverrunOn: LocalDate | null = null;
  const elapsed = Math.min(diffDays(range.start, today) + 1, rangeLength(range));
  if (spent > 0n && spent < budget.amountMinor && elapsed > 0) {
    // Day index (1-based) at which cumulative spend at the current daily pace exceeds the budget.
    const dayIndex = Number((budget.amountMinor * BigInt(elapsed)) / spent) + 1;
    if (dayIndex <= rangeLength(range)) projectedOverrunOn = addDays(range.start, dayIndex - 1);
  }

  return {
    budget,
    range,
    spentMinor: spent,
    remainingMinor: budget.amountMinor - spent,
    usedRatio,
    reachedThreshold: reached,
    unconvertedCount,
    projectedOverrunOn,
  };
}
