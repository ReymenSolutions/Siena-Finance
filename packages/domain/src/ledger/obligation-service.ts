import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { calculateAccountBalance } from '../engine/balances';
import { creditCardStatements } from '../engine/credit-cards';
import { publishNotification } from '../notifications/service';
import type { LocalDate } from '../shared/dates';
import { addDays, addMonths, dayLabel, diffDays } from '../shared/dates';
import { DomainError } from '../shared/errors';
import { formatMinor, formatMoneyLabel, parseMoney } from '../shared/money';
import { amountField, localDateField, optionalText } from '../shared/schemas';
import { parseInput } from '../shared/validation';
import type { LedgerServiceDeps } from './deps';
import { recordAudit, touch } from './deps';
import type { Account, LendPeriod, Transaction } from './model';
import { LEND_PERIOD_LABELS } from './model';
import { TransactionService } from './transaction-service';

const changeInput = z.object({
  accountId: z.string(),
  amount: amountField,
  note: optionalText(500),
  occurredOn: localDateField.optional(),
});

/**
 * Changes to «Me deben» / «Debo» that move no money between your accounts:
 * someone now owes you for something you paid in cash earlier, interest added
 * to a loan, or a debt written off. Money that does move (lending, being paid
 * back, paying a loan) is a normal transfer.
 */
export class ObligationService {
  private readonly transactions: TransactionService;

  constructor(private readonly deps: LedgerServiceDeps) {
    this.transactions = new TransactionService(deps);
  }

  /**
   * Credit card reminders: when a card cuts (what to pay and until when), a
   * few days before the payment deadline and once it passes unpaid. Each is
   * sent once per statement (dedupe key), however often this runs.
   */
  async remindCards(ctx: AccessContext, today: LocalDate): Promise<number> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const accounts = (await repos.accounts.list()).filter((a) => a.type === 'CREDIT_CARD' && a.statementDay);
    if (accounts.length === 0) return 0;
    const statements = creditCardStatements(accounts, await repos.transactions.query({}), today, await repos.recurringRules.list());
    let sent = 0;
    for (const s of statements) {
      const pay = formatMoneyLabel(s.payToAvoidInterestMinor, s.account.currency);
      const base = { relatedEntityType: 'account', relatedEntityId: s.account.id } as const;
      let notice: { type: 'RECURRING_DUE' | 'PAYMENT_OVERDUE'; title: string; message: string; dedupeKey: string } | null = null;
      if (s.status === 'OVERDUE' && s.daysLeft >= -30) {
        notice = { type: 'PAYMENT_OVERDUE', title: `${s.account.name}: pago vencido`, message: `Venció el ${dayLabel(s.dueOn)}. Faltan ${pay} para cubrir tu corte; paga lo antes posible para limitar los intereses.`, dedupeKey: `card:${s.account.id}:${s.dueOn}:overdue` };
      } else if (s.status === 'DUE_SOON') {
        notice = { type: 'RECURRING_DUE', title: `${s.account.name}: paga ${s.daysLeft === 0 ? 'hoy' : s.daysLeft === 1 ? 'mañana' : `en ${s.daysLeft} días`}`, message: `Para no generar intereses paga ${pay} a más tardar el ${dayLabel(s.dueOn)}.`, dedupeKey: `card:${s.account.id}:${s.dueOn}:soon` };
      } else if (s.status === 'PENDING' && diffDays(s.statementOn, today) <= 3) {
        notice = { type: 'RECURRING_DUE', title: `${s.account.name}: nuevo corte`, message: `Tu pago para no generar intereses es de ${pay}, a más tardar el ${dayLabel(s.dueOn)}.`, dedupeKey: `card:${s.account.id}:${s.statementOn}:statement` };
      }
      if (!notice) continue;
      sent += (await publishNotification(this.deps, ctx, repos, { ...base, ...notice })).length;
    }
    return sent;
  }

  /**
   * Interest on loans you made to people (Me deben): every period (15 days or a month) since the loan date,
   * a share of what they still owe in capital is added to what they owe. Simple interest, never on the
   * interest itself; payments reduce the capital first. Each period is charged once however often this runs,
   * and past periods are caught up when the app was closed. Returns how many charges were made.
   */
  async accrueLendingInterest(ctx: AccessContext, today: LocalDate): Promise<number> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const accounts = (await repos.accounts.list()).filter((a) => a.deletedAt === null && a.archivedAt === null && a.purpose === 'RECEIVABLE' && a.lendRateBps && a.lendPeriod && a.lendStartOn);
    let charges = 0;
    for (const account of accounts) {
      const rate = BigInt(account.lendRateBps!);
      const period = account.lendPeriod!;
      let charged = account.lendPeriodsCharged;
      let interestTotal = account.lendInterestMinor;
      const [txs, inv] = await Promise.all([repos.transactions.query({ accountId: account.id }), repos.investmentTransactions.list()]);
      let owed = calculateAccountBalance(account, txs, inv);
      // A safety stop: months of catch-up at most, never an endless loop on a bad date.
      for (let guard = 0; guard < 120; guard++) {
        const boundary = lendBoundary(account.lendStartOn!, period, charged + 1);
        if (boundary > today) break;
        const capital = owed - interestTotal;
        charged += 1;
        // Another device charged this period first (its adjustment arrived by sync): count it, never twice.
        const already = txs.find((t) => t.deletedAt === null && t.type === 'ADJUSTMENT' && t.occurredOn === boundary && t.adjustmentDirection === 'INCREASE' && (t.note ?? '').startsWith('Interés '));
        if (already) {
          interestTotal += already.amountMinor;
          continue;
        }
        if (capital <= 0n) continue; // paid back: the periods pass without charging
        const interest = (capital * rate + 5000n) / 10000n;
        if (interest <= 0n) continue;
        await this.transactions.recordAdjustment(ctx, {
          accountId: account.id,
          newBalance: formatMinor(owed + interest, account.currency),
          note: `Interés ${LEND_PERIOD_LABELS[period]} (${formatRate(account.lendRateBps!)}%)`,
          occurredOn: boundary,
        });
        owed += interest;
        interestTotal += interest;
        charges += 1;
      }
      if (charged !== account.lendPeriodsCharged) {
        await repos.accounts.save(touch(account, this.deps.clock, { lendPeriodsCharged: charged, lendInterestMinor: interestTotal }));
        await recordAudit(this.deps, ctx, repos, 'UPDATE', 'account', account.id);
      }
    }
    return charges;
  }

  /** RECEIVABLE: they owe you more. LOAN: you owe more (interest, charges). */
  async addOwed(ctx: AccessContext, input: z.input<typeof changeInput>): Promise<Transaction> {
    return this.change(ctx, input, 'MORE');
  }

  /** RECEIVABLE: forgive («condonar») part or all. LOAN: the lender forgave part. */
  async writeOff(ctx: AccessContext, input: z.input<typeof changeInput>): Promise<Transaction> {
    return this.change(ctx, input, 'LESS');
  }

  private async change(ctx: AccessContext, input: z.input<typeof changeInput>, kind: 'MORE' | 'LESS'): Promise<Transaction> {
    requireScope(ctx, 'transactions:write');
    const data = parseInput(changeInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await repos.accounts.get(data.accountId as never);
    if (!account || account.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Cuenta no encontrada');
    if (account.purpose !== 'RECEIVABLE' && account.purpose !== 'LOAN') throw new DomainError('VALIDATION_FAILED', 'Solo aplica a «Me deben» y «Debo»');
    const amount = parseMoney(data.amount, account.currency).amountMinor;
    if (amount <= 0n) throw new DomainError('VALIDATION_FAILED', 'El monto debe ser mayor a cero');
    const [txs, inv] = await Promise.all([repos.transactions.query({ accountId: account.id }), repos.investmentTransactions.list()]);
    const balance = calculateAccountBalance(account, txs, inv);
    // Receivables are positive (they owe you); loans negative (you owe).
    const owed = account.purpose === 'RECEIVABLE' ? balance : -balance;
    if (kind === 'LESS' && amount > owed) throw new DomainError('VALIDATION_FAILED', `El monto supera lo pendiente (${formatMinor(owed > 0n ? owed : 0n, account.currency)})`);
    const nextOwed = kind === 'MORE' ? owed + amount : owed - amount;
    const newBalance = account.purpose === 'RECEIVABLE' ? nextOwed : -nextOwed;
    const note = data.note ?? (kind === 'MORE' ? (account.purpose === 'RECEIVABLE' ? 'Te debe más' : 'Cargo o interés') : 'Condonado');
    const tx = await this.transactions.recordAdjustment(ctx, {
      accountId: account.id,
      newBalance: formatMinor(newBalance, account.currency),
      note,
      ...(data.occurredOn ? { occurredOn: data.occurredOn } : {}),
    });
    if (!tx) throw new DomainError('VALIDATION_FAILED', 'Sin cambios');
    return tx;
  }
}

/** The end of the nth period: every 15 days, or the same day each month (counted from the start, so it never drifts). */
export function lendBoundary(start: LocalDate, period: LendPeriod, n: number): LocalDate {
  return period === 'MONTHLY' ? addMonths(start, n) : addDays(start, 15 * n);
}

const formatRate = (bps: number): string => String(bps / 100);

/** What the loan will have earned by `until` if nothing is paid back: capital × rate × periods. */
export function projectedLendInterest(account: Pick<Account, 'lendRateBps' | 'lendPeriod' | 'lendStartOn'>, capitalMinor: bigint, until: LocalDate): bigint {
  if (!account.lendRateBps || !account.lendPeriod || !account.lendStartOn) return 0n;
  let periods = 0;
  while (periods < 600 && lendBoundary(account.lendStartOn, account.lendPeriod, periods + 1) <= until) periods++;
  return ((capitalMinor * BigInt(account.lendRateBps) + 5000n) / 10000n) * BigInt(periods);
}
