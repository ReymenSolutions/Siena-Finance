import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import type { LedgerServiceDeps } from '../ledger/deps';
import { recordAudit, touch } from '../ledger/deps';
import { requireAccount, requireCategory } from '../ledger/transaction-service';
import { DomainError } from '../shared/errors';
import type { RecurringRuleId, TransactionId } from '../shared/ids';
import { occurrencesBetween } from './engine';
import { parseMoney } from '../shared/money';
import { amountField, localDateField, optionalText } from '../shared/schemas';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { RecurringRule } from './model';

const ruleInput = z
  .object({
    name: z.string().trim().min(1).max(80),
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
      ...(await this.validate(ctx, input)),
      ...newSyncMetadata(this.deps.clock),
    };
    await repos.recurringRules.save(rule);
    await recordAudit(this.deps, ctx, repos, 'CREATE', 'recurring_rule', rule.id);
    return rule;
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
    const updated = touch(rule, this.deps.clock, await this.validate(ctx, input));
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

  private async validate(ctx: AccessContext, input: z.input<typeof ruleInput>) {
    const data = parseInput(ruleInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await requireAccount(repos, data.accountId);
    const destination = data.type === 'TRANSFER' ? await requireAccount(repos, data.destinationAccountId!) : null;
    if (destination && destination.id === account.id) throw new DomainError('INVALID_TRANSFER', 'La cuenta origen y destino deben ser distintas');
    if (destination && destination.currency !== account.currency) {
      throw new DomainError('CURRENCY_MISMATCH', 'Los recurrentes entre monedas distintas aún no están soportados');
    }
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
    };
  }
}
