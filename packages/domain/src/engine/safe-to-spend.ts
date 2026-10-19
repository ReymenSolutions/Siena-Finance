import type { BudgetUsage } from '../budgets/engine';
import type { Account } from '../ledger/model';
import { occurrenceAmountMinor } from '../recurring/engine';
import type { PendingOccurrence } from '../recurring/engine';
import type { LocalDate } from '../shared/dates';
import { diffDays, endOfMonth, endOfWeek, fortnightRange } from '../shared/dates';
import type { AccountId } from '../shared/ids';
import type { FxTable } from './fx';
import { toBase } from './fx';
import type { AccountValuation } from './networth';
import { calculateLiquidCash } from './networth';

export interface SafeToSpendLine {
  readonly label: string;
  readonly amountMinor: bigint;
  readonly date?: LocalDate;
}

/** Fully explainable result (spec §11, §12). All amounts in base currency. */
export interface SafeToSpend {
  readonly periodEnd: LocalDate;
  readonly daysLeftInMonth: number;
  readonly liquidCashMinor: bigint;
  readonly upcomingPaymentsMinor: bigint;
  readonly scheduledSavingsMinor: bigint;
  readonly creditCardDebtMinor: bigint;
  readonly protectedReserveMinor: bigint;
  readonly protectedCashMinor: bigint;
  readonly cashCapacityMinor: bigint;
  /** Remaining GLOBAL budget for the current period, if one exists. */
  readonly budgetCapacityMinor: bigint | null;
  readonly budgetName: string | null;
  readonly monthMinor: bigint;
  readonly fortnightMinor: bigint;
  readonly weekMinor: bigint;
  readonly todayMinor: bigint;
  readonly paymentLines: readonly SafeToSpendLine[];
  readonly savingsLines: readonly SafeToSpendLine[];
  /** Commitments ignored because their currency has no exchange rate. */
  readonly unconvertedCount: number;
}

export interface SafeToSpendInput {
  readonly today: LocalDate;
  readonly valuations: readonly AccountValuation[];
  readonly pending: readonly PendingOccurrence[];
  readonly globalBudget: BudgetUsage | null;
  readonly protectedReserveMinor: bigint;
  readonly fx: FxTable;
}

const max0 = (v: bigint) => (v > 0n ? v : 0n);

/**
 * Disponible para gastar. Conservative by design: future income is not added,
 * card balances are treated as owed, and investments are never included (§13).
 *
 *   LiquidCash    = Σ liquid account balances
 *   ProtectedCash = pending recurring payments until month end (from liquid accounts)
 *                 + scheduled transfers to savings/investment accounts
 *                 + outstanding credit card balances
 *                 + protected reserve
 *   Month         = max(0, min(LiquidCash − ProtectedCash, remaining global budget))
 *   Today/Week/Fortnight = Month spread evenly over the remaining days of the month.
 */
export function calculateSafeToSpend(input: SafeToSpendInput): SafeToSpend {
  const { today, valuations, fx } = input;
  const periodEnd = endOfMonth(today);
  const accounts = new Map<AccountId, Account>(valuations.map((v) => [v.account.id, v.account]));
  const isLiquid = (id: AccountId | null) => (id ? accounts.get(id)?.includeInLiquidity === true : false);

  const { liquidMinor } = calculateLiquidCash(valuations);
  let unconvertedCount = 0;

  const paymentLines: SafeToSpendLine[] = [];
  const savingsLines: SafeToSpendLine[] = [];
  for (const occ of input.pending) {
    if (occ.date > periodEnd) continue;
    const rule = occ.rule;
    if (!isLiquid(rule.accountId)) continue;
    const base = toBase(fx, occurrenceAmountMinor(rule, occ.date), rule.currency);
    if (base === null) {
      unconvertedCount++;
      continue;
    }
    if (rule.type === 'EXPENSE') {
      paymentLines.push({ label: rule.name, amountMinor: base, date: occ.date });
    } else if (rule.type === 'TRANSFER' && rule.destinationAccountId && !isLiquid(rule.destinationAccountId)) {
      // Card payments are already covered by the outstanding card balance below.
      if (accounts.get(rule.destinationAccountId)?.type === 'CREDIT_CARD') continue;
      savingsLines.push({ label: rule.name, amountMinor: base, date: occ.date });
    }
  }

  let cardDebt = 0n;
  for (const v of valuations) {
    if (v.account.type !== 'CREDIT_CARD' || v.account.archivedAt !== null || v.account.deletedAt !== null) continue;
    if (v.baseTotalMinor === null) {
      unconvertedCount++;
      continue;
    }
    if (v.baseTotalMinor < 0n) cardDebt += -v.baseTotalMinor;
  }

  const upcoming = paymentLines.reduce((s, l) => s + l.amountMinor, 0n);
  const savings = savingsLines.reduce((s, l) => s + l.amountMinor, 0n);
  const reserve = max0(input.protectedReserveMinor);
  const protectedCash = upcoming + savings + cardDebt + reserve;
  const cashCapacity = liquidMinor - protectedCash;
  const budgetCapacity = input.globalBudget ? input.globalBudget.remainingMinor : null;
  const month = max0(budgetCapacity === null ? cashCapacity : cashCapacity < budgetCapacity ? cashCapacity : budgetCapacity);

  const daysLeft = diffDays(today, periodEnd) + 1;
  const spread = (lastDay: LocalDate) => {
    const days = Math.min(diffDays(today, lastDay < periodEnd ? lastDay : periodEnd) + 1, daysLeft);
    return (month * BigInt(days)) / BigInt(daysLeft);
  };

  return {
    periodEnd,
    daysLeftInMonth: daysLeft,
    liquidCashMinor: liquidMinor,
    upcomingPaymentsMinor: upcoming,
    scheduledSavingsMinor: savings,
    creditCardDebtMinor: cardDebt,
    protectedReserveMinor: reserve,
    protectedCashMinor: protectedCash,
    cashCapacityMinor: cashCapacity,
    budgetCapacityMinor: budgetCapacity,
    budgetName: input.globalBudget?.budget.name ?? null,
    monthMinor: month,
    fortnightMinor: spread(fortnightRange(today).end),
    weekMinor: spread(endOfWeek(today)),
    todayMinor: spread(today),
    paymentLines,
    savingsLines,
    unconvertedCount,
  };
}
