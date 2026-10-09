import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import type { LedgerServiceDeps } from '../ledger/deps';
import { loadFx, recordAudit, touch } from '../ledger/deps';
import { DEFAULT_QUICK_ACCOUNTS } from '../settings/model';
import type { WorkspaceSettings } from '../settings/model';
import { toLocalDate } from '../shared/dates';
import { DomainError } from '../shared/errors';
import { parseMoney } from '../shared/money';
import { amountField, nameText } from '../shared/schemas';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import { DEFAULT_BUDGET_PLAN, normalizeBudgetPlan } from './recommend';
import type { ContingencyPlan, ContingencyPreview } from './contingency';
import { MAX_PLAN_PERIODS, MIN_PLAN_PERIODS, planAdjustments, planContingency } from './contingency';

const planInput = z.object({
  amount: amountField,
  label: nameText(80),
  periodKind: z.enum(['BIWEEKLY', 'MONTHLY']),
  periodCount: z.number().int().min(MIN_PLAN_PERIODS).max(MAX_PLAN_PERIODS),
  /** Budgets to leave alone; omit to protect the usual essentials (rent, services, health…). */
  protectedBudgetIds: z.array(z.string().max(64)).max(100).optional(),
});
export type ContingencyPlanInput = z.input<typeof planInput>;

/** «Plan de imprevistos»: spreads a big unplanned expense over the next periods by trimming budgets that can give. */
export class ContingencyService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async list(ctx: AccessContext): Promise<ContingencyPlan[]> {
    requireScope(ctx, 'budgets:read');
    return [...((await this.deps.store.forWorkspace(ctx).settings.get())?.contingencyPlans ?? [])];
  }

  /** What the plan would do, without saving anything. */
  async preview(ctx: AccessContext, input: ContingencyPlanInput): Promise<ContingencyPreview> {
    requireScope(ctx, 'budgets:read');
    const data = parseInput(planInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const [budgets, categories, fx] = await Promise.all([repos.budgets.list(), repos.categories.list(), loadFx(this.deps, ctx, repos)]);
    if (budgets.filter((b) => b.deletedAt === null).length === 0) throw new DomainError('VALIDATION_FAILED', 'Primero crea al menos un presupuesto para poder repartir el imprevisto.');
    const amountMinor = parseMoney(data.amount, fx.baseCurrency).amountMinor;
    if (amountMinor <= 0n) throw new DomainError('VALIDATION_FAILED', 'El monto debe ser mayor a cero');
    return planContingency({
      amountMinor,
      periodKind: data.periodKind,
      periodCount: data.periodCount,
      today: toLocalDate(this.deps.clock.now()),
      budgets,
      categories,
      protectedBudgetIds: data.protectedBudgetIds,
    });
  }

  /** Saves the plan: from the next period on, those budgets are trimmed and come back to normal by themselves. */
  async apply(ctx: AccessContext, input: ContingencyPlanInput): Promise<ContingencyPlan> {
    requireScope(ctx, 'budgets:write');
    const data = parseInput(planInput, input);
    const preview = await this.preview(ctx, input);
    if (!preview.feasible) throw new DomainError('VALIDATION_FAILED', 'Tus presupuestos no alcanzan para repartirlo en tantos periodos. Elige más periodos o protege menos presupuestos.');
    const repos = this.deps.store.forWorkspace(ctx);
    const current = (await repos.settings.get()) ?? this.blank(ctx);
    const plan: ContingencyPlan = {
      id: this.deps.ids.next(),
      label: data.label,
      amountMinor: preview.amountMinor.toString(),
      createdOn: toLocalDate(this.deps.clock.now()),
      periodKind: preview.periodKind,
      adjustments: planAdjustments(preview),
    };
    const plans = [...(current.contingencyPlans ?? []), plan];
    if (plans.length > 20) throw new DomainError('VALIDATION_FAILED', 'Ya tienes demasiados planes activos. Cancela alguno.');
    await repos.settings.save(touch({ ...current, contingencyPlans: plans }, this.deps.clock, {}));
    await recordAudit(this.deps, ctx, repos, 'CREATE', 'contingency_plan', plan.id);
    return plan;
  }

  /** Cancels a plan: the budgets go back to their usual amounts at once. */
  async cancel(ctx: AccessContext, id: string): Promise<void> {
    requireScope(ctx, 'budgets:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const current = await repos.settings.get();
    if (!current || !(current.contingencyPlans ?? []).some((p) => p.id === id)) throw new DomainError('NOT_FOUND', 'Plan no encontrado');
    await repos.settings.save(touch(current, this.deps.clock, { contingencyPlans: current.contingencyPlans.filter((p) => p.id !== id) }));
    await recordAudit(this.deps, ctx, repos, 'DELETE', 'contingency_plan', id);
  }

  private blank(ctx: AccessContext): WorkspaceSettings {
    return {
      workspaceId: ctx.workspaceId,
      protectedReserveMinor: 0n,
      defaultAccountId: null,
      budgetPlan: normalizeBudgetPlan(DEFAULT_BUDGET_PLAN),
      quickAccounts: DEFAULT_QUICK_ACCOUNTS,
      contingencyPlans: [],
      watchlist: [],
      ...newSyncMetadata(this.deps.clock),
    };
  }
}
