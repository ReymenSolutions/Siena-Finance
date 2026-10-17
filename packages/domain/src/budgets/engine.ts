import type { FxTable } from '../engine/fx';
import { toBase } from '../engine/fx';
import type { Category, Transaction } from '../ledger/model';
import type { DateRange, LocalDate } from '../shared/dates';
import { addDays, diffDays, endOfWeek, fortnightRange, monthRange, quarterRange, rangeLength, startOfWeek } from '../shared/dates';
import { ratio } from '../shared/decimal';
import type { CategoryId } from '../shared/ids';
import type { Budget } from './model';

/** Whether the budget starts a new period by itself when one ends (see `Budget.recurring`). */
export function isRecurring(budget: Budget): boolean {
  return budget.recurring ?? budget.period !== 'CUSTOM';
}

/** The period the budget counts: its calendar period or custom range (repeated if recurring), trimmed to the day it started and to the day it was finished. */
export function budgetRange(budget: Budget, today: LocalDate): DateRange {
  const range = periodRange(budget, budget.closedOn ?? today);
  return {
    start: budget.startsOn && budget.startsOn > range.start ? budget.startsOn : range.start,
    end: budget.closedOn && budget.closedOn < range.end ? budget.closedOn : range.end,
  };
}

/** A budget that does not repeat and whose only period is over: it is history, not an active budget. */
export function budgetEnded(budget: Budget, today: LocalDate): boolean {
  return budget.closedOn === null && !isRecurring(budget) && periodRange(budget, today).end < today;
}

function periodRange(budget: Budget, today: LocalDate): DateRange {
  const recurring = isRecurring(budget);
  if (budget.period === 'CUSTOM') {
    const start = budget.customStart ?? today;
    const end = budget.customEnd && budget.customEnd >= start ? budget.customEnd : start;
    if (!recurring || today <= end) return { start, end };
    // The same length again and again: the cycle that contains `today`.
    const length = diffDays(start, end) + 1;
    const first = addDays(start, Math.floor(diffDays(start, today) / length) * length);
    return { start: first, end: addDays(first, length - 1) };
  }
  // Not repeating: only the period it started in (its start day, else the day it was created).
  const day = recurring ? today : budget.startsOn ?? (budget.createdAt.slice(0, 10) as LocalDate);
  switch (budget.period) {
    case 'WEEKLY':
      return { start: startOfWeek(day), end: endOfWeek(day) };
    case 'BIWEEKLY':
      return fortnightRange(day);
    case 'QUARTERLY':
      return quarterRange(day);
    default:
      return monthRange(day);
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
 * The movements a budget counts in its current period, each with its signed
 * base-currency amount (EXPENSE adds, REFUND subtracts). GLOBAL covers
 * everything, including uncategorised; otherwise the budget's categories and
 * their subcategories.
 */
function countedMovements(
  budget: Budget,
  transactions: readonly Transaction[],
  categories: readonly Category[],
  today: LocalDate,
  fx?: FxTable,
): { range: DateRange; counted: { tx: Transaction; signedMinor: bigint }[]; unconvertedCount: number } {
  const range = budgetRange(budget, today);
  const covered = budget.scope === 'GLOBAL' ? null : expandCategories(budget.categoryIds, categories);
  const counted: { tx: Transaction; signedMinor: bigint }[] = [];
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
    counted.push({ tx, signedMinor: tx.type === 'EXPENSE' ? base : -base });
  }
  return { range, counted, unconvertedCount };
}

/**
 * The movements a budget counts in its current period (expenses and refunds), newest first: what its «gastado»
 * adds up, so the breakdown always matches the figure.
 */
export function budgetMovements(budget: Budget, transactions: readonly Transaction[], categories: readonly Category[], today: LocalDate, fx?: FxTable): Transaction[] {
  return countedMovements(budget, transactions, categories, today, fx)
    .counted.map((c) => c.tx)
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.occurredAt.localeCompare(a.occurredAt));
}

/**
 * What takes the budget: spending per category in the current period, largest
 * first. A global budget groups by top-level category (Comida, Transporte…);
 * a budget for some categories goes one level down (Restaurantes,
 * Supermercado…), with what was recorded on the chosen category itself as its
 * own row.
 */
export interface BudgetCategorySpend {
  /** The grouping category; null: movements without a category. */
  readonly categoryId: CategoryId | null;
  readonly spentMinor: bigint;
}

export function budgetSpendingByCategory(
  budget: Budget,
  transactions: readonly Transaction[],
  categories: readonly Category[],
  today: LocalDate,
  fx?: FxTable,
): BudgetCategorySpend[] {
  const parentOf = new Map(categories.map((c) => [c.id, c.parentId]));
  const chosen = budget.scope === 'GLOBAL' ? null : new Set<CategoryId>(budget.categoryIds);
  const top = (id: CategoryId | null): CategoryId | null => {
    let current = id;
    // Walk up to the top-level category, or to the child of a chosen one (guarded against a malformed cycle).
    for (let i = 0; current && parentOf.get(current) && i < 10; i++) {
      if (chosen && (chosen.has(current) || chosen.has(parentOf.get(current)!))) break;
      current = parentOf.get(current)!;
    }
    return current;
  };
  const totals = new Map<CategoryId | null, bigint>();
  for (const { tx, signedMinor } of countedMovements(budget, transactions, categories, today, fx).counted) {
    const key = top(tx.categoryId);
    totals.set(key, (totals.get(key) ?? 0n) + signedMinor);
  }
  return [...totals.entries()]
    .filter(([, spent]) => spent > 0n)
    .map(([categoryId, spentMinor]) => ({ categoryId, spentMinor }))
    .sort((a, b) => (b.spentMinor > a.spentMinor ? 1 : b.spentMinor < a.spentMinor ? -1 : 0));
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
  const { range, counted, unconvertedCount } = countedMovements(budget, transactions, categories, today, fx);
  const spent = counted.reduce((sum, c) => sum + c.signedMinor, 0n);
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
