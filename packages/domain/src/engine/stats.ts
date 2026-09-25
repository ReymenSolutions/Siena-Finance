import type { Category, Transaction } from '../ledger/model';
import type { DateRange, LocalDate } from '../shared/dates';
import { addDays, addMonths, diffDays, monthRange, previousRange, rangeLength } from '../shared/dates';
import { ratio } from '../shared/decimal';
import type { CategoryId } from '../shared/ids';

export function normalizeMerchant(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ');
}

export interface Breakdown {
  readonly key: string;
  readonly label: string;
  readonly amountMinor: bigint;
  readonly ratio: number | null;
  readonly count: number;
}

export interface PeriodSummary {
  readonly range: DateRange;
  readonly incomeMinor: bigint;
  /** Expenses net of refunds. Transfers and investment purchases are never expenses. */
  readonly expenseMinor: bigint;
  readonly netMinor: bigint;
  readonly byCategory: readonly Breakdown[];
  readonly byMerchant: readonly Breakdown[];
  /** Average spend per elapsed day in the range. */
  readonly dailyAverageMinor: bigint;
  readonly daily: readonly { date: LocalDate; expenseMinor: bigint }[];
  readonly previous: { readonly range: DateRange; readonly incomeMinor: bigint; readonly expenseMinor: bigint } | null;
  /** Change in expenses vs previous period (presentation only). */
  readonly expenseChangeRatio: number | null;
  readonly unconvertedCount: number;
}

function totals(transactions: readonly Transaction[], range: DateRange) {
  let income = 0n;
  let expense = 0n;
  let unconverted = 0;
  for (const tx of transactions) {
    if (tx.deletedAt !== null || tx.occurredOn < range.start || tx.occurredOn > range.end) continue;
    if (tx.type !== 'INCOME' && tx.type !== 'EXPENSE' && tx.type !== 'REFUND') continue;
    if (tx.baseAmountMinor === null) {
      unconverted++;
      continue;
    }
    if (tx.type === 'INCOME') income += tx.baseAmountMinor;
    else if (tx.type === 'EXPENSE') expense += tx.baseAmountMinor;
    else expense -= tx.baseAmountMinor;
  }
  return { income, expense, unconverted };
}

/** Top-level category for roll-ups. */
export function rootCategory(id: CategoryId | null, categories: ReadonlyMap<CategoryId, Category>): Category | null {
  let current = id ? categories.get(id) ?? null : null;
  let guard = 0;
  while (current?.parentId && guard++ < 10) current = categories.get(current.parentId) ?? current;
  return current;
}

export function calculatePeriodSummary(
  transactions: readonly Transaction[],
  categories: readonly Category[],
  range: DateRange,
  today: LocalDate,
  options: { compare?: boolean; rollUpCategories?: boolean } = {},
): PeriodSummary {
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const { income, expense, unconverted } = totals(transactions, range);
  const byCat = new Map<string, { label: string; amount: bigint; count: number }>();
  const byMerchant = new Map<string, { label: string; amount: bigint; count: number }>();
  const byDay = new Map<LocalDate, bigint>();

  for (const tx of transactions) {
    if (tx.deletedAt !== null || tx.occurredOn < range.start || tx.occurredOn > range.end) continue;
    if ((tx.type !== 'EXPENSE' && tx.type !== 'REFUND') || tx.baseAmountMinor === null) continue;
    const signed = tx.type === 'EXPENSE' ? tx.baseAmountMinor : -tx.baseAmountMinor;
    const cat = options.rollUpCategories === false ? (tx.categoryId ? categoryMap.get(tx.categoryId) ?? null : null) : rootCategory(tx.categoryId, categoryMap);
    const catKey = cat?.id ?? 'none';
    const c = byCat.get(catKey) ?? { label: cat ? cat.name : 'Sin categoría', amount: 0n, count: 0 };
    c.amount += signed;
    c.count++;
    byCat.set(catKey, c);
    if (tx.merchantName) {
      const key = normalizeMerchant(tx.merchantName);
      const m = byMerchant.get(key) ?? { label: tx.merchantName.trim(), amount: 0n, count: 0 };
      m.amount += signed;
      m.count++;
      byMerchant.set(key, m);
    }
    byDay.set(tx.occurredOn, (byDay.get(tx.occurredOn) ?? 0n) + signed);
  }

  const toBreakdown = (map: Map<string, { label: string; amount: bigint; count: number }>): Breakdown[] =>
    [...map]
      .map(([key, v]) => ({ key, label: v.label, amountMinor: v.amount, count: v.count, ratio: ratio(v.amount, expense) }))
      .filter((b) => b.amountMinor !== 0n)
      .sort((a, b) => (b.amountMinor > a.amountMinor ? 1 : b.amountMinor < a.amountMinor ? -1 : 0));

  const lastDay = today < range.end ? today : range.end;
  const elapsed = Math.max(1, Math.min(rangeLength(range), diffDays(range.start, lastDay) + 1));

  let previous: PeriodSummary['previous'] = null;
  let change: number | null = null;
  if (options.compare !== false) {
    const prevRange = previousRange(range);
    const p = totals(transactions, prevRange);
    previous = { range: prevRange, incomeMinor: p.income, expenseMinor: p.expense };
    change = ratio(expense - p.expense, p.expense);
  }

  return {
    range,
    incomeMinor: income,
    expenseMinor: expense,
    netMinor: income - expense,
    byCategory: toBreakdown(byCat),
    byMerchant: toBreakdown(byMerchant),
    dailyAverageMinor: expense / BigInt(elapsed),
    daily: [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, expenseMinor]) => ({ date, expenseMinor })),
    previous,
    expenseChangeRatio: change,
    unconvertedCount: unconverted,
  };
}

/** Income and expense for each of the last `months` months, oldest first (spec §43). */
export function monthlySeries(
  transactions: readonly Transaction[],
  today: LocalDate,
  months: number,
  filter: (tx: Transaction) => boolean = () => true,
): { month: LocalDate; incomeMinor: bigint; expenseMinor: bigint }[] {
  const result = [];
  for (let i = months - 1; i >= 0; i--) {
    const range = monthRange(addMonths(today, -i));
    const t = totals(transactions.filter(filter), range);
    result.push({ month: range.start, incomeMinor: t.income, expenseMinor: t.expense });
  }
  return result;
}

/**
 * Running total of expenses (net of refunds) day by day, for the chart
 * «Tendencia de gastos»: the range up to today and the whole previous range
 * of the same length, aligned by day number.
 */
export function cumulativeSpend(
  transactions: readonly Transaction[],
  range: DateRange,
  today: LocalDate,
): { current: bigint[]; previous: bigint[]; previousRange: DateRange } {
  const prev = previousRange(range);
  const run = (r: DateRange, until: LocalDate): bigint[] => {
    const byDay = new Map<LocalDate, bigint>();
    for (const tx of transactions) {
      if (tx.deletedAt !== null || tx.baseAmountMinor === null || tx.occurredOn < r.start || tx.occurredOn > until) continue;
      if (tx.type === 'EXPENSE') byDay.set(tx.occurredOn, (byDay.get(tx.occurredOn) ?? 0n) + tx.baseAmountMinor);
      else if (tx.type === 'REFUND') byDay.set(tx.occurredOn, (byDay.get(tx.occurredOn) ?? 0n) - tx.baseAmountMinor);
    }
    const out: bigint[] = [];
    let total = 0n;
    for (let i = 0; i <= diffDays(r.start, until); i++) {
      total += byDay.get(addDays(r.start, i)) ?? 0n;
      out.push(total);
    }
    return out;
  };
  const until = today < range.end ? today : range.end;
  return { current: until < range.start ? [] : run(range, until), previous: run(prev, prev.end), previousRange: prev };
}
