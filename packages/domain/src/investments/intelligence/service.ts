import { monitoringRuleSchema,type MonitoringRule } from './monitoring-schemas';
import { savedOpportunityInputSchema } from './scout-schemas';
import type { SavedOpportunity } from './scout-schemas';
import { thesisThematicEvidence } from './thesis-schemas';
import { thesisCommitSchema, thesisContentSchema, thesisRevisionSchema, projectThesisContent, validateThesisTransition } from './thesis-schemas';
import type { ThesisContent, InvestmentThesisRevision } from './thesis-schemas';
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

const thesisQueues = new WeakMap<object, Map<string, Promise<void>>>();

/** Foundation CRUD only; never records a trade, calls a provider or generates advice. */
export class InvestmentIntelligenceService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  private async personal(ctx: AccessContext, write = false): Promise<void> {
    requireScope(ctx, write ? 'investments:write' : 'investments:read');
    const workspace = await this.deps.identity.getWorkspace(ctx.workspaceId);
    if (!workspace || workspace.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Espacio no encontrado');
    if (workspace.kind !== 'PERSONAL') throw new DomainError('FORBIDDEN', 'Intelligence solo está disponible en espacios personales');
  }

  async listMonitoringRules(ctx:AccessContext){await this.personal(ctx);return (await this.deps.store.forWorkspace(ctx).monitoringRules.list()).filter(r=>!r.deletedAt);}
  async saveMonitoringRule(ctx:AccessContext,raw:unknown,expectedVersion:number):Promise<MonitoringRule>{
    await this.personal(ctx,true);const r=monitoringRuleSchema.parse(raw),repos=this.deps.store.forWorkspace(ctx);if(r.workspaceId!==ctx.workspaceId)throw new DomainError('FORBIDDEN','Rule outside workspace');
    await this.selectPortfolio(ctx,r.selection);if(r.assetId&&!await repos.assets.get(r.assetId as AssetId))throw new DomainError('NOT_FOUND','Asset missing');if(r.thesisId){const t=await repos.investmentTheses.get(r.thesisId);if(!t||t.deletedAt||r.assetId&&t.assetId!==r.assetId)throw new DomainError('NOT_FOUND','Thesis missing');}
    return this.deps.store.atomically(async()=>{const old=await repos.monitoringRules.get(r.id);if((old?.version??0)!==expectedVersion||r.version!==expectedVersion+1)throw new DomainError('CONFLICT','Rule changed; retain draft');const at=this.deps.clock.now().toISOString();const row=monitoringRuleSchema.parse({...r,createdBy:old?.createdBy??ctx.userId,createdAt:old?.createdAt??at,updatedAt:at});await repos.monitoringRules.save(row);return row;});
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
      const fields = { ...input, effectiveThesisId: current?.effectiveThesisId ?? null, accountId: input.accountId as AccountId | null, assetId: asset.id };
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

  async listSavedOpportunities(ctx:AccessContext):Promise<SavedOpportunity[]> {
    await this.personal(ctx);return (await this.deps.store.forWorkspace(ctx).savedOpportunities.list()).filter(r=>r.deletedAt===null);
  }
  async saveOpportunity(ctx:AccessContext,raw:unknown):Promise<SavedOpportunity> {
    await this.personal(ctx,true);const input=validate(savedOpportunityInputSchema,raw),repos=this.deps.store.forWorkspace(ctx);
    const asset=await repos.assets.get(input.assetId as AssetId);
    if(!asset||asset.deletedAt!==null)throw new DomainError('NOT_FOUND','Activo no encontrado');
    if(input.state==='SNOOZED'&&Date.parse(input.snoozedUntil!)<=this.deps.clock.now().getTime())throw new DomainError('VALIDATION_FAILED','Snooze requiere fecha futura');
    return this.deps.store.atomically(async()=>{const old=(await repos.savedOpportunities.list()).find(r=>r.assetId===input.assetId&&r.category===input.category&&r.deletedAt===null);
      const fields={...input,assetId:asset.id};const row:SavedOpportunity=old?touch(old,this.deps.clock,fields):{...fields,id:this.deps.ids.next(),workspaceId:ctx.workspaceId,createdBy:ctx.userId,...newSyncMetadata(this.deps.clock)};
      await repos.savedOpportunities.save(row);await recordAudit(this.deps,ctx,repos,old?'UPDATE':'CREATE','savedOpportunity',row.id);return row;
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
      if (current) throw new DomainError('CONFLICT', 'Edición requiere expectedHeadRevisionId y commitThesis');
      const fields = { ...input, accountId: strategy.accountId, assetId: strategy.assetId };
      const row: InvestmentThesis = { ...fields, id: this.deps.ids.next(), workspaceId: ctx.workspaceId, createdBy: ctx.userId, ...newSyncMetadata(this.deps.clock) };
      await repos.investmentTheses.save(row);
      await recordAudit(this.deps, ctx, repos, current ? 'UPDATE' : 'CREATE', 'investmentThesis', row.id);
      return row;
    });
  }
  async thesisHistory(ctx: AccessContext, thesisId: string): Promise<InvestmentThesisRevision[]> {
    await this.personal(ctx); const repos = this.deps.store.forWorkspace(ctx);
    if (!await repos.investmentTheses.get(thesisId)) throw new DomainError('NOT_FOUND', 'Tesis no encontrada');
    return (await repos.investmentThesisRevisions.list()).filter((r) => r.thesisId === thesisId).sort((a, b) => a.revisionNumber - b.revisionNumber);
  }
  async createThesis(ctx: AccessContext, raw: unknown, content: unknown, reason='Creación manual'): Promise<InvestmentThesis> {
    await this.personal(ctx, true); const parsed = validate(thesisContentSchema, content);
    if (parsed.lifecycleStatus !== 'ACTIVE' || parsed.lastAcceptedAssessment !== null) throw new DomainError('VALIDATION_FAILED', 'Tesis nueva comienza ACTIVE sin assessment');
    return this.deps.store.atomically(async () => {
      const row = await this.saveThesis(ctx, raw);
      return this.commitThesis(ctx, { thesisId: row.id, expectedHeadRevisionId: null, content: parsed, reason: reason.trim()||'Creación manual' }, 'USER_CREATED');
    });
  }
  async importLegacyThesis(ctx: AccessContext, thesisId: string): Promise<InvestmentThesis> {
    await this.personal(ctx, true); const repos = this.deps.store.forWorkspace(ctx); const row = await repos.investmentTheses.get(thesisId);
    if (!row || row.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Tesis no encontrada');
    if (row.thesisDetails) return row;
    const strategy = await repos.investmentStrategies.get(row.strategyId);
    if (!strategy) throw new DomainError('NOT_FOUND', 'Estrategia no encontrada');
    const content=legacyThesisContent(row,strategy);
    return this.commitThesis(ctx, { thesisId, expectedHeadRevisionId: null, content, reason: 'LEGACY_IMPORT: primer estado conocido; historial anterior desconocido' }, 'LEGACY_IMPORT');
  }
  async commitThesis(ctx: AccessContext, raw: unknown, baselineKind: 'LEGACY_IMPORT' | 'USER_CREATED' = 'LEGACY_IMPORT'): Promise<InvestmentThesis> {
    await this.personal(ctx, true); const input = validate(thesisCommitSchema, raw);
    const queues=thesisQueues.get(this.deps.store)??new Map<string,Promise<void>>(); thesisQueues.set(this.deps.store,queues);
    const previous=queues.get(input.thesisId)??Promise.resolve(); let release!:()=>void; const pending=new Promise<void>((r)=>{release=r;}); queues.set(input.thesisId,pending); await previous;
    try { return await this.deps.store.atomically(async () => {
      const repos = this.deps.store.forWorkspace(ctx); const current = await repos.investmentTheses.get(input.thesisId);
      if (!current || current.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Tesis no encontrada');
      const details = current.thesisDetails;
      if ((details?.headRevisionId ?? null) !== input.expectedHeadRevisionId) throw new DomainError('CONFLICT', 'Head cambió; conserva borrador, refresca y compara');
      if(!details&&baselineKind==='LEGACY_IMPORT'){
        const strategy=await repos.investmentStrategies.get(current.strategyId);
        if(!strategy||JSON.stringify(thesisContentSchema.parse(legacyThesisContent(current,strategy)))!==JSON.stringify(input.content))throw new DomainError('CONFLICT','LEGACY_IMPORT debe preservar primer estado conocido');
      }
      try { validateThesisTransition(details?.content ?? null, input.content, input.reactivate); } catch { throw new DomainError('CONFLICT', 'Reactivación explícita requerida'); }
      const at = this.deps.clock.now().toISOString(), revisionId = this.deps.ids.next();
      const revision = thesisRevisionSchema.parse({ id: revisionId, workspaceId: ctx.workspaceId, thesisId: current.id, revisionNumber: (details?.contentVersion ?? 0) + 1, previousVersion: details?.contentVersion ?? 0, newVersion: (details?.contentVersion ?? 0) + 1, reactivation: input.reactivate, parentRevisionId: details?.headRevisionId ?? null, previousContent: details?.content ?? null, newContent: input.content, reason: input.reason, changeOrigin: !details && baselineKind === 'LEGACY_IMPORT' ? 'LEGACY_IMPORT' : 'USER_EDIT', evidenceRefs: thesisThematicEvidence(input.content,current.assetId,at), researchRunId: null, portfolioRunId: null, reevaluationRunId: null, aiInvolvement: 'NONE', provider: null, model: null, promptVersion: null, createdBy: ctx.userId, createdAt: at, updatedAt: at, version: 1, deletedAt: null, originDeviceId: null });
      const row = touch(current, this.deps.clock, { ...projectThesisContent(input.content,current.currency), thesisDetails: { schemaVersion: 4 as const, content: input.content, originalThesis: details?.originalThesis ?? input.content, originalKind: details?.originalKind ?? baselineKind, headRevisionId: revisionId, contentVersion: revision.newVersion } });
      await repos.investmentTheses.save(row);
      await repos.investmentThesisRevisions.save(revision as InvestmentThesisRevision);
      await recordAudit(this.deps, ctx, repos, 'UPDATE', 'investmentThesis', row.id);
      return row;
    }); } finally { release(); if(queues.get(input.thesisId)===pending)queues.delete(input.thesisId); }
  }
  async associateThesis(ctx: AccessContext, strategyId: string, thesisId: string | null): Promise<InvestmentPositionStrategy> {
    await this.personal(ctx, true);
    return this.deps.store.atomically(async () => {
      const repos = this.deps.store.forWorkspace(ctx), strategy = await repos.investmentStrategies.get(strategyId);
      if (!strategy || strategy.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Estrategia no encontrada');
      if (thesisId) { const thesis = await repos.investmentTheses.get(thesisId); if (!thesis || thesis.deletedAt !== null || thesis.strategyId !== strategyId || thesis.thesisDetails?.content.lifecycleStatus === 'CLOSED') throw new DomainError('VALIDATION_FAILED', 'Tesis efectiva incompatible o CLOSED'); }
      const row = touch(strategy, this.deps.clock, { effectiveThesisId: thesisId }); await repos.investmentStrategies.save(row);
      await recordAudit(this.deps, ctx, repos, 'UPDATE', 'investmentStrategy', row.id); return row;
    });
  }

}

function legacyThesisContent(row:InvestmentThesis,strategy:InvestmentPositionStrategy):ThesisContent {
  return { summary: row.investmentReasons.join('\n') || row.notes || 'Primer estado conocido de tesis legacy', strategy: strategy.strategy, timeHorizon: strategy.timeHorizon, bullCase: row.bullCase, baseCase: row.baseCase, bearCase: row.bearCase, catalysts: row.reviewEvents.map((description, i) => ({ id: `legacy-catalyst-${i}`, description, status: 'PENDING', evidenceRefs: [] })), risks: row.risks.map((description, i) => ({ id: `legacy-risk-${i}`, description, status: 'PENDING', evidenceRefs: [] })), conditions: row.invalidationConditions.map((description, i) => ({ id: `legacy-condition-${i}`, kind: 'QUALITATIVE', description, critical: true, metric: null, operator: null, threshold: null, currency: null, unit: null, period: null, listing: null, confirmations: 1, source: 'LEGACY_IMPORT' })), targets: row.targetPrices.map((value, i) => ({ id: `legacy-target-${i}`, type: 'PRICE', value, currency: row.currency, unit: 'price', listing: null, deadline: null, source: 'LEGACY_IMPORT', createdAt: row.createdAt, status: 'PENDING' })), lifecycleStatus: row.status === 'THESIS_INVALIDATED' ? 'INVALIDATED' : row.status === 'THESIS_WEAKENING' ? 'WEAKENING' : 'ACTIVE', lastAcceptedAssessment: row.status === 'THESIS_UNCHANGED' ? 'UNCHANGED' : row.status === 'THESIS_WEAKENING' ? 'WEAKENING' : row.status === 'THESIS_INVALIDATED' ? 'INVALIDATED' : 'THESIS_STRONGER', nextReviewAt: null };
}
