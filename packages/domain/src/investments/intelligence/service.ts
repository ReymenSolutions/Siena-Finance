import { investmentRiskPolicyInputSchema } from './portfolio-schemas';
import type { InvestmentRiskPolicy } from './portfolio-schemas';
import { selectionKey } from './portfolio-analysis';
import type { AccessContext } from '../../access/access-context';
import { requireScope } from '../../access/access-context';
import type { LedgerServiceDeps } from '../../ledger/deps';
import { recordAudit, touch } from '../../ledger/deps';
import { DomainError } from '../../shared/errors';
import type { AccountId, AssetId } from '../../shared/ids';
import { newSyncMetadata } from '../../shared/sync';
import { parseInput as validate } from '../../shared/validation';
import type { InvestmentPositionStrategy, InvestmentThesis } from './model';
import { brokerageSelectionSchema, strategyInputSchema, thesisInputSchema } from './schemas';

/** Foundation CRUD only; never records a trade, calls a provider or generates advice. */
export class InvestmentIntelligenceService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  private async personal(ctx: AccessContext, write = false): Promise<void> {
    requireScope(ctx, write ? 'investments:write' : 'investments:read');
    const workspace = await this.deps.identity.getWorkspace(ctx.workspaceId);
    if (!workspace || workspace.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Espacio no encontrado');
    if (workspace.kind !== 'PERSONAL') throw new DomainError('FORBIDDEN', 'Intelligence solo está disponible en espacios personales');
  }

  async selectPortfolio(ctx: AccessContext, raw: unknown) {
    await this.personal(ctx);
    const selection = validate(brokerageSelectionSchema, raw);
    if (selection.workspaceId !== ctx.workspaceId) throw new DomainError('FORBIDDEN', 'Selección de otro espacio');
    const repos = this.deps.store.forWorkspace(ctx);
    const accounts = await Promise.all(selection.accountIds.map((id) => repos.accounts.get(id as AccountId)));
    if (accounts.some((a) => !a || a.deletedAt !== null || a.archivedAt !== null || a.type !== 'BROKERAGE')) throw new DomainError('NOT_FOUND', 'Cuenta de inversión no encontrada');
    return { selection, accounts: accounts.filter((a) => a !== null) };
  }

  async listStrategies(ctx: AccessContext): Promise<InvestmentPositionStrategy[]> {
    await this.personal(ctx);
    return (await this.deps.store.forWorkspace(ctx).investmentStrategies.list()).filter((r) => r.deletedAt === null);
  }

  /** Read-only, authorized mapping resolution; never guesses from ticker or converts local quotes. */
  async resolveMarketInstrument(ctx: AccessContext, assetId: AssetId, provider: string, representation: 'ORIGINAL' | 'LOCAL' = 'ORIGINAL') {
    await this.personal(ctx);
    const asset = await this.deps.store.forWorkspace(ctx).assets.get(assetId);
    if (!asset || asset.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Activo no encontrado');
    const mappings = asset.identity?.providerMappings.filter((m) => m.provider === provider && m.representation === representation) ?? [];
    if (mappings.length !== 1 || !asset.identity) throw new DomainError('NOT_FOUND', 'Mapping explícito único no disponible');
    const mapping = mappings[0]!;
    return { assetId: asset.id, providerSymbol: mapping.symbol, originalMarket: asset.identity.originalMarket, providerMarket: mapping.market, representation: mapping.representation, currency: mapping.currency };
  }

  async saveStrategy(ctx: AccessContext, raw: unknown): Promise<InvestmentPositionStrategy> {
    await this.personal(ctx, true);
    const input = validate(strategyInputSchema, raw);
    const repos = this.deps.store.forWorkspace(ctx);
    const asset = await repos.assets.get(input.assetId as AssetId);
    if (!asset || asset.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Activo no encontrado');
    if (input.accountId !== null) await this.selectPortfolio(ctx, { workspaceId: ctx.workspaceId, accountIds: [input.accountId], baseCurrency: asset.currency });
    return this.deps.store.atomically(async () => {
      const current = (await repos.investmentStrategies.list()).find((r) => r.deletedAt === null && r.accountId === input.accountId && r.assetId === input.assetId);
      const fields = { ...input, accountId: input.accountId as AccountId | null, assetId: asset.id };
      const row: InvestmentPositionStrategy = current
        ? touch(current, this.deps.clock, fields)
        : { ...fields, id: this.deps.ids.next(), workspaceId: ctx.workspaceId, createdBy: ctx.userId, ...newSyncMetadata(this.deps.clock) };
      await repos.investmentStrategies.save(row);
      await recordAudit(this.deps, ctx, repos, current ? 'UPDATE' : 'CREATE', 'investmentStrategy', row.id);
      return row;
    });
  }

  async listRiskPolicies(ctx: AccessContext): Promise<InvestmentRiskPolicy[]> {
    await this.personal(ctx);
    return (await this.deps.store.forWorkspace(ctx).investmentRiskPolicies.list()).filter((p) => p.deletedAt === null);
  }
  async saveRiskPolicy(ctx: AccessContext, raw: unknown): Promise<InvestmentRiskPolicy> {
    await this.personal(ctx, true);
    const input = validate(investmentRiskPolicyInputSchema, raw);
    if (input.reserve.kind !== 'PERCENTAGE') throw new DomainError('VALIDATION_FAILED', 'v1 admite reserva porcentual');
    const selection = { workspaceId: ctx.workspaceId, accountIds: [...input.accountIds].sort(), baseCurrency: input.baseCurrency };
    await this.selectPortfolio(ctx, selection);
    return this.deps.store.atomically(async () => {
      const repo = this.deps.store.forWorkspace(ctx);
      const current = (await repo.investmentRiskPolicies.list()).find((p) => p.deletedAt === null && selectionKey({ workspaceId: p.workspaceId, accountIds: p.accountIds, baseCurrency: p.baseCurrency }) === selectionKey(selection));
      const fields = { ...input, accountIds: selection.accountIds, origin: 'USER_CONFIGURED' as const };
      const row: InvestmentRiskPolicy = current ? touch(current, this.deps.clock, fields) : { ...fields, id: this.deps.ids.next(), workspaceId: ctx.workspaceId, createdBy: ctx.userId, ...newSyncMetadata(this.deps.clock) };
      await repo.investmentRiskPolicies.save(row);
      await recordAudit(this.deps, ctx, repo, current ? 'UPDATE' : 'CREATE', 'investmentRiskPolicy', row.id);
      return row;
    });
  }

  async listTheses(ctx: AccessContext): Promise<InvestmentThesis[]> {
    await this.personal(ctx);
    return (await this.deps.store.forWorkspace(ctx).investmentTheses.list()).filter((r) => r.deletedAt === null);
  }

  async saveThesis(ctx: AccessContext, raw: unknown, thesisId?: string): Promise<InvestmentThesis> {
    await this.personal(ctx, true);
    const input = validate(thesisInputSchema, raw);
    const repos = this.deps.store.forWorkspace(ctx);
    const strategy = await repos.investmentStrategies.get(input.strategyId);
    if (!strategy || strategy.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Estrategia no encontrada');
    const asset = await repos.assets.get(strategy.assetId);
    if (!asset || asset.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Activo no encontrado');
    if (input.currency !== asset.currency) throw new DomainError('CURRENCY_MISMATCH', 'Moneda distinta a la del activo');
    if (strategy.accountId !== null) await this.selectPortfolio(ctx, { workspaceId: ctx.workspaceId, accountIds: [strategy.accountId], baseCurrency: asset.currency });
    return this.deps.store.atomically(async () => {
      const current = thesisId === undefined ? null : await repos.investmentTheses.get(thesisId);
      if (thesisId !== undefined && (!current || current.deletedAt !== null)) throw new DomainError('NOT_FOUND', 'Tesis no encontrada');
      if (current && current.strategyId !== strategy.id) throw new DomainError('CONFLICT', 'Una tesis no puede cambiar de posición');
      const fields = { ...input, accountId: strategy.accountId, assetId: strategy.assetId };
      const row: InvestmentThesis = current
        ? touch(current, this.deps.clock, fields)
        : { ...fields, id: this.deps.ids.next(), workspaceId: ctx.workspaceId, createdBy: ctx.userId, ...newSyncMetadata(this.deps.clock) };
      await repos.investmentTheses.save(row);
      await recordAudit(this.deps, ctx, repos, current ? 'UPDATE' : 'CREATE', 'investmentThesis', row.id);
      return row;
    });
  }
}
