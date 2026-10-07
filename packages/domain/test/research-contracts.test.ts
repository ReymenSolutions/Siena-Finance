import { expect, it } from 'vitest';
import { researchReportSchema, researchAIOutputSchema, researchQuality, validateResearchReasoning, researchRunSchema } from '../src';
import type { ResearchReport } from '../src';
function report(): ResearchReport {
  const section = { meta: { origin: 'UNAVAILABLE' as const, state: 'UNAVAILABLE' as const, source: null, retrievedAt: null, effectiveAt: null, reasons: ['Unavailable'] }, data: null };
  return { schemaVersion: 2, kind: 'ASSET_RESEARCH', id: 'r', createdAt: '2026-10-07T12:00:00.000Z', selection: { workspaceId: 'w', accountIds: ['a'], baseCurrency: 'USD' }, identity: { assetId: 'asset', symbol: 'AAPL', name: 'Apple', quoteCurrency: 'USD', originalTicker: 'AAPL', originalMarket: 'NASDAQ', underlyingCurrency: 'USD', isin: null, venues: [] }, sections: { profile: section, history: section, technical: section, fundamentals: section, strategy: section, thesis: section, news: section, earnings: section, estimates: section }, ai: null, aiOrigin: 'UNAVAILABLE', aiState: 'NOT_REQUESTED', aiReason: null, recommendation: 'NO_RECOMMENDATION', recommendationReason: 'Missing evidence', missingCriticalData: [], dataQualityState: 'UNAVAILABLE' };
}
function output() {
  return { summary: 'Identidad registrada, análisis incompleto.', positives: [], risks: ['Faltan datos'], technicalAssessment: null, fundamentalAssessment: null, valuationAssessment: null, catalysts: [], bullCase: null, baseCase: null, bearCase: null, thesisImpact: null, recommendation: 'NO_RECOMMENDATION' as const, recommendationReason: 'Datos insuficientes', missingCriticalData: [], dataQualityState: 'UNAVAILABLE' as const, evidenceRefs: ['identity' as const] };
}
it('supports a report without invented price/position/confidence', () => { expect(researchReportSchema.safeParse(report()).success).toBe(true); expect(researchQuality(report()).missing.length).toBeGreaterThan(0); });
it('rejects mock-backed recommendations, arbitrary fields and unavailable data', () => {
  const r = report(); r.recommendation = 'FAVORABLE'; expect(researchReportSchema.safeParse(r).success).toBe(false);
  expect(researchAIOutputSchema.safeParse({ ...output(), confidence: 80, targetPrice: 200 }).success).toBe(false);
  r.recommendation = 'NO_RECOMMENDATION'; r.sections.profile.data = { symbol: 'AAPL', name: 'Apple', currency: 'USD', originalMarket: 'NASDAQ', isin: null };
  expect(researchReportSchema.safeParse(r).success).toBe(false);
});
it('enforces no recommendation and actual missing inputs after model reasoning', () => { const o = validateResearchReasoning({ ...output(), recommendation: 'FAVORABLE' }, report()); expect(o.recommendation).toBe('NO_RECOMMENDATION'); expect(o.missingCriticalData).toContain('technical: sufficient compatible fresh real data'); });
it('rejects invented numbers, unavailable evidence and portfolio assertions', () => {
  for (const raw of [{ ...output(), summary: 'Objetivo 99999' }, { ...output(), evidenceRefs: ['technical'] }, { ...output(), summary: 'BUY now' }, { ...output(), summary: 'Asignación recomendada' }, { ...output(), technicalAssessment: 'Tendencia fuerte' }]) expect(() => validateResearchReasoning(raw, report())).toThrow();
});
it('versioned research evidence accepts absent prices and rejects owner/selection/asset mismatch', () => {
  const r = report(); const run = { schemaVersion: 2, kind: 'ASSET_RESEARCH', id: r.id, userId: 'u', selection: r.selection, assetId: r.identity.assetId, operation: 'stockAnalysis', state: 'DEGRADED', promptVersion: 'research-v1', provider: 'unconfigured', model: null, budget: { inputTokenBudget: 100, outputTokenBudget: 100, contextBudget: 50 }, inputSnapshot: r, validatedOutput: r, inputTokens: 0, outputTokens: 0, cachedTokens: 0, estimatedCostUsd: null, latencyMs: 0, createdAt: r.createdAt };
  expect(researchRunSchema.safeParse(run).success).toBe(true);
  expect(researchRunSchema.safeParse({ ...run, assetId: 'foreign' }).success).toBe(false);
});
