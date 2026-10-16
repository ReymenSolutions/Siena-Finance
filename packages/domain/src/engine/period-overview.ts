import type { BudgetUsage } from '../budgets/engine';
import type { InvestmentTransaction } from '../investments/model';
import type { Account, Transaction } from '../ledger/model';
import type { PendingOccurrence } from '../recurring/engine';
import type { DateRange, LocalDate } from '../shared/dates';
import { addDays, addMonths, diffDays, fortnightRange, monthRange, startOfMonth } from '../shared/dates';
import { ratio } from '../shared/decimal';
import type { AccountId } from '../shared/ids';
import type { FxTable } from './fx';
import { toBase } from './fx';
import type { AccountValuation } from './networth';
import { calculateLiquidCash } from './networth';
import type { SafeToSpend } from './safe-to-spend';
import type { PeriodSummary } from './stats';

export type PeriodStatus = 'past' | 'current' | 'future';

/**
 * Deterministic end-of-month estimate (spec: "Proyección"). Never presented as
 * certain: it only extends what is known (scheduled recurring movements) and
 * the variable spending pace so far.
 */
export interface PeriodProjection {
  /**
   * Liquid balance with everything already registered in the month (also
   * future-dated movements). Pending recurring items exclude registered ones,
   * so starting here counts each payment exactly once.
   */
  readonly registeredBalanceMinor: bigint;
  /** Recurring income still to arrive this month into liquid accounts. */
  readonly pendingIncomeMinor: bigint;
  /** Same figures Seguro para gastar protects, so both agree. */
  readonly pendingPaymentsMinor: bigint;
  readonly scheduledSavingsMinor: bigint;
  /** Average daily variable spending so far (non-recurring expenses − refunds). */
  readonly dailyVariableMinor: bigint;
  readonly remainingDays: number;
  readonly variableSpendMinor: bigint;
  readonly projectedEndMinor: bigint;
  /** Few days of data make the pace unreliable. */
  readonly lowConfidence: boolean;
  /** Global budget the current pace would exceed, if any. */
  readonly budgetOverrun: { readonly name: string; readonly on: LocalDate } | null;
}

/**
 * The home summary for one month (spec: Balance disponible, Seguro para
 * gastar, Proyección). All amounts in base currency.
 *
 *   Saldo anterior     = liquid money at the end of the previous month
 *   Balance disponible = liquid money at the end of this month (today, for
 *                        the current month, plus anything already dated in it)
 *   Ingresos / Gastos  = the period summary used everywhere else (gastos net of
 *                        refunds; transfers and investments are never gastos)
 *   Otros movimientos  = Balance − (Saldo anterior + Ingresos − Gastos): card
 *                        spending not paid yet, transfers to savings,
 *                        adjustments, opening balances. Shown, never hidden.
 *   Disponible %       = Balance ÷ (Saldo anterior + Ingresos), 0–100%
 *
 * Patrimonio neto is a separate figure (activos − pasivos) and is not mixed in.
 */
export interface PeriodOverview {
  readonly range: DateRange;
  readonly granularity: PeriodGranularity;
  readonly status: PeriodStatus;
  readonly baseCurrency: string;
  readonly openingMinor: bigint;
  readonly balanceMinor: bigint;
  readonly changeMinor: bigint;
  readonly incomeMinor: bigint;
  /** Spending of the period plus what was paid on loans (créditos: «Debo»), which leave your money like any expense. */
  readonly expenseMinor: bigint;
  /** The part of `expenseMinor` that went to paying loans. */
  readonly debtPaymentsMinor: bigint;
  readonly otherMinor: bigint;
  readonly availableRatio: number | null;
  /** Only for the current month: the future cannot be spent yet and the past is closed. */
  readonly safeToSpend: SafeToSpend | null;
  readonly projection: PeriodProjection | null;
  /**
   * Day-by-day liquid balance for the chart «Balance futuro»: registered
   * balance up to today (the whole month when it is past) and, for the
   * current month, the projection from today to month end. The last
   * projected point equals `projection.projectedEndMinor`.
   */
  readonly trajectory: readonly BalancePoint[];
  /** Movements or accounts left out for lack of an exchange rate. */
  readonly unconvertedCount: number;
  readonly earliestMonth: LocalDate;
  readonly latestMonth: LocalDate;
}

export interface BalancePoint {
  readonly date: LocalDate;
  /** Registered liquid balance at the end of the day; null after today. */
  readonly actualMinor: bigint | null;
  /** Projected balance; only from today on in the current month (today has both). */
  readonly projectedMinor: bigint | null;
}

/**
 * The home figures cover a calendar month, a fortnight (1–15, 16–end of month) or, for people paid on other days,
 * «CUSTOM»: from a chosen day (e.g. payday) up to today.
 */
export type PeriodGranularity = 'MONTH' | 'FORTNIGHT' | 'CUSTOM';

export function periodRange(granularity: PeriodGranularity, date: LocalDate, today?: LocalDate, customEnd?: LocalDate | null): DateRange {
  if (granularity === 'CUSTOM') {
    // «Hasta» is optional: without it the period runs up to today.
    const end = customEnd ?? (today && today > date ? today : date);
    return { start: date, end: end < date ? date : end };
  }
  return granularity === 'FORTNIGHT' ? fortnightRange(date) : monthRange(date);
}

export interface PeriodOverviewInput {
  /** Any day inside the period shown. */
  readonly month: LocalDate;
  readonly granularity?: PeriodGranularity;
  /** CUSTOM only: the last day (default: today). */
  readonly customEnd?: LocalDate | null;
  readonly today: LocalDate;
  readonly fx: FxTable;
  readonly accounts: readonly Account[];
  readonly transactions: readonly Transaction[];
  readonly investmentTransactions: readonly InvestmentTransaction[];
  /** Liquid-cash valuation of accounts as of a date (the finance service's own valuation). */
  readonly valuationsAsOf: (asOf: LocalDate) => readonly AccountValuation[];
  readonly summary: PeriodSummary;
  readonly safeToSpend: SafeToSpend;
  readonly pending: readonly PendingOccurrence[];
  readonly globalBudget: BudgetUsage | null;
}

/** First month with data (first movement or first account) and the month after today. */
export function periodBounds(accounts: readonly Account[], transactions: readonly Transaction[], today: LocalDate): { earliest: LocalDate; latest: LocalDate } {
  let earliest = startOfMonth(today);
  for (const t of transactions) if (t.deletedAt === null && t.occurredOn < earliest) earliest = startOfMonth(t.occurredOn);
  for (const a of accounts) {
    const created = startOfMonth(a.createdAt.slice(0, 10) as LocalDate);
    if (created < earliest) earliest = created;
  }
  return { earliest, latest: startOfMonth(addMonths(today, 1)) };
}

export function calculatePeriodOverview(input: PeriodOverviewInput): PeriodOverview {
  const granularity = input.granularity ?? 'MONTH';
  const range = periodRange(granularity, input.month, input.today, input.customEnd);
  const current = periodRange(granularity, input.today, input.today);
  const status: PeriodStatus = range.end < current.start ? 'past' : range.start > current.end ? 'future' : 'current';
  const liquid = (asOf: LocalDate) => calculateLiquidCash(input.valuationsAsOf(asOf)).liquidMinor;

  const openingMinor = liquid(addDays(range.start, -1));
  const balanceMinor = liquid(range.end);
  const incomeMinor = input.summary.incomeMinor;
  const debtPaymentsMinor = loanPayments(input, range);
  const expenseMinor = input.summary.expenseMinor + debtPaymentsMinor;
  const base = openingMinor + incomeMinor;
  const available = base > 0n ? ratio(balanceMinor > 0n ? balanceMinor : 0n, base) : null;
  const unconvertedValuations = input.valuationsAsOf(range.end).filter((v) => v.account.includeInLiquidity && v.baseTotalMinor === null).length;
  const bounds = periodBounds(input.accounts, input.transactions, input.today);

  // The projection is a month-end estimate (payments and savings are planned by month): not shown by fortnight.
  const projection = status === 'current' && granularity === 'MONTH' ? project(input, range, balanceMinor) : null;

  return {
    range,
    granularity,
    status,
    baseCurrency: input.fx.baseCurrency,
    openingMinor,
    balanceMinor,
    changeMinor: balanceMinor - openingMinor,
    incomeMinor,
    expenseMinor,
    debtPaymentsMinor,
    otherMinor: balanceMinor - (openingMinor + incomeMinor - expenseMinor),
    availableRatio: available === null ? null : Math.min(1, Math.max(0, available)),
    safeToSpend: status === 'current' ? input.safeToSpend : null,
    projection,
    trajectory: status === 'future' ? [] : trajectory(input, range, liquid, projection),
    unconvertedCount: input.summary.unconvertedCount + unconvertedValuations,
    earliestMonth: bounds.earliest,
    latestMonth: bounds.latest,
  };
}

/** A transfer into a loan account («Debo», e.g. the car loan taken out of payroll) from one that is not a loan. */
function isLoanPayment(tx: Transaction, loans: ReadonlySet<AccountId>): boolean {
  return tx.deletedAt === null && tx.type === 'TRANSFER' && !!tx.destinationAccountId && loans.has(tx.destinationAccountId) && !loans.has(tx.accountId);
}

const loanIds = (accounts: readonly Account[]) => new Set<AccountId>(accounts.filter((a) => a.purpose === 'LOAN').map((a) => a.id));

/** Payments on loans in the range, in base currency. */
function loanPayments(input: PeriodOverviewInput, range: DateRange): bigint {
  const loans = loanIds(input.accounts);
  let total = 0n;
  for (const tx of input.transactions) {
    if (!isLoanPayment(tx, loans) || tx.occurredOn < range.start || tx.occurredOn > range.end) continue;
    total += tx.baseAmountMinor ?? toBase(input.fx, tx.amountMinor, tx.currency, tx.occurredOn) ?? 0n;
  }
  return total;
}

/**
 * The movements behind «Ingresos» or «Gastos» of a period, newest first: the same ones the figure adds up (income;
 * expenses, refunds and payments on loans), so the breakdown always matches the number above it.
 */
export function periodMovements(kind: 'income' | 'expense', transactions: readonly Transaction[], accounts: readonly Account[], range: DateRange): Transaction[] {
  const loans = loanIds(accounts);
  return transactions
    .filter((tx) => {
      if (tx.deletedAt !== null || tx.occurredOn < range.start || tx.occurredOn > range.end) return false;
      return kind === 'income' ? tx.type === 'INCOME' : tx.type === 'EXPENSE' || tx.type === 'REFUND' || isLoanPayment(tx, loans);
    })
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.occurredAt.localeCompare(a.occurredAt));
}

function project(input: PeriodOverviewInput, range: DateRange, registeredBalanceMinor: bigint): PeriodProjection {
  const { today, fx } = input;
  const liquidIds = new Set<AccountId>(input.accounts.filter((a) => a.includeInLiquidity && a.deletedAt === null && a.archivedAt === null).map((a) => a.id));

  let pendingIncome = 0n;
  for (const occ of input.pending) {
    if (occ.date <= today || occ.date > range.end || occ.rule.type !== 'INCOME' || !liquidIds.has(occ.rule.accountId)) continue;
    pendingIncome += toBase(fx, occ.rule.amountMinor, occ.rule.currency) ?? 0n;
  }

  let variable = 0n;
  for (const tx of input.transactions) {
    if (tx.deletedAt !== null || tx.recurringRuleId !== null || tx.baseAmountMinor === null) continue;
    if (tx.occurredOn < range.start || tx.occurredOn > today) continue;
    if (tx.type === 'EXPENSE') variable += tx.baseAmountMinor;
    else if (tx.type === 'REFUND') variable -= tx.baseAmountMinor;
  }
  const elapsed = diffDays(range.start, today) + 1;
  const daily = variable > 0n ? variable / BigInt(elapsed) : 0n;
  const remainingDays = diffDays(today, range.end);
  const variableSpend = daily * BigInt(remainingDays);
  const sts = input.safeToSpend;
  const overrun = input.globalBudget?.projectedOverrunOn;

  return {
    registeredBalanceMinor,
    pendingIncomeMinor: pendingIncome,
    pendingPaymentsMinor: sts.upcomingPaymentsMinor,
    scheduledSavingsMinor: sts.scheduledSavingsMinor,
    dailyVariableMinor: daily,
    remainingDays,
    variableSpendMinor: variableSpend,
    projectedEndMinor: registeredBalanceMinor + pendingIncome - sts.upcomingPaymentsMinor - sts.scheduledSavingsMinor - variableSpend,
    lowConfidence: elapsed < 5,
    budgetOverrun: overrun && input.globalBudget ? { name: input.globalBudget.budget.name, on: overrun } : null,
  };
}

function trajectory(
  input: PeriodOverviewInput,
  range: DateRange,
  liquid: (asOf: LocalDate) => bigint,
  projection: PeriodProjection | null,
): BalancePoint[] {
  const { today } = input;
  const lastActual = today < range.end ? today : range.end;
  const points: BalancePoint[] = [];
  for (let d = range.start; d <= lastActual; d = addDays(d, 1)) {
    points.push({ date: d, actualMinor: liquid(d), projectedMinor: null });
  }
  if (!projection || points.length === 0) return points;

  // Same terms as `project`, placed on their dates: registered future-dated
  // movements, pending recurring income and payments (overdue ones land
  // tomorrow) and the daily variable pace.
  const liquidIds = new Set<AccountId>(input.accounts.filter((a) => a.includeInLiquidity && a.deletedAt === null && a.archivedAt === null).map((a) => a.id));
  const tomorrow = addDays(today, 1);
  const byDay = new Map<LocalDate, bigint>();
  const add = (date: LocalDate, v: bigint) => byDay.set(date, (byDay.get(date) ?? 0n) + v);
  for (const occ of input.pending) {
    if (occ.date <= today || occ.date > range.end || occ.rule.type !== 'INCOME' || !liquidIds.has(occ.rule.accountId)) continue;
    add(occ.date, toBase(input.fx, occ.rule.amountMinor, occ.rule.currency) ?? 0n);
  }
  for (const line of [...input.safeToSpend.paymentLines, ...input.safeToSpend.savingsLines]) {
    add(line.date && line.date > today ? line.date : tomorrow, -line.amountMinor);
  }

  const lastPoint = points[points.length - 1]!;
  // On the last day of the month nothing is left to place: overdue items still count.
  points[points.length - 1] = { ...lastPoint, projectedMinor: today >= range.end ? projection.projectedEndMinor : lastPoint.actualMinor };
  let running = lastPoint.actualMinor ?? 0n;
  let previousLiquid = running;
  for (let d = tomorrow; d <= range.end; d = addDays(d, 1)) {
    const registered = liquid(d);
    running += registered - previousLiquid + (byDay.get(d) ?? 0n) - projection.dailyVariableMinor;
    previousLiquid = registered;
    points.push({ date: d, actualMinor: null, projectedMinor: running });
  }
  return points;
}
