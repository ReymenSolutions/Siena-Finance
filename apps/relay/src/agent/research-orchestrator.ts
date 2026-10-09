import { randomUUID } from 'node:crypto';
import { AgentProviderError, researchReportSchema, researchQuality, validateResearchReasoning, researchAIOutputSchema, researchTechnicalSection, researchRunSchema } from '@siena/domain';
import type { AgentAIProvider, AgentUsage, ResearchReport, ResearchSectionMeta, ResearchRun } from '@siena/domain';
import type { FmpBasicDevelopmentProvider } from '../market-data/fmp-basic';
import type { RelayStore } from '../store';
import { PersonalAccountDataSource } from './account-data-source';
import { AgentEvidenceRepository } from './repository';
import type { EvidenceCipher } from './repository';
import { buildResearchContext } from './context-builder';
import { RESEARCH_PROMPT_VERSION, RESEARCH_SYSTEM } from './prompts/research-v1';

export interface ResearchOptions {
  readonly market: Pick<FmpBasicDevelopmentProvider, 'getProfile' | 'getEndOfDayPrices' | 'capabilities' | 'getHistoricalSeries'> | null;
  readonly ai: AgentAIProvider;
  readonly model: string | null;
  readonly beforeMarketDispatch?:()=>boolean;
  /** Test injection only. Runtime factory always uses LIVE_DATA. */
  readonly dataOrigin: 'LIVE_DATA' | 'MOCK_TEST_DATA';
}
const unavailable = (reason: string) => ({ meta: { origin: 'UNAVAILABLE' as const, state: 'UNAVAILABLE' as const, source: null, retrievedAt: null, effectiveAt: null, reasons: [reason] }, data: null });
function contextFingerprint(report: ResearchReport): string {
  return JSON.stringify(JSON.parse(buildResearchContext(report)), (key, value: unknown) => {
    if (key === 'retrievedAt') return undefined;
    if (value && typeof value === 'object' && !Array.isArray(value)) return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
    return value === 'CACHED_LIVE_DATA' ? 'LIVE_DATA' : value;
  });
}
const budget = { inputTokenBudget: 7000, outputTokenBudget: 1800, contextBudget: 5500 };
/** Single bounded stockAnalysis operation; no portfolio decisions, tools, jobs or provider fallback. */
export class SienaAgentOrchestrator {
  constructor(private readonly store: RelayStore, private readonly ownerId: string, private readonly cipher: EvidenceCipher, private readonly options: ResearchOptions, private readonly now: () => Date = () => new Date()) {}
  async research(selection: ResearchReport['selection'], assetId: string, analyze: boolean, signal?: AbortSignal): Promise<ResearchReport> {
    const start = this.now();
    const source = new PersonalAccountDataSource(this.store, this.ownerId, (s) => this.cipher.open(s));
    const { asset } = source.validateSelection(selection, assetId);
    if (!asset) throw new Error('Missing authorized asset');
    const refs = source.researchReferences(selection, assetId);
    const at = start.toISOString();
    const localMeta: ResearchSectionMeta = { origin: 'LIVE_DATA', state: 'READY', source: 'siena-personal-records', retrievedAt: at, effectiveAt: asset.updatedAt, reasons: [] };
    const report: ResearchReport = {
      schemaVersion: 2, kind: 'ASSET_RESEARCH', id: randomUUID(), createdAt: at, selection,
      identity: { assetId, symbol: asset.symbol, name: asset.name, quoteCurrency: asset.currency, originalMarket: asset.identity?.originalMarket ?? null, originalTicker: asset.identity?.originalTicker ?? null, underlyingCurrency: asset.identity?.underlyingCurrency ?? null, isin: asset.identity?.isin ?? asset.isin, venues: asset.identity?.holdings.filter((h) => selection.accountIds.includes(h.accountId)) ?? [] },
      sections: {
        profile: unavailable('Perfil no disponible'), history: unavailable('Histórico de cierres no disponible'),
        technical: unavailable('OHLCV ajustado no disponible; el histórico de cierres no alimenta el motor técnico'),
        fundamentals: unavailable('Estados financieros no disponibles con el proveedor configurado'),
        earnings: unavailable('Resultados empresariales no disponibles con el proveedor configurado'), news: unavailable('Noticias no disponibles con el proveedor configurado'), estimates: unavailable('Estimaciones no disponibles con el proveedor configurado'),
        strategy: refs.strategies.length ? { meta: { ...localMeta, effectiveAt: refs.strategies.map((s) => s.updatedAt).sort().at(-1)! }, data: refs.strategies as ResearchReport['sections']['strategy']['data'] } : unavailable('Sin estrategia registrada'),
        thesis: refs.theses.length ? { meta: { ...localMeta, effectiveAt: refs.theses.map((s) => s.updatedAt).sort().at(-1)! }, data: refs.theses as ResearchReport['sections']['thesis']['data'] } : unavailable('Sin tesis registrada'),
      },
      ai: null, aiOrigin: 'UNAVAILABLE', aiState: 'NOT_REQUESTED', aiReason: null, recommendation: 'NO_RECOMMENDATION', recommendationReason: 'Faltan datos críticos para recomendar sobre este activo.', missingCriticalData: [], dataQualityState: 'PARTIAL',
    };
    const mappings = asset.identity?.providerMappings.filter((m) => m.provider === 'fmp-basic-development' && m.representation === 'ORIGINAL');
    const mapping = mappings?.length === 1 ? mappings[0] : null;
    const supported = mapping && asset.identity && ['NASDAQ', 'NYSE', 'NYSE_AMERICAN'].includes(asset.identity.originalMarket) && asset.identity.underlyingCurrency === 'USD' && mapping.currency === 'USD' && mapping.market === asset.identity.originalMarket;
    const market = this.options.market;
    if (supported && market) {
      const instrument = { assetId, providerSymbol: mapping!.symbol, originalMarket: asset.identity!.originalMarket, currency: 'USD', representation: 'ORIGINAL', providerMarket: mapping!.market };
      const meta = (r: { cached: boolean; state: string; source: string; retrievedAt: string; degradedReason: string | null }, effectiveAt: string, maxAge: number): ResearchSectionMeta => {
        const stale = r.state === 'STALE_DATA' || Date.parse(at) - Date.parse(effectiveAt) > maxAge;
        return { origin: this.options.dataOrigin === 'MOCK_TEST_DATA' ? 'MOCK_TEST_DATA' : r.cached ? 'CACHED_LIVE_DATA' : 'LIVE_DATA', state: stale ? 'STALE' : 'READY', source: r.source, retrievedAt: r.retrievedAt, effectiveAt, reasons: stale ? [r.degradedReason ?? 'Evidence exceeds evaluation freshness policy'] : [] };
      };
      const errorReason = (e: unknown) => e instanceof AgentProviderError ? e.code : 'INVALID_DATA';
      if (market.capabilities.has('PROFILE')) {
        try { const r = await market.getProfile(instrument, signal,this.options.beforeMarketDispatch); if (asset.identity?.isin && r.data.isin && asset.identity.isin !== r.data.isin) throw new AgentProviderError('INVALID_DATA', 'research'); report.sections.profile = { meta: meta(r, r.retrievedAt, 86400000), data: r.data }; } catch (e) { report.sections.profile = unavailable(errorReason(e)); }
      } else report.sections.profile = unavailable('Perfil no configurado o no disponible');
      if (market.capabilities.has('ADJUSTED_OHLCV')) {
        try {
          const series = await market.getHistoricalSeries({ symbol: mapping!.symbol, from: new Date(start.getTime() - 400 * 86400000).toISOString().slice(0, 10), to: at.slice(0, 10), ...(signal ? { signal } : {}) });
          if (series.symbol !== mapping!.symbol || series.currency !== mapping!.currency || Date.parse(series.marketTimestamp) > start.getTime()) throw new AgentProviderError('INVALID_DATA', 'research');
          const stale = start.getTime() - Date.parse(series.marketTimestamp) > 4 * 86400000;
          report.sections.technical = researchTechnicalSection(series, { origin: this.options.dataOrigin, state: stale ? 'STALE' : 'READY', source: series.source, retrievedAt: series.retrievedAt, effectiveAt: series.marketTimestamp, reasons: stale ? ['Adjusted history stale'] : [] });
        } catch (e) { report.sections.technical = unavailable(errorReason(e)); }
      }
      if (market.capabilities.has('EOD_HISTORY')) {
        const from = new Date(start.getTime() - 365 * 86400000).toISOString().slice(0, 10);
        try {
          const r = await market.getEndOfDayPrices(instrument, from, at.slice(0, 10), signal,this.options.beforeMarketDispatch);
          const prices = r.data.prices.slice(-1000); const last = prices.at(-1);
          report.sections.history = last ? { meta: meta(r, last.date, 4 * 86400000), data: { currency: r.data.instrument.currency, adjustment: 'UNKNOWN', prices: [...prices] } } : unavailable('Empty EOD history');
        } catch (e) { report.sections.history = unavailable(errorReason(e)); }
      } else report.sections.history = unavailable('Histórico de cierres no configurado o no disponible');
    } else {
      const reasons: string[] = [];
      if (!market) reasons.push('Proveedor de datos de mercado no configurado o no habilitado para este entorno.');
      if (!supported) reasons.push('Falta un mapping explícito del listado original US/USD para FMP; no se infiere desde el ticker local o SIC.');
      report.sections.profile = unavailable(reasons.join(' ')); report.sections.history = unavailable(reasons.join(' '));
    }
    const quality = researchQuality(report); report.missingCriticalData = quality.missing; report.dataQualityState = quality.state;
    researchReportSchema.parse(report);
    if (!analyze) return report; // No provider AI invocation on opening/refreshing Research.
    const inputSnapshot = structuredClone(report);
    let usage: AgentUsage | null = null;
    let attempted = false;
    if (this.options.ai.id === 'unconfigured') { report.aiState = 'UNAVAILABLE'; report.aiReason = 'IA del agente no configurada; la investigación determinista sigue disponible'; }
    else if (Object.values(report.sections).some((s) => s.meta.origin === 'MOCK_TEST_DATA')) { report.aiState = 'UNAVAILABLE'; report.aiReason = 'Mock data cannot be used for visible reasoning'; }
    else {
      try {
        const context = buildResearchContext(report);
        if (context.length > 24000) throw new AgentProviderError('BUDGET_EXCEEDED', this.options.ai.id);
        // Reuse only successful, owner-scoped, same-model/prompt/budget evidence for 15 minutes.
        const fingerprint = contextFingerprint(report);
        const cached = this.store.agentRecentRuns(this.ownerId).flatMap((row) => {
          const parsed = researchRunSchema.safeParse(JSON.parse(this.cipher.open(row.body)));
          if (!parsed.success) return [];
          const run = parsed.data;
          return run.userId === this.ownerId && run.assetId === assetId && run.provider === this.options.ai.id && run.model === this.options.model && run.promptVersion === RESEARCH_PROMPT_VERSION && JSON.stringify(run.budget) === JSON.stringify(budget) && run.validatedOutput.aiState === 'READY' && start.getTime() >= Date.parse(run.createdAt) && start.getTime() - Date.parse(run.createdAt) < 15 * 60000 && JSON.stringify(run.selection) === JSON.stringify(selection) && contextFingerprint(run.inputSnapshot) === fingerprint ? [run] : [];
        })[0];
        if (cached?.validatedOutput.ai) {
          report.ai = validateResearchReasoning(cached.validatedOutput.ai, report); report.aiOrigin = 'CACHED_LIVE_DATA'; report.aiState = 'READY';
          report.recommendation = report.ai.recommendation ?? 'NO_RECOMMENDATION'; report.recommendationReason = report.ai.recommendationReason;
        } else {
        attempted = true;
        const result = await this.options.ai.generateStructured({ operation: 'stockAnalysis', promptVersion: RESEARCH_PROMPT_VERSION, system: RESEARCH_SYSTEM, context, budget, outputSchema: researchAIOutputSchema, ...(signal ? { signal } : {}) });
        usage = result.usage;
        if (usage.inputTokens > budget.inputTokenBudget || usage.outputTokens > budget.outputTokenBudget) throw new AgentProviderError('BUDGET_EXCEEDED', this.options.ai.id);
        report.ai = validateResearchReasoning(result.output, report); report.aiOrigin = 'LIVE_DATA'; report.aiState = 'READY';
        report.recommendation = report.ai.recommendation ?? 'NO_RECOMMENDATION'; report.recommendationReason = report.ai.recommendationReason;
        }
      } catch (e) { report.ai = null; report.aiOrigin = 'UNAVAILABLE'; report.aiState = e instanceof AgentProviderError && e.code === 'NOT_CONFIGURED' ? 'UNAVAILABLE' : 'ERROR'; report.aiReason = e instanceof AgentProviderError ? e.code : 'INVALID_DATA'; }
    }
    const final = researchReportSchema.parse(report);
    const run: ResearchRun = { schemaVersion: 2, kind: 'ASSET_RESEARCH', id: report.id, userId: this.ownerId, selection, assetId, operation: 'stockAnalysis', state: report.aiState === 'ERROR' ? 'FAILED' : report.missingCriticalData.length || report.aiState !== 'READY' ? 'DEGRADED' : 'READY', promptVersion: RESEARCH_PROMPT_VERSION, provider: this.options.ai.id, model: usage?.model ?? this.options.model, budget, inputSnapshot, validatedOutput: final, inputTokens: usage?.inputTokens ?? (attempted ? null : 0), outputTokens: usage?.outputTokens ?? (attempted ? null : 0), cachedTokens: usage?.cachedTokens ?? (attempted ? null : 0), estimatedCostUsd: usage?.estimatedCostUsd ?? null, latencyMs: Math.max(0, this.now().getTime() - start.getTime()), createdAt: at };
    new AgentEvidenceRepository(this.store, this.ownerId, this.cipher).insertResearchRun(run);
    return final;
  }
}
