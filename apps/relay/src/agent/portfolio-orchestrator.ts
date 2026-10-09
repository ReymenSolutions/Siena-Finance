import { randomUUID } from 'node:crypto';
import { AgentProviderError, buildPortfolioReport, evaluatePortfolioRisk, decidePortfolio, thesisReviewRunSchema, thesisReviewBlocksIncrease, portfolioCandidateSchema, portfolioReportSchema, portfolioRunSchema, portfolioProposalSchema, researchQuality, researchRunSchema, parseFixed8, multiplyToMinor, DomainError, selectionKey } from '@siena/domain';
import type { PortfolioReport, PortfolioInput, AgentUsage, ResearchReport } from '@siena/domain';
import type { RelayStore } from '../store';
import { PersonalAccountDataSource } from './account-data-source';
import { AgentEvidenceRepository } from './repository';
import type { EvidenceCipher } from './repository';
import type { ResearchOptions } from './research-orchestrator';
import { buildPortfolioContext } from './context-builder';
import { PORTFOLIO_PROMPT_VERSION, PORTFOLIO_SYSTEM } from './prompts/portfolio-v1';
const budget = { inputTokenBudget: 9000, outputTokenBudget: 2500, contextBudget: 6500 };
/** No provider discovery, tools or automatic proposals. Preview is entirely deterministic. */
export class PortfolioOrchestrator {
  constructor(private readonly store: RelayStore, private readonly ownerId: string, private readonly cipher: EvidenceCipher, private readonly options: ResearchOptions, private readonly now: () => Date = () => new Date()) {}
  async portfolio(selection: PortfolioReport['selection'], analyze: boolean, signal?: AbortSignal, supplementalQuotes: NonNullable<PortfolioInput['quotes']> = []): Promise<PortfolioReport> {
    const at = this.now().toISOString(); selection = { ...selection, accountIds: [...selection.accountIds].sort() };
    const source = new PersonalAccountDataSource(this.store, this.ownerId, (s) => this.cipher.open(s));
    const input = source.portfolioInput(selection, randomUUID(), at);
    const repo = new AgentEvidenceRepository(this.store, this.ownerId, this.cipher);
    const assetIds = new Set<string>([...input.investmentTransactions.filter((t) => selection.accountIds.includes(t.accountId) && t.deletedAt === null).flatMap((t) => t.assetId ? [t.assetId] : []), ...input.strategies.filter((s) => s.accountId && selection.accountIds.includes(s.accountId)).map((s) => s.assetId)]);
    const seen = new Set<string>(); const research: ResearchReport[] = [];
    for (const row of this.store.agentRecentRuns(this.ownerId)) {
      const parsed = researchRunSchema.safeParse(JSON.parse(this.cipher.open(row.body)));
      if (!parsed.success) continue; const run = parsed.data;
      if (run.userId === this.ownerId && assetIds.has(run.assetId) && !seen.has(run.assetId) && selectionKey(run.selection) === selectionKey(selection) && research.length < 50) { research.push(run.validatedOutput); seen.add(run.assetId); }
    }
    const quotes: NonNullable<PortfolioInput['quotes']>[number][] = [];
    const liquidity: NonNullable<PortfolioInput['liquidity']>[number][] = [];
    for (const r of research) {
      const asset = input.assets.find((a) => a.id === r.identity.assetId);
      const history = r.sections.history, price = history.data?.prices.at(-1);
      const mapping = asset?.identity?.providerMappings.find((m) => m.provider === history.meta.source && m.representation === 'ORIGINAL' && m.currency === asset.currency && m.market === asset.identity?.originalMarket);
      if (asset && mapping && price && history.data?.currency === asset.currency && ['LIVE_DATA', 'CACHED_LIVE_DATA'].includes(history.meta.origin)) {
        const observations = history.data.prices.slice(-30).filter((v) => Number.isSafeInteger(v.volume) && v.volume > 0);
        if (observations.length >= 20) liquidity.push({ assetId: asset.id, currency: asset.currency, averageDailyTurnoverMinor: (observations.reduce((s, v) => s + multiplyToMinor(parseFixed8(v.volume), parseFixed8(v.price), asset.currency), 0n) / BigInt(observations.length)).toString(), observations: observations.length, asOf: price.date, source: history.meta.source! });
        quotes.push({ assetId: asset.id, currency: asset.currency, price: price.price, at: price.date, source: history.meta.source!, origin: 'CACHED_LIVE_DATA', executable: true });
      }
    }
    // Internal Monitoring evidence only; HTTP clients cannot supply this argument.
    for(const q of supplementalQuotes){const asset=input.assets.find(a=>a.id===q.assetId),identity=asset?.identity;if(q.origin==='MOCK_TEST_DATA'||Date.parse(q.at)>Date.parse(at)||!identity||q.currency!==asset?.currency||!identity.providerMappings.some(m=>m.provider===q.source&&m.representation==='ORIGINAL'&&m.currency===q.currency&&m.market===identity.originalMarket&&m.verifiedAt<=at))throw new DomainError('VALIDATION_FAILED','Incompatible supplemental quote');quotes.push(q);}
    const report = buildPortfolioReport({ ...input, quotes, liquidity });
    const reviews=this.store.agentRecentRuns(this.ownerId).flatMap((stored)=>{const parsed=thesisReviewRunSchema.safeParse(JSON.parse(this.cipher.open(stored.body)));return parsed.success&&parsed.data.userId===this.ownerId&&parsed.data.selection.workspaceId===selection.workspaceId?[parsed.data]:[];});
    for(const p of report.positions){const thesis=input.theses.find((t)=>t.id===p.thesisId);if(thesis?.thesisDetails)p.thesisInvalidationTriggered=thesisReviewBlocksIncrease(thesis.thesisDetails.content,reviews.filter((r)=>r.thesisId===thesis.id),at);}

    report.risk = evaluatePortfolioRisk(report);
    if (!analyze) return portfolioReportSchema.parse(report);
    const inputSnapshot = structuredClone(report); let usage: AgentUsage | null = null; let attempted = false; let candidate = null;
    const evidence = ['portfolio:summary', ...report.risk.hardRules.map((r) => `risk:${r}`), ...report.positions.filter((p) => (p.thesisStatus === 'THESIS_INVALIDATED' || p.thesisStatus === 'THESIS_WEAKENING') && p.thesisLifecycle !== 'CLOSED').map((p) => `thesis:${p.thesisId}`)];
    for (const r of research) if (!researchQuality(r).missing.length && Object.values(r.sections).every((s) => s.meta.origin !== 'MOCK_TEST_DATA') && Date.parse(at) - Date.parse(r.createdAt) <= 4 * 86400000 && r.sections.history.meta.effectiveAt && Date.parse(at) - Date.parse(r.sections.history.meta.effectiveAt) <= 4 * 86400000) evidence.push(`research:${r.identity.assetId}:complete`);
    if (this.options.ai.id === 'unconfigured') { report.aiState = 'UNAVAILABLE'; report.aiReason = 'AI key/model unavailable; deterministic analytics/risk remain available'; }
    else if (report.positions.some((p) => p.priceOrigin === 'MOCK_TEST_DATA')) { report.aiState = 'UNAVAILABLE'; report.aiReason = 'Test evidence cannot enter runtime reasoning'; }
    else {
      try {
        const context = buildPortfolioContext(report, research, evidence);
        if (context.length > budget.contextBudget * 3 || report.positions.length > 50) throw new AgentProviderError('BUDGET_EXCEEDED', this.options.ai.id);
        attempted = true;
        const response = await this.options.ai.generateStructured({ operation: 'portfolioAnalysis', promptVersion: PORTFOLIO_PROMPT_VERSION, system: PORTFOLIO_SYSTEM, context, budget, outputSchema: portfolioCandidateSchema, ...(signal ? { signal } : {}) });
        usage = response.usage;
        if (usage.inputTokens > budget.inputTokenBudget || usage.outputTokens > budget.outputTokenBudget) throw new AgentProviderError('BUDGET_EXCEEDED', this.options.ai.id);
        candidate = portfolioCandidateSchema.parse(response.output);
        report.decision = decidePortfolio(candidate, report, evidence, context); report.aiState = 'READY'; report.aiOrigin = 'LIVE_DATA';
      } catch (error) { candidate = null; report.decision = null; report.aiState = 'ERROR'; report.aiOrigin = 'UNAVAILABLE'; report.aiReason = error instanceof AgentProviderError ? error.code : 'INVALID_DATA'; }
    }
    if (!report.decision) report.decision = decidePortfolio({ overallAssessment: 'Deterministic portfolio analytics. AI recommendations unavailable.', portfolioRisks: [], concentrationIssues: [], diversificationIssues: [], positionRecommendations: [] }, report, evidence);
    const final = portfolioReportSchema.parse(report);
    const run = portfolioRunSchema.parse({ schemaVersion: 3, kind: 'PORTFOLIO_ANALYSIS', id: report.id, userId: this.ownerId, selection, operation: 'portfolioAnalysis', state: report.aiState === 'ERROR' ? 'FAILED' : report.aiState === 'READY' && report.dataQualityState === 'READY' ? 'READY' : 'DEGRADED', promptVersion: PORTFOLIO_PROMPT_VERSION, provider: this.options.ai.id, model: usage?.model ?? this.options.model, budget, inputSnapshot, candidate, validatedOutput: final, inputTokens: usage?.inputTokens ?? (attempted ? null : 0), outputTokens: usage?.outputTokens ?? (attempted ? null : 0), cachedTokens: usage?.cachedTokens ?? (attempted ? null : 0), estimatedCostUsd: usage?.estimatedCostUsd ?? null, createdAt: at });
    repo.insertPortfolioRun(run); return final;
  }
  createProposal(input: { selection: PortfolioReport['selection']; runId: string; assetId: string; accountId: string; idempotencyKey: string }) {
    new PersonalAccountDataSource(this.store, this.ownerId, (s) => this.cipher.open(s)).validateSelection(input.selection, input.assetId);
    const row = this.store.agentRun(this.ownerId, input.runId); if (!row) throw new DomainError('NOT_FOUND', 'Run no encontrado');
    const run = portfolioRunSchema.parse(JSON.parse(this.cipher.open(row.body))); const at = this.now().toISOString();
    if (selectionKey(run.selection) !== selectionKey(input.selection)) throw new DomainError('FORBIDDEN', 'Selección distinta');
    const action = run.validatedOutput.decision?.proposedActions.find((a) => a.assetId === input.assetId && a.accountId === input.accountId);
    if (!action) throw new DomainError('VALIDATION_FAILED', 'Acción no elegible para propuesta');
    const duplicate = this.store.agentProposalByKey(this.ownerId, input.idempotencyKey);
    if (duplicate) { const parsed = portfolioProposalSchema.safeParse(JSON.parse(this.cipher.open(duplicate.body))); if (!parsed.success) throw new DomainError('CONFLICT', 'Idempotency key pertenece a otra variante'); const old = parsed.data; if (old.runId !== input.runId || old.assetId !== input.assetId || old.accountId !== input.accountId) throw new DomainError('CONFLICT', 'Idempotency key reutilizada'); return old; }
    const proposal = portfolioProposalSchema.parse({ schemaVersion: 3, kind: 'PORTFOLIO_POSITION', id: randomUUID(), userId: this.ownerId, selection: run.selection, assetId: input.assetId, accountId: input.accountId, runId: run.id, output: action, confidence: null, dataSnapshot: run.validatedOutput, status: 'PENDING', createdAt: at, expiresAt: new Date(Date.parse(run.createdAt) + 15 * 60000).toISOString(), decisionAt: null, idempotencyKey: input.idempotencyKey });
    return new AgentEvidenceRepository(this.store, this.ownerId, this.cipher).insertPortfolioProposal(proposal);
  }
}
