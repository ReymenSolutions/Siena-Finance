import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import type { LedgerServiceDeps } from '../ledger/deps';
import { loadFx, recordAudit, touch } from '../ledger/deps';
import { requireCategory } from '../ledger/transaction-service';
import { DomainError } from '../shared/errors';
import type { BudgetId, CategoryId } from '../shared/ids';
import { parseMoney } from '../shared/money';
import { amountField, localDateField, nameText } from '../shared/schemas';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import { evaluateBudgetAlerts, todayFor } from './alerts';
import type { Budget } from './model';
import { BUDGET_PERIODS } from './model';

const budgetInput = z
  .object({
    name: nameText(60),
    scope: z.enum(['GLOBAL', 'CATEGORIES']),
    categoryIds: z.array(z.string()).default([]),
    amount: amountField,
    period: z.enum(BUDGET_PERIODS),
    customStart: localDateField.optional().nullable(),
    customEnd: localDateField.optional().nullable(),
    startsOn: localDateField.optional().nullable(),
    recurring: z.boolean().optional(),
    alertThresholds: z.array(z.number().int().min(1).max(200)).default([50, 75, 90, 100]),
  })
  .refine((b) => b.scope === 'GLOBAL' || b.categoryIds.length > 0, { message: 'Elige al menos una categoría', path: ['categoryIds'] })
  .refine((b) => b.period !== 'CUSTOM' || (b.customStart && b.customEnd && b.customStart <= b.customEnd), {
    message: 'Define inicio y fin del periodo',
    path: ['customStart'],
  });

export class BudgetService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async listBudgets(ctx: AccessContext): Promise<Budget[]> {
    requireScope(ctx, 'budgets:read');
    return (await this.deps.store.forWorkspace(ctx).budgets.list()).filter((b) => b.deletedAt === null);
  }

  async createBudget(ctx: AccessContext, input: z.input<typeof budgetInput>): Promise<Budget> {
    requireScope(ctx, 'budgets:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const fields = await this.validate(ctx, input);
    const budget: Budget = {
      id: this.deps.ids.next() as BudgetId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      closedOn: null,
      recurring: true,
      ...fields,
      ...newSyncMetadata(this.deps.clock),
    };
    return this.deps.store.atomically(async () => {
      await repos.budgets.save(budget);
      await recordAudit(this.deps, ctx, repos, 'CREATE', 'budget', budget.id);
      await this.alert(ctx, budget);
      return budget;
    });
  }

  async updateBudget(ctx: AccessContext, id: BudgetId, input: z.input<typeof budgetInput>): Promise<Budget> {
    requireScope(ctx, 'budgets:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const budget = await repos.budgets.get(id);
    if (!budget || budget.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Presupuesto no encontrado');
    const updated = touch(budget, this.deps.clock, await this.validate(ctx, input));
    return this.deps.store.atomically(async () => {
      await repos.budgets.save(updated);
      await recordAudit(this.deps, ctx, repos, 'UPDATE', 'budget', id);
      // A lower amount or a new threshold can already be reached.
      await this.alert(ctx, updated);
      return updated;
    });
  }

  /** Finishes a budget: it stops counting and alerting but stays as history (what was spent in it is kept). */
  async finishBudget(ctx: AccessContext, id: BudgetId): Promise<Budget> {
    requireScope(ctx, 'budgets:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const budget = await repos.budgets.get(id);
    if (!budget || budget.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Presupuesto no encontrado');
    if (budget.closedOn !== null) return budget;
    const today = todayFor(this.deps);
    // Never before it started (a budget that starts in the future finishes on its first day).
    const closedOn = budget.startsOn && budget.startsOn > today ? budget.startsOn : today;
    const closed = touch(budget, this.deps.clock, { closedOn });
    return this.deps.store.atomically(async () => {
      await repos.budgets.save(closed);
      await recordAudit(this.deps, ctx, repos, 'UPDATE', 'budget', id);
      return closed;
    });
  }

  async deleteBudget(ctx: AccessContext, id: BudgetId): Promise<void> {
    requireScope(ctx, 'budgets:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const budget = await repos.budgets.get(id);
    if (!budget || budget.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Presupuesto no encontrado');
    await repos.budgets.save(touch(budget, this.deps.clock, { deletedAt: this.deps.clock.now().toISOString() }));
    await recordAudit(this.deps, ctx, repos, 'DELETE', 'budget', id);
  }

  /** Alerts for the current period (or the custom range) of a budget that was just created or edited. */
  private async alert(ctx: AccessContext, budget: Budget): Promise<void> {
    const dates = [todayFor(this.deps), ...(budget.customStart ? [budget.customStart] : [])];
    await evaluateBudgetAlerts(this.deps, ctx, this.deps.store.forWorkspace(ctx), dates);
  }

  private async validate(ctx: AccessContext, input: z.input<typeof budgetInput>) {
    const data = parseInput(budgetInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const fx = await loadFx(this.deps, ctx, repos);
    const categoryIds: CategoryId[] = [];
    if (data.scope === 'CATEGORIES') {
      for (const id of data.categoryIds) {
        const category = await requireCategory(repos, id);
        if (category.kind !== 'EXPENSE') throw new DomainError('VALIDATION_FAILED', 'Solo categorías de gasto');
        categoryIds.push(category.id);
      }
    }
    const amountMinor = parseMoney(data.amount, fx.baseCurrency).amountMinor;
    if (amountMinor <= 0n) throw new DomainError('VALIDATION_FAILED', 'El presupuesto debe ser mayor a cero');
    return {
      name: data.name,
      scope: data.scope,
      categoryIds,
      amountMinor,
      period: data.period,
      customStart: data.period === 'CUSTOM' ? data.customStart ?? null : null,
      customEnd: data.period === 'CUSTOM' ? data.customEnd ?? null : null,
      startsOn: data.startsOn ?? null,
      // Left out when not given, so an edit that does not mention it keeps what the budget had.
      ...(data.recurring !== undefined ? { recurring: data.recurring } : {}),
      alertThresholds: [...new Set(data.alertThresholds)].sort((a, b) => a - b),
    };
  }
}
