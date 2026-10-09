import type { Category } from '../ledger/model';
import type { DateRange, LocalDate } from '../shared/dates';
import { addDays, diffDays, fortnightRange, monthRange } from '../shared/dates';
import { budgetRange } from './engine';
import type { Budget } from './model';

/**
 * «Plan de imprevistos»: a big unplanned expense (the car at the shop, 12,000) breaks the budget of its period.
 * The plan spreads it over the next fortnights or months by trimming the budgets that can give, so the usual
 * budget comes back by itself when the plan ends. Amounts are strings in minor units (they are stored as JSON).
 */
export type PlanPeriodKind = 'BIWEEKLY' | 'MONTHLY';

export interface BudgetAdjustment {
  readonly budgetId: string;
  readonly start: LocalDate;
  readonly end: LocalDate;
  /** What is taken off the budget over [start, end], in minor units. */
  readonly cutMinor: string;
}

export interface ContingencyPlan {
  readonly id: string;
  readonly label: string;
  readonly amountMinor: string;
  readonly createdOn: LocalDate;
  readonly periodKind: PlanPeriodKind;
  readonly adjustments: readonly BudgetAdjustment[];
}

const DAYS: Record<PlanPeriodKind, number> = { BIWEEKLY: 15, MONTHLY: 30 };

/** What is not touched by default: housing, utilities, health, debts, savings and food at home. */
const ESSENTIAL = /renta|hipoteca|alquiler|servicio|luz|agua|\bgas\b|internet|tel[eé]fono|celular|salud|m[eé]dic|medicina|seguro|colegiatura|escuela|deuda|cr[eé]dito|pr[eé]stamo|ahorro|despensa|s[uú]per|supermercado|pensi[oó]n/i;
/** Where trimming hurts least: leisure and extras. */
const FLEXIBLE = /restaurante|comida fuera|caf[eé]|entretenimiento|ocio|diversi[oó]n|compras|ropa|viaje|vacaciones|suscripci|streaming|regalo|antojo|salidas|bar\b|hobby|gustos|belleza/i;

export function isEssentialBudget(budget: Budget, categories: readonly Category[]): boolean {
  const names = [budget.name, ...budget.categoryIds.map((id) => categories.find((c) => c.id === id)?.name ?? '')];
  return names.some((n) => ESSENTIAL.test(n));
}

const budgetDays = (b: Budget): number => {
  switch (b.period) {
    case 'WEEKLY': return 7;
    case 'BIWEEKLY': return 15;
    case 'MONTHLY': return 30;
    case 'QUARTERLY': return 91;
    case 'CUSTOM': return Math.max(1, diffDays(b.customStart ?? '2000-01-01', b.customEnd ?? '2000-01-01') + 1);
  }
};

/** The period after the one that contains `today` (this one already has the expense in it). */
export function planPeriods(kind: PlanPeriodKind, today: LocalDate, count: number): DateRange[] {
  const out: DateRange[] = [];
  let cursor = today;
  for (let i = 0; i <= count; i++) {
    const range = kind === 'BIWEEKLY' ? fortnightRange(cursor) : monthRange(cursor);
    if (i > 0) out.push(range);
    cursor = addDays(range.end, 1);
  }
  return out;
}

export interface PlanCut {
  readonly budgetId: string;
  readonly name: string;
  readonly cutMinor: bigint;
  /** What the budget becomes in that period. */
  readonly newAmountMinor: bigint;
  readonly usualMinor: bigint;
}

export interface PlanPeriod {
  readonly range: DateRange;
  readonly absorbMinor: bigint;
  readonly cuts: readonly PlanCut[];
}

export interface ContingencyPreview {
  readonly amountMinor: bigint;
  readonly periodKind: PlanPeriodKind;
  readonly periods: readonly PlanPeriod[];
  /** What each period has to absorb for the plan to cover it. */
  readonly requiredPerPeriodMinor: bigint;
  /** The most the trimmable budgets can give per period. */
  readonly capacityPerPeriodMinor: bigint;
  /** False when the budgets that can give are not enough in the number of periods asked. */
  readonly feasible: boolean;
  /** The fewest periods that would make it work (≥ the asked ones when not feasible). */
  readonly suggestedPeriods: number | null;
  /** The budgets that can be trimmed and those left alone. */
  readonly trimmable: readonly { budgetId: string; name: string; capMinor: bigint; usualMinor: bigint }[];
  readonly protectedBudgets: readonly { budgetId: string; name: string }[];
}

export interface ContingencyInput {
  readonly amountMinor: bigint;
  readonly periodKind: PlanPeriodKind;
  readonly periodCount: number;
  readonly today: LocalDate;
  readonly budgets: readonly Budget[];
  readonly categories: readonly Category[];
  /** Budgets the person wants left alone (or, when set, in place of the automatic choice). */
  readonly protectedBudgetIds?: readonly string[] | undefined;
  /** Budgets already trimmed by active plans, so a second plan does not trim the same room twice. */
  readonly activeAdjustments?: readonly BudgetAdjustment[];
}

/** The fewest periods a plan may take, and the most. */
export const MIN_PLAN_PERIODS = 1;
export const MAX_PLAN_PERIODS = 12;

/** What the trimmable budgets can give per period of this kind, and how that splits. */
function capacities(input: ContingencyInput) {
  const planDays = BigInt(DAYS[input.periodKind]);
  const protectedIds = new Set(input.protectedBudgetIds ?? input.budgets.filter((b) => isEssentialBudget(b, input.categories)).map((b) => b.id));
  const live = input.budgets.filter((b) => b.deletedAt === null);
  const usual = (b: Budget) => (b.amountMinor * planDays) / BigInt(budgetDays(b));
  const categoryBudgets = live.filter((b) => b.scope === 'CATEGORIES' && !protectedIds.has(b.id));
  const globals = live.filter((b) => b.scope === 'GLOBAL' && !protectedIds.has(b.id));
  const capOf = (b: Budget) => {
    const names = [b.name, ...b.categoryIds.map((id) => input.categories.find((c) => c.id === id)?.name ?? '')];
    const share = names.some((n) => FLEXIBLE.test(n)) ? 50n : 35n;
    return (usual(b) * share) / 100n;
  };
  // Category budgets give first; a global budget alone gives a smaller share (it covers everything).
  const trimmable = categoryBudgets.length > 0 ? categoryBudgets : globals;
  const capFor = (b: Budget) => (b.scope === 'GLOBAL' ? (usual(b) * 20n) / 100n : capOf(b));
  const list = trimmable.map((b) => ({ budget: b, capMinor: capFor(b), usualMinor: usual(b) }));
  const capacity = list.reduce((sum, x) => sum + x.capMinor, 0n);
  return { list, capacity, globals: categoryBudgets.length > 0 ? globals : [], usual, protectedBudgets: live.filter((b) => protectedIds.has(b.id)).map((b) => ({ budgetId: b.id, name: b.name })) };
}

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

/** The plan, period by period: who gives how much, and whether the budgets can carry it. */
export function planContingency(input: ContingencyInput): ContingencyPreview {
  const count = Math.min(MAX_PLAN_PERIODS, Math.max(MIN_PLAN_PERIODS, Math.floor(input.periodCount)));
  const { list, capacity, globals, usual, protectedBudgets } = capacities(input);
  const required = ceilDiv(input.amountMinor, BigInt(count));
  const feasible = capacity > 0n && required <= capacity;
  const suggested = capacity > 0n ? Math.min(MAX_PLAN_PERIODS, Number(ceilDiv(input.amountMinor, capacity))) : null;
  const ranges = planPeriods(input.periodKind, input.today, count);
  let left = input.amountMinor;
  const periods: PlanPeriod[] = ranges.map((range, i) => {
    // The last period takes what rounding left; when the budgets cannot carry it all, each gives its cap at most.
    const wanted = i === ranges.length - 1 ? left : required < left ? required : left;
    const absorb = wanted > capacity ? capacity : wanted;
    left -= absorb;
    const cuts: PlanCut[] = [];
    let given = 0n;
    list.forEach(({ budget, capMinor, usualMinor }, j) => {
      const isLast = j === list.length - 1;
      const share = capacity > 0n ? (absorb * capMinor) / capacity : 0n;
      const cut = isLast ? absorb - given : share;
      given += cut;
      if (cut > 0n) cuts.push({ budgetId: budget.id, name: budget.name, cutMinor: cut, newAmountMinor: usualMinor - cut, usualMinor });
    });
    // A global budget covers everything: it gives the same total, so the overall limit follows.
    for (const g of globals) {
      const usualG = usual(g);
      const cut = absorb < usualG ? absorb : 0n;
      if (cut > 0n) cuts.push({ budgetId: g.id, name: g.name, cutMinor: cut, newAmountMinor: usualG - cut, usualMinor: usualG });
    }
    return { range, absorbMinor: absorb, cuts };
  });
  return {
    amountMinor: input.amountMinor,
    periodKind: input.periodKind,
    periods,
    requiredPerPeriodMinor: required,
    capacityPerPeriodMinor: capacity,
    feasible: feasible && left === 0n,
    suggestedPeriods: suggested,
    trimmable: list.map((x) => ({ budgetId: x.budget.id, name: x.budget.name, capMinor: x.capMinor, usualMinor: x.usualMinor })),
    protectedBudgets,
  };
}

/** What a plan stores: one adjustment per budget and period, over that period's dates. */
export function planAdjustments(preview: ContingencyPreview): BudgetAdjustment[] {
  return preview.periods.flatMap((p) => p.cuts.map((c) => ({ budgetId: c.budgetId, start: p.range.start, end: p.range.end, cutMinor: c.cutMinor.toString() })));
}

/**
 * The budget as it stands for the period containing `date`: its usual amount minus what active plans take off
 * (prorated by days when the budget's period and the plan's period do not line up). Never below 10% of usual.
 */
export function adjustedBudget(budget: Budget, plans: readonly ContingencyPlan[] | undefined, date: LocalDate): Budget {
  if (!plans || plans.length === 0) return budget;
  const range = budgetRange(budget, date);
  let cut = 0n;
  for (const plan of plans) {
    for (const a of plan.adjustments) {
      if (a.budgetId !== budget.id) continue;
      const start = a.start > range.start ? a.start : range.start;
      const end = a.end < range.end ? a.end : range.end;
      if (start > end) continue;
      const overlap = BigInt(diffDays(start, end) + 1);
      const span = BigInt(diffDays(a.start, a.end) + 1);
      cut += (BigInt(a.cutMinor) * overlap) / span;
    }
  }
  if (cut === 0n) return budget;
  const floor = budget.amountMinor / 10n;
  const next = budget.amountMinor - cut;
  return { ...budget, amountMinor: next < floor ? floor : next };
}
