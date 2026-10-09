import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import type { LedgerServiceDeps } from '../ledger/deps';
import type { Patch } from '../ledger/deps';
import { loadFx, recordAudit, touch } from '../ledger/deps';
import { requireAccount } from '../ledger/transaction-service';
import { toLocalDate } from '../shared/dates';
import { formatFixed8, parseFixed8 } from '../shared/decimal';
import { DomainError } from '../shared/errors';
import type { AccountId, ExchangeRateId } from '../shared/ids';
import { parseMoney } from '../shared/money';
import { amountField, currencyField, localDateField } from '../shared/schemas';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { ExchangeRate, WorkspaceSettings } from './model';
import { DEFAULT_QUICK_ACCOUNTS } from './model';
import { DEFAULT_BUDGET_PLAN, normalizeBudgetPlan } from '../budgets/recommend';

const settingsInput = z
  .object({
    protectedReserve: amountField,
    defaultAccountId: z.string().nullable(),
    quickAccounts: z.object({ expenseAccountId: z.string().nullable().optional(), incomeAccountId: z.string().nullable().optional() }),
    budgetPlan: z.object({
      mode: z.enum(['FULL', 'INCOME_ONLY']).optional(),
      savingsBps: z.number().int().min(0).max(9000).optional(),
      excluded: z.array(z.string().max(80)).max(200).optional(),
      incomeBasis: z.enum(['AUTO', 'LOWEST', 'MEDIAN', 'AVERAGE']).optional(),
      businessCategoryIds: z.array(z.string().max(64)).max(50).optional(),
    }),
  })
  .partial();

const rateInput = z.object({
  currency: currencyField,
  rate: z.string().trim(),
  effectiveOn: localDateField.optional(),
});

export class SettingsService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async getSettings(ctx: AccessContext): Promise<WorkspaceSettings> {
    requireScope(ctx, 'accounts:read');
    const existing = await this.deps.store.forWorkspace(ctx).settings.get();
    if (existing) return { ...existing, budgetPlan: normalizeBudgetPlan(existing.budgetPlan), quickAccounts: { ...DEFAULT_QUICK_ACCOUNTS, ...existing.quickAccounts }, contingencyPlans: existing.contingencyPlans ?? [], watchlist: existing.watchlist ?? [] };
    return (
      {
        workspaceId: ctx.workspaceId,
        protectedReserveMinor: 0n,
        defaultAccountId: null,
        budgetPlan: DEFAULT_BUDGET_PLAN,
        quickAccounts: DEFAULT_QUICK_ACCOUNTS,
        contingencyPlans: [],
        watchlist: [],
        ...newSyncMetadata(this.deps.clock),
      }
    );
  }

  async updateSettings(ctx: AccessContext, input: z.input<typeof settingsInput>): Promise<WorkspaceSettings> {
    requireScope(ctx, 'workspace:manage');
    const data = parseInput(settingsInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const current = await this.getSettings(ctx);
    const fx = await loadFx(this.deps, ctx, repos);
    const patch: Patch<WorkspaceSettings> = {};
    if (data.protectedReserve !== undefined) patch.protectedReserveMinor = parseMoney(data.protectedReserve, fx.baseCurrency).amountMinor;
    if (data.defaultAccountId !== undefined) {
      patch.defaultAccountId = data.defaultAccountId ? (await requireAccount(repos, data.defaultAccountId)).id : null;
    }
    if (data.quickAccounts !== undefined) {
      const pick = async (value: string | null | undefined, keep: AccountId | null): Promise<AccountId | null> => (value === undefined ? keep : value ? (await requireAccount(repos, value)).id : null);
      patch.quickAccounts = {
        expenseAccountId: await pick(data.quickAccounts.expenseAccountId, current.quickAccounts.expenseAccountId),
        incomeAccountId: await pick(data.quickAccounts.incomeAccountId, current.quickAccounts.incomeAccountId),
      };
    }
    if (data.budgetPlan !== undefined) patch.budgetPlan = normalizeBudgetPlan({
        mode: data.budgetPlan.mode ?? current.budgetPlan.mode,
        savingsBps: data.budgetPlan.savingsBps ?? current.budgetPlan.savingsBps,
        excluded: data.budgetPlan.excluded ?? current.budgetPlan.excluded,
        incomeBasis: data.budgetPlan.incomeBasis ?? current.budgetPlan.incomeBasis,
        businessCategoryIds: data.budgetPlan.businessCategoryIds ?? current.budgetPlan.businessCategoryIds,
      });
    const updated = touch(current, this.deps.clock, patch);
    await repos.settings.save(updated);
    await recordAudit(this.deps, ctx, repos, 'UPDATE', 'settings', ctx.workspaceId);
    return updated;
  }

  async listRates(ctx: AccessContext): Promise<ExchangeRate[]> {
    requireScope(ctx, 'accounts:read');
    const rates = await this.deps.store.forWorkspace(ctx).exchangeRates.list();
    return rates.filter((r) => r.deletedAt === null).sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn));
  }

  /** Adds a manual exchange rate: 1 `currency` = `rate` base currency (spec §58). */
  async addRate(ctx: AccessContext, input: z.input<typeof rateInput>): Promise<ExchangeRate> {
    requireScope(ctx, 'accounts:write');
    const data = parseInput(rateInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const fx = await loadFx(this.deps, ctx, repos);
    if (data.currency === fx.baseCurrency) throw new DomainError('VALIDATION_FAILED', 'Esa es tu moneda principal');
    const rate8 = parseFixed8(data.rate, 'Tipo de cambio');
    if (rate8 <= 0n) throw new DomainError('VALIDATION_FAILED', 'El tipo de cambio debe ser mayor a cero');
    const rate: ExchangeRate = {
      id: this.deps.ids.next() as ExchangeRateId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      currency: data.currency,
      rate: formatFixed8(rate8),
      baseCurrency: fx.baseCurrency,
      effectiveOn: data.effectiveOn ?? toLocalDate(this.deps.clock.now()),
      source: 'MANUAL',
      ...newSyncMetadata(this.deps.clock),
    };
    await repos.exchangeRates.save(rate);
    await recordAudit(this.deps, ctx, repos, 'CREATE', 'exchange_rate', rate.id);
    return rate;
  }

  async deleteRate(ctx: AccessContext, id: ExchangeRateId): Promise<void> {
    requireScope(ctx, 'accounts:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const rate = await repos.exchangeRates.get(id);
    if (!rate || rate.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Tipo de cambio no encontrado');
    await repos.exchangeRates.save(touch(rate, this.deps.clock, { deletedAt: this.deps.clock.now().toISOString() }));
    await recordAudit(this.deps, ctx, repos, 'DELETE', 'exchange_rate', id);
  }

  async defaultAccountId(ctx: AccessContext): Promise<AccountId | null> {
    return (await this.getSettings(ctx)).defaultAccountId;
  }
}
