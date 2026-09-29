import type { FxTable } from '../engine/fx';
import { toBase } from '../engine/fx';
import { summarizeLoans } from '../engine/obligations';
import type { Account, Category, Transaction } from '../ledger/model';
import type { RecurringRule } from '../recurring/model';
import type { LocalDate } from '../shared/dates';
import { addMonths, startOfMonth } from '../shared/dates';
import type { CategoryId } from '../shared/ids';

/**
 * «Recomendar presupuesto»: from what comes in, what is already committed and
 * how much the person wants to save, how much is free to spend per day, week,
 * quincena and month, and a limit per category from what they really spend.
 */

/** FULL: income − commitments − savings. INCOME_ONLY: income − savings (no commitment subtracted). */
export type BudgetPlanMode = 'FULL' | 'INCOME_ONLY';

export interface BudgetPlanPrefs {
  readonly mode: BudgetPlanMode;
  /** Share of income to save: 1000 = 10%. */
  readonly savingsBps: number;
  /** Commitment keys left out (`loan:<accountId>`, `rule:<ruleId>`). */
  readonly excluded: readonly string[];
}

export const DEFAULT_BUDGET_PLAN: BudgetPlanPrefs = { mode: 'FULL', savingsBps: 1000, excluded: [] };

export function normalizeBudgetPlan(raw: Partial<BudgetPlanPrefs> | null | undefined): BudgetPlanPrefs {
  const bps = Number(raw?.savingsBps);
  return {
    mode: raw?.mode === 'INCOME_ONLY' ? 'INCOME_ONLY' : 'FULL',
    savingsBps: Number.isFinite(bps) ? Math.min(9000, Math.max(0, Math.round(bps))) : DEFAULT_BUDGET_PLAN.savingsBps,
    excluded: Array.isArray(raw?.excluded) ? raw.excluded.filter((k): k is string => typeof k === 'string').slice(0, 200) : [],
  };
}

export interface BudgetCommitment {
  readonly key: string;
  readonly label: string;
  readonly kind: 'LOAN' | 'SUBSCRIPTION' | 'RECURRING' | 'GOAL';
  readonly monthlyMinor: bigint;
  readonly included: boolean;
  /** Charged by itself (payroll deduction or direct debit): it may already be out of the income you receive. */
  readonly automatic: boolean;
}

export interface CategoryAdvice {
  readonly categoryId: CategoryId | null;
  /** Average spent a month in the months looked at. */
  readonly averageMinor: bigint;
  /** Suggested monthly limit. */
  readonly suggestedMinor: bigint;
}

export interface BudgetRecommendation {
  readonly plan: BudgetPlanPrefs;
  readonly incomeMinor: bigint;
  /** RECURRING: from your recurring income; HISTORY: average of recent months; NONE: nothing to go on. */
  readonly incomeSource: 'RECURRING' | 'HISTORY' | 'NONE';
  readonly commitments: readonly BudgetCommitment[];
  /** Subtracted (FULL mode, included ones). */
  readonly commitmentsMinor: bigint;
  readonly savingsMinor: bigint;
  /** Free to spend a month (never negative). */
  readonly freeMinor: bigint;
  /** Negative when income does not cover commitments and savings. */
  readonly shortfallMinor: bigint;
  readonly periods: { readonly dailyMinor: bigint; readonly weeklyMinor: bigint; readonly biweeklyMinor: bigint; readonly monthlyMinor: bigint };
  readonly categories: readonly CategoryAdvice[];
  /** Average variable spending a month (what the category advice is based on). */
  readonly variableMinor: bigint;
  /** Complete months of spending history used (0–3). */
  readonly monthsOfHistory: number;
}

/** A recurring amount as a monthly figure (a quincena counts twice). */
export function monthlyAmount(r: Pick<RecurringRule, 'amountMinor' | 'frequency' | 'interval'>): bigint {
  const n = BigInt(Math.max(1, r.interval));
  switch (r.frequency) {
    case 'SEMI_MONTHLY':
      return r.amountMinor * 2n;
    case 'WEEKLY':
      return (r.amountMinor * 52n) / (12n * n);
    case 'DAILY':
      return (r.amountMinor * 365n) / (12n * n);
    case 'YEARLY':
      return r.amountMinor / (12n * n);
    default:
      return r.amountMinor / n;
  }
}

const roundUp = (minor: bigint, step: bigint) => (minor <= 0n ? 0n : ((minor + step - 1n) / step) * step);
const roundDown = (minor: bigint, step: bigint) => (minor <= 0n ? 0n : (minor / step) * step);

export function recommendBudget(input: {
  readonly accounts: readonly Account[];
  readonly transactions: readonly Transaction[];
  readonly rules: readonly RecurringRule[];
  readonly categories: readonly Category[];
  readonly fx: FxTable;
  readonly today: LocalDate;
  readonly plan?: Partial<BudgetPlanPrefs> | null;
}): BudgetRecommendation {
  const { accounts, transactions, categories, fx, today } = input;
  const plan = normalizeBudgetPlan(input.plan);
  const excluded = new Set(plan.excluded);
  const base = (minor: bigint, currency: string) => toBase(fx, minor, currency) ?? null;
  const rules = input.rules.filter((r) => r.deletedAt === null && r.isActive && (r.endOn === null || r.endOn >= today));
  const account = (id: string | null) => (id ? accounts.find((a) => a.id === id && a.deletedAt === null) : undefined);

  // What comes in: recurring income, else the average of recent complete months.
  const monthStart = startOfMonth(today);
  const firstMovement = transactions.reduce<LocalDate | null>((m, t) => (t.deletedAt === null && (m === null || t.occurredOn < m) ? t.occurredOn : m), null);
  let months = 0;
  while (months < 3 && firstMovement !== null && firstMovement < addMonths(monthStart, -months)) months++;
  const from = addMonths(monthStart, -months);
  const inWindow = (t: Transaction) => t.deletedAt === null && t.occurredOn >= from && t.occurredOn < monthStart;
  const txBase = (t: Transaction) => t.baseAmountMinor ?? toBase(fx, t.amountMinor, t.currency, t.occurredOn) ?? toBase(fx, t.amountMinor, t.currency) ?? 0n;

  let incomeMinor = rules.filter((r) => r.type === 'INCOME').reduce((s, r) => s + (base(monthlyAmount(r), r.currency) ?? 0n), 0n);
  let incomeSource: BudgetRecommendation['incomeSource'] = incomeMinor > 0n ? 'RECURRING' : 'NONE';
  if (incomeMinor === 0n && months > 0) {
    const total = transactions.filter((t) => inWindow(t) && t.type === 'INCOME').reduce((s, t) => s + txBase(t), 0n);
    incomeMinor = total / BigInt(months);
    if (incomeMinor > 0n) incomeSource = 'HISTORY';
  }

  // What is already committed each month.
  const commitments: BudgetCommitment[] = [];
  const openLoans = summarizeLoans(accounts, transactions, fx, today).filter((l) => !l.paidOff);
  for (const l of openLoans) {
    const paying = rules.filter((r) => r.type === 'TRANSFER' && r.destinationAccountId === l.account.id);
    const monthly = paying.length > 0 ? paying.reduce((s, r) => s + (base(monthlyAmount(r), r.currency) ?? 0n), 0n) : l.account.installmentMinor ? (base(l.account.installmentMinor, l.account.currency) ?? 0n) : 0n;
    if (monthly <= 0n) continue;
    const key = `loan:${l.account.id}`;
    commitments.push({ key, label: l.account.name, kind: 'LOAN', monthlyMinor: monthly, included: !excluded.has(key), automatic: paying.some((r) => r.autoPost) });
  }
  for (const r of rules) {
    const key = `rule:${r.id}`;
    const monthly = base(monthlyAmount(r), r.currency);
    if (monthly === null || monthly <= 0n) continue;
    if (r.type === 'EXPENSE') {
      commitments.push({ key, label: r.name, kind: r.isSubscription ? 'SUBSCRIPTION' : 'RECURRING', monthlyMinor: monthly, included: !excluded.has(key), automatic: r.autoPost });
    } else if (r.type === 'TRANSFER' && account(r.destinationAccountId)?.purpose === 'GOAL') {
      commitments.push({ key, label: r.name, kind: 'GOAL', monthlyMinor: monthly, included: !excluded.has(key), automatic: r.autoPost });
    }
  }
  commitments.sort((a, b) => Number(b.monthlyMinor - a.monthlyMinor));
  const commitmentsMinor = plan.mode === 'FULL' ? commitments.filter((c) => c.included).reduce((s, c) => s + c.monthlyMinor, 0n) : 0n;

  const savingsMinor = (incomeMinor * BigInt(plan.savingsBps)) / 10_000n;
  const rawFree = incomeMinor - commitmentsMinor - savingsMinor;
  const freeMinor = rawFree > 0n ? rawFree : 0n;

  // Variable spending per top-level category (recurring expenses are commitments, not variable).
  const expenseRules = new Set(input.rules.filter((r) => r.type === 'EXPENSE').map((r) => r.id as string));
  const top = (id: CategoryId | null): CategoryId | null => {
    let c = id ? categories.find((x) => x.id === id) : undefined;
    while (c?.parentId) c = categories.find((x) => x.id === c!.parentId) ?? undefined;
    return c ? c.id : null;
  };
  const byCategory = new Map<CategoryId | null, bigint>();
  if (months > 0) {
    for (const t of transactions) {
      if (!inWindow(t) || (t.type !== 'EXPENSE' && t.type !== 'REFUND')) continue;
      if (t.recurringRuleId && expenseRules.has(t.recurringRuleId)) continue;
      const k = top(t.categoryId);
      byCategory.set(k, (byCategory.get(k) ?? 0n) + (t.type === 'EXPENSE' ? txBase(t) : -txBase(t)));
    }
  }
  const averages = [...byCategory.entries()].map(([categoryId, total]) => ({ categoryId, averageMinor: total / BigInt(Math.max(1, months)) })).filter((c) => c.averageMinor > 0n);
  const variableMinor = averages.reduce((s, c) => s + c.averageMinor, 0n);
  // It fits: each category keeps what it really needs (rounded up to $50). It does not: all shrink in proportion.
  const fits = variableMinor <= freeMinor;
  const categoriesAdvice = averages
    .map((c) => ({ ...c, suggestedMinor: fits ? roundUp(c.averageMinor, 5_000n) : roundDown(variableMinor > 0n ? (c.averageMinor * freeMinor) / variableMinor : 0n, 1_000n) }))
    .sort((a, b) => Number(b.averageMinor - a.averageMinor));

  return {
    plan,
    incomeMinor,
    incomeSource,
    commitments,
    commitmentsMinor,
    savingsMinor,
    freeMinor,
    shortfallMinor: rawFree < 0n ? rawFree : 0n,
    periods: {
      monthlyMinor: freeMinor,
      biweeklyMinor: freeMinor / 2n,
      weeklyMinor: (freeMinor * 12n) / 52n,
      dailyMinor: (freeMinor * 12n) / 365n,
    },
    categories: categoriesAdvice,
    variableMinor,
    monthsOfHistory: months,
  };
}
