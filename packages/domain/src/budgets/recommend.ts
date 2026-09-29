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
  /**
   * Without a recurring income, which month to plan with: AUTO picks the
   * lowest when income varies a lot (a month like that will come again),
   * otherwise the average.
   */
  readonly incomeBasis: IncomeBasis;
  /** Categories that are business costs (supplies, gas…): subtracted from sales, not personal spending. */
  readonly businessCategoryIds: readonly string[];
}

export type IncomeBasis = 'AUTO' | 'LOWEST' | 'MEDIAN' | 'AVERAGE';

export const DEFAULT_BUDGET_PLAN: BudgetPlanPrefs = { mode: 'FULL', savingsBps: 1000, excluded: [], incomeBasis: 'AUTO', businessCategoryIds: [] };

export function normalizeBudgetPlan(raw: Partial<BudgetPlanPrefs> | null | undefined): BudgetPlanPrefs {
  const bps = Number(raw?.savingsBps);
  return {
    mode: raw?.mode === 'INCOME_ONLY' ? 'INCOME_ONLY' : 'FULL',
    savingsBps: Number.isFinite(bps) ? Math.min(9000, Math.max(0, Math.round(bps))) : DEFAULT_BUDGET_PLAN.savingsBps,
    excluded: Array.isArray(raw?.excluded) ? raw.excluded.filter((k): k is string => typeof k === 'string').slice(0, 200) : [],
    incomeBasis: raw?.incomeBasis === 'LOWEST' || raw?.incomeBasis === 'MEDIAN' || raw?.incomeBasis === 'AVERAGE' ? raw.incomeBasis : 'AUTO',
    businessCategoryIds: Array.isArray(raw?.businessCategoryIds) ? raw.businessCategoryIds.filter((k): k is string => typeof k === 'string').slice(0, 50) : [],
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
  /** What is planned with: income minus business costs, per month. */
  readonly incomeMinor: bigint;
  /** Income before business costs (sales). */
  readonly grossIncomeMinor: bigint;
  /** Business costs a month (average), subtracted from income. */
  readonly businessMinor: bigint;
  /** Month by month (income − business costs), oldest first, for complete months. */
  readonly incomeMonths: readonly { readonly month: LocalDate; readonly netMinor: bigint }[];
  /** Income changes a lot from month to month. */
  readonly variableIncome: boolean;
  /** The basis actually used (AUTO resolved). */
  readonly basis: Exclude<IncomeBasis, 'AUTO'> | 'RECURRING';
  /** How often money comes in, so the budget matches it. */
  readonly suggestedPeriod: 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';
  /** Savings to suggest: more when income varies (a cushion for slow months). */
  readonly suggestedSavingsBps: number;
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

  // What comes in: recurring income, else what recent complete months brought (minus business costs).
  const monthStart = startOfMonth(today);
  const firstMovement = transactions.reduce<LocalDate | null>((m, t) => (t.deletedAt === null && (m === null || t.occurredOn < m) ? t.occurredOn : m), null);
  let months = 0;
  while (months < 6 && firstMovement !== null && firstMovement < addMonths(monthStart, -months)) months++;
  const from = addMonths(monthStart, -months);
  const inWindow = (t: Transaction) => t.deletedAt === null && t.occurredOn >= from && t.occurredOn < monthStart;
  const txBase = (t: Transaction) => t.baseAmountMinor ?? toBase(fx, t.amountMinor, t.currency, t.occurredOn) ?? toBase(fx, t.amountMinor, t.currency) ?? 0n;

  const top = (id: CategoryId | null): CategoryId | null => {
    let c = id ? categories.find((x) => x.id === id) : undefined;
    while (c?.parentId) c = categories.find((x) => x.id === c!.parentId) ?? undefined;
    return c ? c.id : null;
  };
  const business = new Set(plan.businessCategoryIds);
  const isBusiness = (t: Transaction) => business.size > 0 && t.categoryId !== null && (business.has(t.categoryId) || business.has(top(t.categoryId) ?? ''));

  // Month by month: sales (income) and business costs.
  const monthKeys = Array.from({ length: months }, (_, i) => addMonths(from, i));
  const perMonth = new Map(monthKeys.map((m) => [m, { income: 0n, business: 0n, incomeDays: new Set<string>() }]));
  for (const t of transactions) {
    if (!inWindow(t)) continue;
    const bucket = perMonth.get(startOfMonth(t.occurredOn));
    if (!bucket) continue;
    if (t.type === 'INCOME') {
      bucket.income += txBase(t);
      bucket.incomeDays.add(t.occurredOn);
    } else if ((t.type === 'EXPENSE' || t.type === 'REFUND') && isBusiness(t)) {
      bucket.business += t.type === 'EXPENSE' ? txBase(t) : -txBase(t);
    }
  }
  // The month recording started in is partial: it would look like a bad month.
  const complete = monthKeys.filter((m, i) => !(i === 0 && monthKeys.length > 1 && firstMovement !== null && firstMovement > m));
  const incomeMonths = complete.map((m) => ({ month: m, netMinor: perMonth.get(m)!.income - perMonth.get(m)!.business }));
  const businessMinor = complete.length > 0 ? complete.reduce((s, m) => s + perMonth.get(m)!.business, 0n) / BigInt(complete.length) : 0n;
  const nets = incomeMonths.map((m) => m.netMinor).sort((a, b) => Number(a - b));
  const average = nets.length > 0 ? nets.reduce((s, n) => s + n, 0n) / BigInt(nets.length) : 0n;
  const variableIncome = nets.length >= 2 && average > 0n && (nets[nets.length - 1]! - nets[0]!) * 10n > average * 3n;

  const incomeRules = rules.filter((r) => r.type === 'INCOME');
  const recurringIncome = incomeRules.reduce((s, r) => s + (base(monthlyAmount(r), r.currency) ?? 0n), 0n);
  let incomeMinor: bigint;
  let grossIncomeMinor: bigint;
  let basis: BudgetRecommendation['basis'];
  let incomeSource: BudgetRecommendation['incomeSource'];
  if (recurringIncome > 0n) {
    grossIncomeMinor = recurringIncome;
    incomeMinor = recurringIncome - businessMinor;
    basis = 'RECURRING';
    incomeSource = 'RECURRING';
  } else {
    const chosen = plan.incomeBasis === 'AUTO' ? (variableIncome ? 'LOWEST' : 'AVERAGE') : plan.incomeBasis;
    basis = chosen;
    const net = nets.length === 0 ? 0n : chosen === 'LOWEST' ? nets[0]! : chosen === 'MEDIAN' ? nets[Math.floor((nets.length - 1) / 2)]! : average;
    incomeMinor = net;
    grossIncomeMinor = net + businessMinor;
    incomeSource = incomeMinor > 0n ? 'HISTORY' : 'NONE';
  }
  if (incomeMinor < 0n) incomeMinor = 0n;

  // Money that comes in almost every day: plan by the week; payroll by the quincena.
  const daysPerMonth = complete.length > 0 ? complete.reduce((s, m) => s + perMonth.get(m)!.incomeDays.size, 0) / complete.length : 0;
  const suggestedPeriod: BudgetRecommendation['suggestedPeriod'] =
    recurringIncome > 0n
      ? incomeRules.some((r) => r.frequency === 'WEEKLY' || r.frequency === 'DAILY')
        ? 'WEEKLY'
        : incomeRules.some((r) => r.frequency === 'SEMI_MONTHLY')
          ? 'BIWEEKLY'
          : 'MONTHLY'
      : daysPerMonth >= 6
        ? 'WEEKLY'
        : daysPerMonth >= 2
          ? 'BIWEEKLY'
          : 'MONTHLY';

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
  // Same complete months as income: a partial first month would lower every average.
  const spendFrom = complete[0] ?? monthStart;
  const byCategory = new Map<CategoryId | null, bigint>();
  if (complete.length > 0) {
    for (const t of transactions) {
      if (!inWindow(t) || t.occurredOn < spendFrom || (t.type !== 'EXPENSE' && t.type !== 'REFUND')) continue;
      if (t.recurringRuleId && expenseRules.has(t.recurringRuleId)) continue;
      if (isBusiness(t)) continue;
      const k = top(t.categoryId);
      byCategory.set(k, (byCategory.get(k) ?? 0n) + (t.type === 'EXPENSE' ? txBase(t) : -txBase(t)));
    }
  }
  const averages = [...byCategory.entries()].map(([categoryId, total]) => ({ categoryId, averageMinor: total / BigInt(Math.max(1, complete.length)) })).filter((c) => c.averageMinor > 0n);
  const variableMinor = averages.reduce((s, c) => s + c.averageMinor, 0n);
  // It fits: each category keeps what it really needs (rounded up to $50). It does not: all shrink in proportion.
  const fits = variableMinor <= freeMinor;
  const categoriesAdvice = averages
    .map((c) => ({ ...c, suggestedMinor: fits ? roundUp(c.averageMinor, 5_000n) : roundDown(variableMinor > 0n ? (c.averageMinor * freeMinor) / variableMinor : 0n, 1_000n) }))
    .sort((a, b) => Number(b.averageMinor - a.averageMinor));

  return {
    plan,
    incomeMinor,
    grossIncomeMinor,
    businessMinor,
    incomeMonths,
    variableIncome,
    basis,
    suggestedPeriod,
    suggestedSavingsBps: variableIncome ? 1500 : 1000,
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
    monthsOfHistory: complete.length,
  };
}
