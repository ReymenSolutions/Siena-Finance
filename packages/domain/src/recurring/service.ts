import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import type { LedgerServiceDeps } from '../ledger/deps';
import { recordAudit, touch } from '../ledger/deps';
import { requireAccount, requireCategory } from '../ledger/transaction-service';
import { DomainError } from '../shared/errors';
import type { RecurringRuleId, TransactionId } from '../shared/ids';
import { occurrenceAmountMinor, occurrencesBetween } from './engine';
import { firstInstallmentOn, splitInstallments } from '../engine/credit-cards';
import { TransactionService } from '../ledger/transaction-service';
import type { Transaction } from '../ledger/model';
import { publishNotification } from '../notifications/service';
import type { LocalDate } from '../shared/dates';
import { addDays, addMonths, dayLabel, diffDays, endOfMonth, makeLocalDate, parts, toLocalDate } from '../shared/dates';
import { calculateAccountBalance } from '../engine/balances';
import { loanInterestMinor } from '../engine/obligations';
import { isDomainError } from '../shared/errors';
import { deterministicUuid } from '../shared/ids';
import { formatMoneyLabel } from '../shared/money';

const maxDate = (a: LocalDate, b: LocalDate): LocalDate => (a > b ? a : b);
import { formatMinor, parseMoney } from '../shared/money';
import { amountField, localDateField, optionalText, nameText } from '../shared/schemas';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { RecurringRule } from './model';

const ruleInput = z
  .object({
    name: nameText(80),
    type: z.enum(['EXPENSE', 'INCOME', 'TRANSFER']),
    amount: amountField,
    accountId: z.string(),
    destinationAccountId: z.string().optional().nullable(),
    categoryId: z.string().optional().nullable(),
    merchantName: optionalText(120),
    frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY', 'SEMI_MONTHLY']),
    interval: z.number().int().min(1).max(60).default(1),
    startOn: localDateField,
    endOn: localDateField.optional().nullable(),
    dayOfMonth: z.union([z.number().int().min(1).max(31), z.literal('LAST')]).optional().nullable(),
    isSubscription: z.boolean().default(false),
    isActive: z.boolean().default(true),
    /** Charged by the bank by itself (payroll deduction, direct debit). */
    autoPost: z.boolean().default(false),
    /** First date recorded automatically (default: the first occurrence from today). */
    autoPostSince: localDateField.optional().nullable(),
    /** Payments of a purchase a meses on a card (see `RecurringRule.installmentMonths`). */
    installmentMonths: z.number().int().min(2).max(60).optional().nullable(),
    installmentTotalMinor: z.bigint().positive().optional().nullable(),
  })
  .refine((r) => r.type !== 'TRANSFER' || !!r.destinationAccountId, { message: 'Elige la cuenta destino', path: ['destinationAccountId'] })
  .refine((r) => !r.endOn || r.endOn >= r.startOn, { message: 'La fecha final debe ser posterior al inicio', path: ['endOn'] });

export class RecurringService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async listRules(ctx: AccessContext): Promise<RecurringRule[]> {
    requireScope(ctx, 'transactions:read');
    const rules = await this.deps.store.forWorkspace(ctx).recurringRules.list();
    return rules.filter((r) => r.deletedAt === null).sort((a, b) => a.name.localeCompare(b.name));
  }

  async getRule(ctx: AccessContext, id: RecurringRuleId): Promise<RecurringRule> {
    requireScope(ctx, 'transactions:read');
    const rule = await this.deps.store.forWorkspace(ctx).recurringRules.get(id);
    if (!rule || rule.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Recurrente no encontrado');
    return rule;
  }

  async createRule(
    ctx: AccessContext,
    input: z.input<typeof ruleInput>,
    options: { linkTransactionId?: TransactionId } = {},
  ): Promise<RecurringRule> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    if (options.linkTransactionId) {
      return this.deps.store.atomically(async () => {
        const rule = await this.createRule(ctx, input);
        await this.linkTransaction(ctx, rule, options.linkTransactionId!);
        return rule;
      });
    }
    const rule: RecurringRule = {
      id: this.deps.ids.next() as RecurringRuleId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      ...(await this.validate(ctx, input, null)),
      ...newSyncMetadata(this.deps.clock),
    };
    await repos.recurringRules.save(rule);
    await recordAudit(this.deps, ctx, repos, 'CREATE', 'recurring_rule', rule.id);
    return rule;
  }

  /**
   * A purchase «a meses» on a credit card: the purchase itself is recorded on the card as always (the whole amount is
   * owed); this schedules its monthly payments as a recurring transfer from `fromAccountId` to the card, which end
   * after `months` payments and show up in the calendar and in what is left to spend. The first payment is when the
   * statement that bills the purchase is due.
   */
  async createInstallmentPlan(
    ctx: AccessContext,
    input: { name: string; cardAccountId: string; fromAccountId: string; amount: string; months: number; purchaseOn: LocalDate },
  ): Promise<RecurringRule> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const card = await requireAccount(repos, input.cardAccountId);
    if (card.type !== 'CREDIT_CARD') throw new DomainError('VALIDATION_FAILED', 'Las compras a meses son de tarjetas de crédito');
    if (!Number.isInteger(input.months) || input.months < 2 || input.months > 60) throw new DomainError('VALIDATION_FAILED', 'Elige entre 2 y 60 meses');
    const payer = await requireAccount(repos, input.fromAccountId);
    if (payer.currency !== card.currency) throw new DomainError('VALIDATION_FAILED', 'Las mensualidades deben salir de una cuenta en la misma moneda de la tarjeta');
    const total = parseMoney(input.amount, card.currency).amountMinor;
    if (total <= 0n) throw new DomainError('VALIDATION_FAILED', 'El monto debe ser mayor a cero');
    const split = splitInstallments(total, input.months);
    if (!split) throw new DomainError('VALIDATION_FAILED', 'El monto es demasiado pequeño para dividirlo en tantos meses');
    const startOn = firstInstallmentOn(card, input.purchaseOn);
    return this.createRule(ctx, {
      name: `${input.name.trim() || 'Compra'} · ${input.months} meses`.slice(0, 80),
      type: 'TRANSFER',
      amount: formatMinor(split.paymentMinor, card.currency),
      accountId: input.fromAccountId,
      destinationAccountId: card.id,
      frequency: 'MONTHLY',
      interval: 1,
      startOn,
      endOn: addMonths(startOn, input.months - 1),
      dayOfMonth: parts(startOn).day,
      installmentMonths: input.months,
      installmentTotalMinor: total,
    });
  }

  /**
   * "Convertir en recurrente": marks an existing movement as the occurrence of
   * `rule` on its date, so it is not shown as pending nor subtracted again
   * from Disponible para gastar. Only links when the movement really is that
   * occurrence (same type and account, date on the schedule).
   */
  async linkTransaction(ctx: AccessContext, rule: RecurringRule, transactionId: TransactionId): Promise<boolean> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const tx = await repos.transactions.get(transactionId);
    if (!tx || tx.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Movimiento no encontrado');
    if (tx.recurringRuleId !== null) throw new DomainError('CONFLICT', 'Este movimiento ya pertenece a un recurrente');
    const matches =
      tx.type === rule.type &&
      tx.accountId === rule.accountId &&
      (rule.type !== 'TRANSFER' || tx.destinationAccountId === rule.destinationAccountId) &&
      occurrencesBetween(rule, tx.occurredOn, tx.occurredOn).includes(tx.occurredOn);
    if (!matches) return false;
    await repos.transactions.save(touch(tx, this.deps.clock, { recurringRuleId: rule.id, recurrenceOn: tx.occurredOn }));
    await recordAudit(this.deps, ctx, repos, 'UPDATE', 'transaction', tx.id);
    return true;
  }

  async updateRule(ctx: AccessContext, id: RecurringRuleId, input: z.input<typeof ruleInput>): Promise<RecurringRule> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const rule = await this.getRule(ctx, id);
    const updated = touch(rule, this.deps.clock, await this.validate(ctx, input, rule));
    await repos.recurringRules.save(updated);
    await recordAudit(this.deps, ctx, repos, 'UPDATE', 'recurring_rule', id);
    return updated;
  }

  async deleteRule(ctx: AccessContext, id: RecurringRuleId): Promise<void> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const rule = await this.getRule(ctx, id);
    await repos.recurringRules.save(touch(rule, this.deps.clock, { deletedAt: this.deps.clock.now().toISOString() }));
    await recordAudit(this.deps, ctx, repos, 'DELETE', 'recurring_rule', id);
  }

  private async validate(ctx: AccessContext, input: z.input<typeof ruleInput>, existing: RecurringRule | null) {
    const data = parseInput(ruleInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await requireAccount(repos, data.accountId);
    const destination = data.type === 'TRANSFER' ? await requireAccount(repos, data.destinationAccountId!) : null;
    if (destination && destination.id === account.id) throw new DomainError('INVALID_TRANSFER', 'La cuenta origen y destino deben ser distintas');
    const category = data.type !== 'TRANSFER' && data.categoryId ? await requireCategory(repos, data.categoryId) : null;
    const amountMinor = parseMoney(data.amount, account.currency).amountMinor;
    if (amountMinor <= 0n) throw new DomainError('VALIDATION_FAILED', 'El monto debe ser mayor a cero');
    return {
      name: data.name,
      type: data.type,
      amountMinor,
      currency: account.currency,
      accountId: account.id,
      destinationAccountId: destination?.id ?? null,
      categoryId: category?.id ?? null,
      merchantName: data.merchantName,
      frequency: data.frequency,
      interval: data.frequency === 'SEMI_MONTHLY' ? 1 : data.interval,
      startOn: data.startOn,
      endOn: data.endOn ?? null,
      dayOfMonth: data.frequency === 'MONTHLY' ? data.dayOfMonth ?? null : null,
      isSubscription: data.isSubscription,
      isActive: data.isActive,
      autoPost: data.autoPost,
      // Turning it on never back-fills the past (those may already be recorded by hand).
      autoPostSince: data.autoPost
        ? (data.autoPostSince ?? (existing?.autoPost ? existing.autoPostSince : null) ?? maxDate(data.startOn, toLocalDate(this.deps.clock.now())))
        : null,
      installmentMonths: data.installmentMonths ?? existing?.installmentMonths ?? null,
      installmentTotalMinor: data.installmentTotalMinor ?? existing?.installmentTotalMinor ?? null,
    };
  }

  /**
   * Records every automatic occurrence that is already due (payroll deductions,
   * direct debits): from `autoPostSince` to `today`, skipping any already
   * recorded. Each gets a deterministic id, so two synced devices doing this
   * create the same movement. Returns what was recorded and what could not be
   * (e.g. a transfer between currencies without an exchange rate).
   */
  async postDue(ctx: AccessContext, today: LocalDate): Promise<{ posted: Transaction[]; failed: { rule: RecurringRule; date: LocalDate; message: string }[] }> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const rules = (await repos.recurringRules.list()).filter((r) => r.deletedAt === null && r.isActive && r.autoPost && r.autoPostSince && r.autoPostSince <= today);
    if (rules.length === 0) return { posted: [], failed: [] };
    const transactions = new TransactionService(this.deps);
    const posted: Transaction[] = [];
    const failed: { rule: RecurringRule; date: LocalDate; message: string }[] = [];
    for (const rule of rules) {
      // At most a year back, so a long-forgotten rule never floods the ledger.
      const from = maxDate(rule.autoPostSince!, addDays(today, -366));
      const existing = await repos.transactions.query({ from, to: today, includeDeleted: true });
      const done = new Set(existing.filter((t) => t.recurringRuleId === rule.id && t.recurrenceOn).map((t) => t.recurrenceOn));
      for (const date of occurrencesBetween(rule, from, today)) {
        if (done.has(date)) continue; // recorded (or deleted on purpose): never again
        try {
          const tx = await this.deps.store.atomically(async () => {
            await this.chargeLoanInterest(ctx, rule, date);
            return transactions.recordOccurrence(ctx, rule, date, { id: deterministicUuid(`auto:${rule.id}:${date}`) as TransactionId, note: 'Registrado automáticamente' });
          });
          posted.push(tx);
          await publishNotification(this.deps, ctx, repos, {
            type: 'RECURRING_DUE',
            title: `${rule.name}: registrado automáticamente`,
            message: `Se registró ${formatMoneyLabel(occurrenceAmountMinor(rule, date), rule.currency)} del ${dayLabel(date)}.`,
            relatedEntityType: 'transaction',
            relatedEntityId: tx.id,
            dedupeKey: `auto:${rule.id}:${date}`,
          });
        } catch (e) {
          if (isDomainError(e) && e.code === 'CONFLICT') continue;
          failed.push({ rule, date, message: isDomainError(e) ? e.message : 'No se pudo registrar' });
        }
      }
    }
    return { posted, failed };
  }

  /**
   * A payment into a loan with an interest rate first adds the interest of the
   * period it covers (since the previous payment date on the schedule), so the
   * payment lowers the debt only by its principal part, as at the bank.
   */
  private async chargeLoanInterest(ctx: AccessContext, rule: RecurringRule, date: LocalDate): Promise<void> {
    if (rule.type !== 'TRANSFER' || !rule.destinationAccountId) return;
    const repos = this.deps.store.forWorkspace(ctx);
    const loan = await repos.accounts.get(rule.destinationAccountId);
    if (!loan || loan.deletedAt !== null || loan.purpose !== 'LOAN' || !loan.interestRateBps) return;
    const id = deterministicUuid(`auto-int:${rule.id}:${date}`) as TransactionId;
    if (await repos.transactions.get(id)) return;
    const txs = (await repos.transactions.query({ accountId: loan.id })).filter((t) => t.occurredOn <= date);
    const balance = calculateAccountBalance(loan, txs);
    const days = diffDays(previousScheduledDate(rule, date), date);
    const interest = loanInterestMinor(balance < 0n ? -balance : 0n, loan, days);
    if (interest <= 0n) return;
    const rate = (loan.interestRateBps / 100).toFixed(2).replace(/\.?0+$/, '');
    await new TransactionService(this.deps).recordLoanInterest(ctx, loan.id, interest, date, id, `Intereses ${rate}%${loan.interestVat ? ' + IVA' : ''} · ${days} días`);
  }
}

/** The schedule date before `date` (the start of the period a payment covers), by frequency. */
export function previousScheduledDate(rule: Pick<RecurringRule, 'frequency' | 'interval'>, date: LocalDate): LocalDate {
  const n = Math.max(1, rule.interval);
  switch (rule.frequency) {
    case 'SEMI_MONTHLY': {
      const { year, month, day } = parts(date);
      return day <= 15 ? endOfMonth(addMonths(makeLocalDate(year, month, 1), -1)) : makeLocalDate(year, month, 15);
    }
    case 'DAILY':
      return addDays(date, -n);
    case 'WEEKLY':
      return addDays(date, -7 * n);
    case 'MONTHLY':
      return addMonths(date, -n);
    case 'YEARLY':
      return addMonths(date, -12 * n);
  }
}
