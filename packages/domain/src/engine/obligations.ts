import type { Account, Transaction } from '../ledger/model';
import type { LocalDate } from '../shared/dates';
import { addMonths, daysInMonth, diffDays, makeLocalDate, parts } from '../shared/dates';
import { ratio } from '../shared/decimal';
import { balanceDelta } from './balances';
import type { FxTable } from './fx';
import { toBase } from './fx';

/**
 * «Me deben», «Debo» and «Metas» (Alpha 0.3). Pure summaries over accounts
 * with a purpose; the money itself moves as ordinary transfers, so these
 * figures always agree with balances and net worth.
 */

interface Flows {
  /** Money that increased the balance: transfers in, increases, opening balance > 0. */
  readonly inMinor: bigint;
  /** Money that decreased it: transfers out, decreases, opening balance < 0. */
  readonly outMinor: bigint;
  /** Of `outMinor` / `inMinor`: the part from adjustments (forgiven, interest…). */
  readonly adjustedDownMinor: bigint;
  readonly adjustedUpMinor: bigint;
  readonly balanceMinor: bigint;
  readonly lastOn: LocalDate | null;
  readonly movements: number;
}

function flows(account: Account, transactions: readonly Transaction[]): Flows {
  let inMinor = account.openingBalanceMinor > 0n ? account.openingBalanceMinor : 0n;
  let outMinor = account.openingBalanceMinor < 0n ? -account.openingBalanceMinor : 0n;
  let adjustedDown = 0n;
  let adjustedUp = 0n;
  let balance = account.openingBalanceMinor;
  let lastOn: LocalDate | null = null;
  let movements = 0;
  for (const tx of transactions) {
    const delta = balanceDelta(tx, account.id);
    if (delta === 0n) continue;
    balance += delta;
    movements++;
    if (!lastOn || tx.occurredOn > lastOn) lastOn = tx.occurredOn;
    if (delta > 0n) {
      inMinor += delta;
      if (tx.type === 'ADJUSTMENT') adjustedUp += delta;
    } else {
      outMinor += -delta;
      if (tx.type === 'ADJUSTMENT') adjustedDown += -delta;
    }
  }
  return { inMinor, outMinor, adjustedDownMinor: adjustedDown, adjustedUpMinor: adjustedUp, balanceMinor: balance, lastOn, movements };
}

const active = (a: Account) => a.deletedAt === null;

export interface ReceivableSummary {
  readonly account: Account;
  /** What they still owe you (0 when settled; negative if they overpaid). */
  readonly owedMinor: bigint;
  readonly baseOwedMinor: bigint | null;
  /** Everything they have owed you: money lent plus debts added without moving money. */
  readonly lentMinor: bigint;
  /** Paid back to you (transfers out of the receivable). */
  readonly repaidMinor: bigint;
  /** Written off («Condonar»). */
  readonly forgivenMinor: bigint;
  readonly lastOn: LocalDate | null;
  readonly dueOn: LocalDate | null;
  readonly overdue: boolean;
  readonly settled: boolean;
}

export function summarizeReceivables(accounts: readonly Account[], transactions: readonly Transaction[], fx: FxTable, today: LocalDate): ReceivableSummary[] {
  return accounts
    .filter((a) => active(a) && a.purpose === 'RECEIVABLE')
    .map((account) => {
      const f = flows(account, transactions);
      const settled = f.balanceMinor <= 0n;
      return {
        account,
        owedMinor: f.balanceMinor,
        baseOwedMinor: toBase(fx, f.balanceMinor, account.currency),
        lentMinor: f.inMinor,
        repaidMinor: f.outMinor - f.adjustedDownMinor,
        forgivenMinor: f.adjustedDownMinor,
        lastOn: f.lastOn,
        dueOn: account.dueOn,
        overdue: !settled && account.dueOn !== null && account.dueOn < today,
        settled,
      };
    })
    .sort((a, b) => Number(a.settled) - Number(b.settled) || Number(b.owedMinor - a.owedMinor));
}

/** Next date with day-of-month `day` on or after `from` (clamped to short months). */
export function nextMonthlyDate(day: number, from: LocalDate): LocalDate {
  const { year, month } = parts(from);
  const here = makeLocalDate(year, month, Math.min(day, daysInMonth(year, month)));
  if (here >= from) return here;
  const next = parts(addMonths(makeLocalDate(year, month, 1), 1));
  return makeLocalDate(next.year, next.month, Math.min(day, daysInMonth(next.year, next.month)));
}

export interface LoanSummary {
  readonly account: Account;
  /** Still owed, positive (0 when paid off). */
  readonly owedMinor: bigint;
  readonly baseOwedMinor: bigint | null;
  /** Original amount: the one you entered, or everything that was ever owed. */
  readonly originalMinor: bigint;
  /** Paid so far (transfers into the loan). */
  readonly paidMinor: bigint;
  /** Interest, charges or increases added later. */
  readonly chargesMinor: bigint;
  readonly progress: number | null;
  readonly installmentMinor: bigint | null;
  /** Payments left at the regular amount (rounded up). */
  readonly paymentsLeft: number | null;
  readonly nextPaymentOn: LocalDate | null;
  readonly endsOn: LocalDate | null;
  readonly paidOff: boolean;
}

export function summarizeLoans(accounts: readonly Account[], transactions: readonly Transaction[], fx: FxTable, today: LocalDate): LoanSummary[] {
  return accounts
    .filter((a) => active(a) && a.purpose === 'LOAN')
    .map((account) => {
      const f = flows(account, transactions);
      const owed = f.balanceMinor < 0n ? -f.balanceMinor : 0n;
      // Money into the loan pays it down; money out of it (and increases of debt) are charges.
      const paid = f.inMinor - f.adjustedUpMinor - (account.openingBalanceMinor > 0n ? account.openingBalanceMinor : 0n);
      const everOwed = f.outMinor;
      const original = account.targetMinor ?? everOwed;
      const charges = everOwed > original ? everOwed - original : 0n;
      const installment = account.installmentMinor;
      const paidOff = owed === 0n;
      return {
        account,
        owedMinor: owed,
        baseOwedMinor: toBase(fx, owed, account.currency),
        originalMinor: original,
        paidMinor: paid > 0n ? paid : 0n,
        chargesMinor: charges,
        progress: original > 0n ? Math.min(1, Math.max(0, ratio(original + charges - owed, original + charges) ?? 0)) : null,
        installmentMinor: installment,
        paymentsLeft: installment && installment > 0n && owed > 0n ? Number((owed + installment - 1n) / installment) : null,
        nextPaymentOn: !paidOff && account.paymentDueDay ? nextMonthlyDate(account.paymentDueDay, today) : null,
        endsOn: account.dueOn,
        paidOff,
      };
    })
    .sort((a, b) => Number(a.paidOff) - Number(b.paidOff) || Number(b.owedMinor - a.owedMinor));
}

export interface GoalSummary {
  readonly account: Account;
  /** What counts toward it: its own balance plus the accounts switched on for it. */
  readonly savedMinor: bigint;
  /** Money moved into the goal itself. */
  readonly ownMinor: bigint;
  /** Accounts that count toward the goal, with their balance today (never below zero). */
  readonly linked: readonly { readonly account: Account; readonly balanceMinor: bigint }[];
  readonly targetMinor: bigint | null;
  readonly remainingMinor: bigint | null;
  readonly progress: number | null;
  readonly dueOn: LocalDate | null;
  /** Months left until `dueOn`, counting the current one (≥ 1), when there is a date. */
  readonly monthsLeft: number | null;
  /** Monthly contribution needed to arrive on time. */
  readonly monthlyNeededMinor: bigint | null;
  readonly reached: boolean;
  readonly late: boolean;
}

export function summarizeGoals(accounts: readonly Account[], transactions: readonly Transaction[], today: LocalDate): GoalSummary[] {
  return accounts
    .filter((a) => active(a) && a.purpose === 'GOAL')
    .map((account) => {
      const own = flows(account, transactions).balanceMinor;
      const linked = (account.goalAccountIds ?? [])
        .map((id) => accounts.find((a) => a.id === id))
        .filter((a): a is Account => !!a && active(a) && a.currency === account.currency)
        .map((a) => {
          const balance = flows(a, transactions).balanceMinor;
          return { account: a, balanceMinor: balance > 0n ? balance : 0n };
        });
      const saved = linked.reduce((sum, l) => sum + l.balanceMinor, own);
      const target = account.targetMinor;
      const remaining = target !== null ? (target > saved ? target - saved : 0n) : null;
      const reached = target !== null && saved >= target;
      let monthsLeft: number | null = null;
      if (account.dueOn) {
        const a = parts(today);
        const b = parts(account.dueOn);
        monthsLeft = Math.max(1, (b.year - a.year) * 12 + (b.month - a.month) + 1);
      }
      return {
        account,
        savedMinor: saved,
        ownMinor: own,
        linked,
        targetMinor: target,
        remainingMinor: remaining,
        progress: target !== null && target > 0n ? Math.min(1, Math.max(0, ratio(saved, target) ?? 0)) : null,
        dueOn: account.dueOn,
        monthsLeft,
        monthlyNeededMinor: remaining !== null && remaining > 0n && monthsLeft !== null ? (remaining + BigInt(monthsLeft) - 1n) / BigInt(monthsLeft) : null,
        reached,
        late: !reached && account.dueOn !== null && diffDays(account.dueOn, today) > 0,
      };
    })
    .sort((a, b) => Number(a.reached) - Number(b.reached) || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999'));
}

/**
 * Interest a loan accrues over `days` on what is owed: the Mexican convention
 * of an annual rate over a 360-day year, plus IVA (16%) on the interest when
 * the loan charges it. Rounded half up to the currency's minor unit.
 */
export function loanInterestMinor(owedMinor: bigint, account: Pick<Account, 'interestRateBps' | 'interestVat'> & { readonly interestVatBps?: number | null }, days: number): bigint {
  if (!account.interestRateBps || owedMinor <= 0n || days <= 0) return 0n;
  const vat = account.interestVat ? BigInt(account.interestVatBps ?? 1600) : 0n;
  const num = owedMinor * BigInt(account.interestRateBps) * BigInt(days) * (10_000n + vat);
  const den = 10_000n * 360n * 10_000n;
  return (num + den / 2n) / den;
}
