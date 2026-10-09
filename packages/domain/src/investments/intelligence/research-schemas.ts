import { z } from 'zod';
import { marketDecimalSchema, marketInstantSchema } from '../../market/intelligence-provider';
import { brokerageSelectionSchema, investmentStrategyRowSchema, investmentThesisRowSchema } from './schemas';
import { agentBudgetSchema } from '../../agent/ai-provider';

export const RESEARCH_ORIGINS = ['LIVE_DATA', 'CACHED_LIVE_DATA', 'MOCK_TEST_DATA', 'UNAVAILABLE'] as const;
export const RESEARCH_STATES = ['READY', 'PARTIAL', 'UNAVAILABLE', 'STALE'] as const;
export const researchSectionMetaSchema = z.object({
  origin: z.enum(RESEARCH_ORIGINS), state: z.enum(RESEARCH_STATES), source: z.string().max(80).nullable(),
  retrievedAt: marketInstantSchema.nullable(), effectiveAt: z.string().max(40).nullable(),
  reasons: z.array(z.string().min(1).max(240)).max(30),
}).strict().superRefine((s, ctx) => {
  if (s.origin === 'UNAVAILABLE' && s.state !== 'UNAVAILABLE' || s.origin !== 'UNAVAILABLE' && (!s.source || !s.retrievedAt)) ctx.addIssue({ code: 'custom', message: 'Invalid provenance' });
});
export type ResearchSectionMeta = z.infer<typeof researchSectionMetaSchema>;
const section = <T extends z.ZodType>(data: T) => z.object({ meta: researchSectionMetaSchema, data: data.nullable() }).strict();
const text = z.string().min(1).max(2000);
const texts = z.array(text).max(12);
export const researchAIOutputSchema = z.object({
  summary: text, positives: texts, risks: texts,
  technicalAssessment: text.nullable(), fundamentalAssessment: text.nullable(), valuationAssessment: text.nullable(),
  catalysts: texts, bullCase: text.nullable(), baseCase: text.nullable(), bearCase: text.nullable(), thesisImpact: text.nullable(),
  /** Asset assessment only: never BUY/HOLD/SELL, target, confidence or portfolio allocation. */
  recommendation: z.enum(['FAVORABLE', 'MIXED', 'UNFAVORABLE', 'NO_RECOMMENDATION']).nullable(),
  recommendationReason: text, missingCriticalData: texts, dataQualityState: z.enum(RESEARCH_STATES),
  evidenceRefs: z.array(z.enum(['identity', 'profile', 'history', 'technical', 'fundamentals', 'strategy', 'thesis'])).min(1).max(7),
}).strict();
export type ResearchAIOutput = z.infer<typeof researchAIOutputSchema>;
export const researchRequestSchema = z.object({ selection: brokerageSelectionSchema, assetId: z.string().min(1).max(64) }).strict();
const profile = z.object({ symbol: z.string().max(32), name: z.string().max(240), currency: z.string().max(8), originalMarket: z.string().max(40), isin: z.string().max(32).nullable() }).strict();
const history = z.object({ currency: z.string().max(8), adjustment: z.literal('UNKNOWN'), prices: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), price: marketDecimalSchema, volume: z.number().finite().nonnegative() }).strict()).max(1000) }).strict();
const technical = z.object({ adjustment:z.enum(['SPLIT_ADJUSTED','TOTAL_RETURN_ADJUSTED']).optional(), ema20:z.number().finite().nullable().optional(),ema50:z.number().finite().nullable().optional(),relativeVolume:z.number().finite().nullable().optional(),averageVolume20:z.number().finite().nullable().optional(),momentum20Pct:z.number().finite().nullable().optional(),drawdownPct:z.number().finite().nullable().optional(),distanceFromAthPct:z.number().finite().nullable().optional(),high52Week:z.number().finite().nullable().optional(),low52Week:z.number().finite().nullable().optional(),breakout:z.boolean().nullable().optional(),pullback:z.boolean().nullable().optional(),consolidation:z.boolean().nullable().optional(),engineVersion: z.literal('technical-v1'), state: z.enum(['READY', 'PARTIAL_DATA', 'INSUFFICIENT_DATA']), observations: z.number().int().nonnegative(), primaryTrend: z.enum(['BULLISH', 'BEARISH', 'SIDEWAYS', 'UNKNOWN']), sma20: z.number().finite().nullable(), sma50: z.number().finite().nullable(), sma200: z.number().finite().nullable(), rsi14: z.number().finite().nullable(), macd: z.number().finite().nullable(), atr14: z.number().finite().nullable(), supportLevels: z.array(z.number().finite()).max(20), resistanceLevels: z.array(z.number().finite()).max(20), missing: z.array(z.string().max(120)).max(40) }).strict();
const fundamentals = z.object({ peerMedians:z.record(z.string().max(80),z.number().finite().nullable()).optional(), engineVersion: z.literal('fundamental-v1'), state: z.enum(['READY', 'PARTIAL', 'UNAVAILABLE']), currency: z.string().max(8), asOf: marketInstantSchema, basis: z.string().max(40), periodEnd: z.string().nullable(), metrics: z.record(z.string().max(80), z.number().finite().nullable()), missing: z.array(z.string().max(80)).max(40) }).strict();
export const researchReportSchema = z.object({
  schemaVersion: z.literal(2), kind: z.literal('ASSET_RESEARCH'), id: z.string().min(1).max(64), createdAt: marketInstantSchema,
  selection: brokerageSelectionSchema,
  identity: z.object({ assetId: z.string().min(1).max(64), symbol: z.string().max(32), name: z.string().max(240), quoteCurrency: z.string().max(8), originalTicker: z.string().max(32).nullable(), originalMarket: z.string().max(40).nullable(), underlyingCurrency: z.string().max(8).nullable(), isin: z.string().max(32).nullable(), venues: z.array(z.object({ accountId: z.string().max(64), venue: z.string().max(20), localSymbol: z.string().max(32).nullable(), quoteCurrency: z.string().max(8) }).strict()).max(50) }).strict(),
  sections: z.object({
    profile: section(profile), history: section(history), technical: section(technical), fundamentals: section(fundamentals),
    strategy: section(z.array(investmentStrategyRowSchema).max(50)), thesis: section(z.array(investmentThesisRowSchema).max(30)),
    news: section(z.array(z.object({ title: text, url: z.string().url().max(1000) }).strict()).max(20)),
    earnings: section(z.array(z.object({ date: z.string(), actualEps: z.string().nullable(), estimatedEps: z.string().nullable() }).strict()).max(40)),
    estimates: section(z.array(z.object({ period: z.string().max(40), eps: z.string().nullable() }).strict()).max(40)),
  }).strict(),
  ai: researchAIOutputSchema.nullable(), aiOrigin: z.enum(RESEARCH_ORIGINS), aiState: z.enum(['NOT_REQUESTED', 'READY', 'UNAVAILABLE', 'ERROR']),
  aiReason: z.string().max(240).nullable(), recommendation: z.enum(['FAVORABLE', 'MIXED', 'UNFAVORABLE', 'NO_RECOMMENDATION']),
  recommendationReason: text, missingCriticalData: texts, dataQualityState: z.enum(RESEARCH_STATES),
}).strict().superRefine((r, ctx) => {
  for (const s of Object.values(r.sections)) if ((s.meta.state === 'UNAVAILABLE') !== (s.data === null)) ctx.addIssue({ code: 'custom', message: 'Unavailable section must not contain data' });
  if ((r.ai === null) !== (r.aiOrigin === 'UNAVAILABLE')) ctx.addIssue({ code: 'custom', message: 'AI provenance mismatch' });
  if ((r.aiState === 'READY') !== (r.ai !== null)) ctx.addIssue({ code: 'custom', message: 'AI state mismatch' });
  if (r.recommendation !== 'NO_RECOMMENDATION' && (r.missingCriticalData.length > 0 || !r.ai || !r.identity.originalMarket || ['history', 'technical', 'fundamentals', 'earnings'].some((key) => { const section = r.sections[key as keyof typeof r.sections]; return !section.data || section.meta.state !== 'READY'; }))) ctx.addIssue({ code: 'custom', message: 'Critical evidence missing' });
  if (r.ai && (r.ai.recommendation !== null && r.ai.recommendation !== r.recommendation || r.ai.dataQualityState !== r.dataQualityState || JSON.stringify(r.ai.missingCriticalData) !== JSON.stringify(r.missingCriticalData))) ctx.addIssue({ code: 'custom', message: 'AI report mismatch' });
  if (Object.values(r.sections).some((s) => s.meta.origin === 'MOCK_TEST_DATA') && r.recommendation !== 'NO_RECOMMENDATION') ctx.addIssue({ code: 'custom', message: 'Mock data cannot produce a recommendation' });
});
export type ResearchReport = z.infer<typeof researchReportSchema>;
export const researchRunSchema = z.object({
  schemaVersion: z.literal(2), kind: z.literal('ASSET_RESEARCH'), id: z.string().min(1).max(64), userId: z.string().min(1).max(64),
  selection: brokerageSelectionSchema, assetId: z.string().min(1).max(64), operation: z.literal('stockAnalysis'),
  state: z.enum(['READY', 'DEGRADED', 'FAILED']), promptVersion: z.string().min(1).max(80),
  provider: z.string().min(1).max(80), model: z.string().max(120).nullable(), budget: agentBudgetSchema,
  inputSnapshot: researchReportSchema, validatedOutput: researchReportSchema,
  inputTokens: z.number().int().min(0).max(1000000).nullable(), outputTokens: z.number().int().min(0).max(1000000).nullable(),
  cachedTokens: z.number().int().min(0).max(1000000).nullable(), estimatedCostUsd: z.number().finite().nonnegative().nullable(),
  latencyMs: z.number().int().nonnegative(), createdAt: marketInstantSchema,
}).strict().superRefine((r, ctx) => {
  if (r.inputSnapshot.ai !== null || r.assetId !== r.inputSnapshot.identity.assetId || r.assetId !== r.validatedOutput.identity.assetId || r.id !== r.validatedOutput.id || JSON.stringify(r.selection) !== JSON.stringify(r.inputSnapshot.selection) || JSON.stringify(r.selection) !== JSON.stringify(r.validatedOutput.selection)) ctx.addIssue({ code: 'custom', message: 'Research evidence mismatch' });
  if (JSON.stringify(r.inputSnapshot.sections) !== JSON.stringify(r.validatedOutput.sections) || JSON.stringify(r.inputSnapshot.identity) !== JSON.stringify(r.validatedOutput.identity)) ctx.addIssue({ code: 'custom', message: 'Input evidence changed' });
  if (r.state === 'READY' && (r.inputTokens === null || r.outputTokens === null || r.inputTokens > r.budget.inputTokenBudget || r.outputTokens > r.budget.outputTokenBudget)) ctx.addIssue({ code: 'custom', message: 'Budget exceeded' });
});
export type ResearchRun = z.infer<typeof researchRunSchema>;
