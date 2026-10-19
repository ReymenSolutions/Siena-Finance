import { buildThesisContext } from './context-builder';
import { createHash, randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { investmentThesisRowSchema, investmentStrategyRowSchema, thesisRevisionSchema, thesisReviewRequestSchema, thesisAIOutputSchema, thesisReviewRunSchema, evaluateThesis, validateThesisAI, compareThesis, compareThesisEvidence, researchRunSchema, portfolioRunSchema, DomainError, AgentProviderError } from '@siena/domain';
import type { ThesisEvidence, AgentUsage } from '@siena/domain';
import type { RelayStore } from '../store';
import type { EvidenceCipher } from './repository';
import type { ResearchOptions } from './research-orchestrator';
import { inPersonalScope, PersonalAccountDataSource } from './account-data-source';
import { THESIS_PROMPT_VERSION, THESIS_SYSTEM } from './prompts/thesis-v1';
export { THESIS_PROMPT_VERSION } from './prompts/thesis-v1';

export class ThesisOrchestrator {
  constructor(private readonly store: RelayStore, private readonly owner: string, private readonly cipher: EvidenceCipher, private readonly options: ResearchOptions, private readonly now: () => Date = () => new Date(), private readonly configuredBudget = { inputTokenBudget: 7000, contextBudget: 5000, outputTokenBudget: 2000 }) {}
  read(selection: z.infer<typeof thesisReviewRequestSchema>['selection'], thesisId: string) {
    const stored = this.store.accountRow(this.owner, 'investmentTheses', thesisId);
    if (!stored || stored.deleted) throw new DomainError('NOT_FOUND', 'Tesis no encontrada');
    const thesis = inPersonalScope(investmentThesisRowSchema.parse(JSON.parse(this.cipher.open(stored.body))), selection.workspaceId);
    new PersonalAccountDataSource(this.store, this.owner, this.cipher.open).validateSelection(selection, thesis.assetId);
    if (thesis.workspaceId !== selection.workspaceId || thesis.accountId && !selection.accountIds.includes(thesis.accountId)) throw new DomainError('FORBIDDEN', 'Tesis fuera de selección');
    const revisions = this.store.accountRowsForTable(this.owner,'investmentThesisRevisions').filter((r) => !r.deleted).flatMap((r) => { const parsed = thesisRevisionSchema.parse(JSON.parse(this.cipher.open(r.body))); return parsed.thesisId === thesisId ? [inPersonalScope(parsed, thesis.workspaceId)] : []; }).sort((a, b) => a.revisionNumber - b.revisionNumber);
    return { thesis, revisions };
  }
  async review(raw: unknown, signal?: AbortSignal, persist = true) {
    const request = thesisReviewRequestSchema.parse(raw); if(!persist&&request.useAI)throw new DomainError('FORBIDDEN','Background evaluation cannot invoke AI'); const { thesis, revisions } = this.read(request.selection, request.thesisId);
    if (!thesis.thesisDetails || thesis.thesisDetails.headRevisionId !== request.expectedHeadRevisionId) throw new DomainError('CONFLICT', 'Head cambió; refresca y compara');
    const at = this.now().toISOString(), content = thesis.thesisDetails.content, evidence: ThesisEvidence[] = [];
    const runs = this.store.agentRecentRuns(this.owner);
    let researchMatched = false;
    // AI-003: a condition with several confirmations needs one observation per period, so older retained runs of the
    // same asset also contribute (only the metrics the conditions use, newest first, at most 12 runs).
    const conditionMetrics = new Set(content.conditions.flatMap((c) => (c.metric ? [c.metric] : [])));
    let matchedRuns = 0;
    for (const stored of runs) {
      const run = researchRunSchema.safeParse(JSON.parse(this.cipher.open(stored.body)));
      if (!run.success || Date.parse(run.data.createdAt)>Date.parse(at) || run.data.userId !== this.owner || run.data.assetId !== thesis.assetId || run.data.selection.workspaceId !== thesis.workspaceId || thesis.accountId && !run.data.selection.accountIds.includes(thesis.accountId) || request.researchRunId && request.researchRunId !== run.data.id) continue;
      researchMatched = true; const report = run.data.validatedOutput;
      for (const key of ['fundamentals', 'technical', 'history'] as const) {
        const s = report.sections[key]; if (!s.data || !s.meta.retrievedAt || !s.meta.source || s.meta.origin === 'MOCK_TEST_DATA') continue;
        const effective = s.meta.effectiveAt ? new Date(s.meta.effectiveAt).toISOString() : null;
        const isOld = effective === null || Date.parse(effective)>Date.parse(at) || Date.parse(at) - Date.parse(effective) > (key === 'fundamentals' ? 180 : 4) * 86400000;
        const metrics: Record<string, number | null> = key === 'fundamentals' ? report.sections.fundamentals.data!.metrics : key === 'technical' ? Object.fromEntries(Object.entries(report.sections.technical.data!).filter(([, v]) => typeof v === 'number' || v === null)) as Record<string, number | null> : { price: Number(report.sections.history.data!.prices.at(-1)?.price ?? NaN) };
        // Present normalized metrics can be evaluable even when unrelated section metrics are missing.
        // Basic reference history stays partial and never becomes technical evidence.
        for (const [metric, value] of Object.entries(metrics)) {
          if (value === null || !Number.isFinite(value)) continue;
          if (matchedRuns > 0 && (!conditionMetrics.has(metric) || evidence.length >= 100)) continue;
          const unit = metric.endsWith('Pct') ? 'percent' : metric.endsWith('Pp') ? 'percentage_points' : ['pe','forwardPe','ps','evEbitda','debtEbitda','peg'].includes(metric) ? 'ratio' : key === 'technical' && metric === 'rsi14' ? 'index' : metric==='observations'?'count':'currency';
          // Price-only Basic is reference data, never sufficient for technical invalidation.
          evidence.push({ id:createHash('sha256').update(`${run.data.id}:${key}:${metric}`).digest('hex'), type: key === 'fundamentals' ? 'FUNDAMENTAL_METRIC' : key === 'technical' ? 'TECHNICAL_METRIC' : 'RESEARCH', source: s.meta.source, reference: `sections.${key}.${metric}`, runId: run.data.id, assetId: thesis.assetId, metric, value, currency: unit === 'currency' ? key==='fundamentals'?report.sections.fundamentals.data!.currency:report.identity.quoteCurrency : null, unit, period: key === 'fundamentals' ? report.sections.fundamentals.data!.periodEnd : null, listing: report.identity.originalMarket, effectiveAt: effective, retrievedAt: s.meta.retrievedAt, freshness: isOld ? 'STALE' : key === 'history' ? 'PARTIAL' : s.meta.state==='PARTIAL'?'READY':s.meta.state, origin:'CACHED_LIVE_DATA', qualityReason: key === 'history' ? 'EOD reference; adjustment UNKNOWN' : s.meta.reasons.join(';') || null });
        }
      }
      if (request.researchRunId || ++matchedRuns >= 12) break;
    }
    if (request.researchRunId && !researchMatched) throw new DomainError('NOT_FOUND', 'Research evidence no disponible/autorizada');
    if (request.portfolioRunId) {
      const stored = this.store.agentRun(this.owner, request.portfolioRunId); const run = stored ? portfolioRunSchema.safeParse(JSON.parse(this.cipher.open(stored.body))) : null;
      if (!run?.success || run.data.selection.workspaceId !== thesis.workspaceId || run.data.userId !== this.owner) throw new DomainError('NOT_FOUND', 'Portfolio evidence no disponible');
      const p = run.data.validatedOutput.positions.find((p) => p.assetId === thesis.assetId && (!thesis.accountId || p.accountId === thesis.accountId));
      if (!p) throw new DomainError('NOT_FOUND', 'Posición no incluida');
      evidence.push({ id: `${run.data.id}:allocation`, type: 'PORTFOLIO_CONTEXT', source: 'SIENA_LEDGER', reference: 'currentAllocationBps', runId: run.data.id, assetId: thesis.assetId, metric: 'allocationBps', value: p.currentAllocationBps, unit: 'bps', currency: null, period: null, listing: null, effectiveAt: run.data.createdAt, retrievedAt: at, freshness: run.data.validatedOutput.cursor === this.store.accountLedgerCursor(this.owner) && Date.parse(at) - Date.parse(run.data.createdAt) <= 15 * 60000 ? 'READY' : 'STALE', origin: 'CACHED_LIVE_DATA', qualityReason: 'ACCOUNTING_CASH/ledger context only, no broker certification' });
    }
    const deterministic = evaluateThesis(content, evidence, thesis.assetId, at);
    const strategyStored = this.store.accountRow(this.owner, 'investmentStrategies', thesis.strategyId);
    if (strategyStored) { const strategy = investmentStrategyRowSchema.parse(JSON.parse(this.cipher.open(strategyStored.body))); if (strategy.strategy !== content.strategy || JSON.stringify(strategy.timeHorizon) !== JSON.stringify(content.timeHorizon)) deterministic.signals.push('STRATEGY_HORIZON_MISMATCH'); }
    const last = revisions.at(-1);
    const priorReview=runs.flatMap((stored)=>{const r=thesisReviewRunSchema.safeParse(JSON.parse(this.cipher.open(stored.body)));return r.success&&r.data.userId===this.owner&&r.data.thesisId===thesis.id&&Date.parse(r.data.createdAt)<=Date.parse(at)?[r.data]:[];})[0];
    const evidenceChanges=compareThesisEvidence(priorReview?.evidence??last?.evidenceRefs??[],evidence);
    if(evidenceChanges.length)deterministic.signals.push('RESEARCH_EVIDENCE_CHANGED');

    const chosen=request.compareRevisionIds?request.compareRevisionIds.map((id)=>revisions.find((r)=>r.id===id)):null; if(chosen?.some((r)=>!r))throw new DomainError('NOT_FOUND','Revisión de comparación no encontrada');
    const previous=chosen?.[0]?.newContent??last?.previousContent??content, next=chosen?.[1]?.newContent??content;
    const diff = compareThesis(previous, next); let attempted=false; let ai = null, usage: AgentUsage | null = null; let aiState: 'NOT_REQUESTED' | 'READY' | 'UNAVAILABLE' | 'ERROR' = 'NOT_REQUESTED'; let validation = 'DETERMINISTIC_ONLY';
    if (request.useAI) {
      if (this.options.ai.id === 'unconfigured') { aiState = 'UNAVAILABLE'; validation = 'AI_NOT_CONFIGURED'; }
      else if (!evidence.some((e) => e.freshness === 'READY')) { aiState = 'UNAVAILABLE'; validation = 'COMPATIBLE_EVIDENCE_UNAVAILABLE'; }
      else { try {
        const context = buildThesisContext(content,last,evidence,deterministic,diff,request.operation,evidenceChanges);
        if (context.length > this.configuredBudget.contextBudget * 3) throw new AgentProviderError('BUDGET_EXCEEDED', this.options.ai.id);
        attempted=true; const response = await this.options.ai.generateStructured({ operation: 'thesisReview', promptVersion: THESIS_PROMPT_VERSION, system: THESIS_SYSTEM, context, budget: this.configuredBudget, outputSchema: thesisAIOutputSchema, ...(signal ? { signal } : {}) }); usage = response.usage;
        if (usage.inputTokens > this.configuredBudget.inputTokenBudget || usage.outputTokens > this.configuredBudget.outputTokenBudget) throw new AgentProviderError('BUDGET_EXCEEDED', this.options.ai.id);
        ai = validateThesisAI(response.output, content, evidence, deterministic); aiState = 'READY'; validation = 'VALIDATED_EVIDENCE_AND_DIFF';
      } catch (e) { aiState = 'ERROR'; validation = e instanceof AgentProviderError ? e.code : 'INVALID_AI_OUTPUT'; } }
    }
    const run = thesisReviewRunSchema.parse({ schemaVersion: 4, kind: 'THESIS_REVIEW', id: randomUUID(), userId: this.owner, selection: request.selection, thesisId: thesis.id, headRevisionId: thesis.thesisDetails.headRevisionId, operation: 'thesisReview', requestOperation: request.operation, content, evidence, evidenceChanges, deterministic, ai, diff, promptVersion: THESIS_PROMPT_VERSION, provider: this.options.ai.id, model: usage?.model ?? this.options.model, budget: this.configuredBudget, usage,inputTokens:usage?.inputTokens??(attempted?null:0),outputTokens:usage?.outputTokens??(attempted?null:0),cachedTokens:usage?.cachedTokens??(attempted?null:0), aiState, validation, createdAt: at });
    if(persist)this.store.insertAgentRun(this.owner, run.id, at, this.cipher.seal(JSON.stringify(run))); return run;
  }
}
