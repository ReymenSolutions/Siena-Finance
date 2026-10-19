import { z } from 'zod';
import { thesisAssessmentSchema, thesisContentSchema, thesisEvidenceSchema } from './thesis-schemas';
import type { ThesisContent, ThesisEvidence } from './thesis-schemas';
export const thesisEvaluationSchema = z.object({ engineVersion: z.literal('thesis-v1'), assessment: thesisAssessmentSchema.nullable(), evaluationState: z.enum(['READY', 'PARTIAL', 'INSUFFICIENT_EVIDENCE']), findings: z.array(z.object({ conditionId: z.string(), status: z.enum(['TRIGGERED', 'NOT_TRIGGERED', 'UNAVAILABLE', 'STALE', 'REQUIRES_USER_REVIEW']), critical: z.boolean(), evidenceRefs: z.array(z.string()), reason: z.string() }).strict()), signals: z.array(z.string()), supportingEvidence: z.array(z.string()), contradictingEvidence: z.array(z.string()), missingCriticalData: z.array(z.string()), suggestedContent: thesisContentSchema.nullable() }).strict();
export type ThesisEvaluation = z.infer<typeof thesisEvaluationSchema>;
export function evaluateThesis(content: ThesisContent, evidence: readonly ThesisEvidence[], assetId: string, at: string, runtime = true): ThesisEvaluation {
  evidence.forEach((e) => thesisEvidenceSchema.parse(e));
  const findings: ThesisEvaluation['findings'] = content.conditions.map((c) => {
    const compatible = evidence.filter((e) => e.assetId === assetId && (c.kind==='TECHNICAL'?e.type==='TECHNICAL_METRIC':e.type==='FUNDAMENTAL_METRIC') && e.metric === c.metric && e.unit === c.unit && (c.currency === null || e.currency === c.currency) && (c.period === null || e.period === c.period) && (c.listing === null || e.listing === c.listing) && e.origin !== 'UNAVAILABLE' && (!runtime || e.origin !== 'MOCK_TEST_DATA'));
    const refs = compatible.map((e) => e.id);
    if (!['FUNDAMENTAL', 'VALUATION', 'TECHNICAL'].includes(c.kind)) return { conditionId: c.id, critical: c.critical, status: 'REQUIRES_USER_REVIEW', evidenceRefs: refs, reason: 'Qualitative/event condition requires human evidence review' };
    const ready = compatible.filter((e) => e.freshness === 'READY' && e.value !== null && e.effectiveAt !== null && Date.parse(e.effectiveAt) <= Date.parse(at) && Date.parse(e.retrievedAt) <= Date.parse(at));
    // One confirmation per period (two downloads of the same period count once; the latest retrieved one is kept); metrics without a period (technical) are told apart by their effective date.
    const unique = [...new Map(ready.sort((a,b)=>a.retrievedAt.localeCompare(b.retrievedAt)).map((e) => [e.period !== null ? `period:${e.period}` : `at:${e.effectiveAt}`, e])).values()].sort((a,b)=>a.effectiveAt!.localeCompare(b.effectiveAt!));
    if (unique.length < c.confirmations && compatible.some((e) => e.freshness === 'STALE')) return { conditionId: c.id, critical: c.critical, status: 'STALE', evidenceRefs: refs, reason: 'Fresh confirmed observations insufficient; stale evidence retained' };
    if (unique.length < c.confirmations || c.threshold === null || c.operator === null) return { conditionId: c.id, critical: c.critical, status: 'UNAVAILABLE', evidenceRefs: refs, reason: 'Compatible confirmed observations unavailable' };
    const triggered = unique.slice(-c.confirmations).every((e) => c.operator === 'LT' ? e.value! < c.threshold! : c.operator === 'LTE' ? e.value! <= c.threshold! : c.operator === 'GT' ? e.value! > c.threshold! : c.operator === 'GTE' ? e.value! >= c.threshold! : e.value === c.threshold);
    return { conditionId: c.id, critical: c.critical, status: triggered ? 'TRIGGERED' : 'NOT_TRIGGERED', evidenceRefs: unique.slice(-c.confirmations).map((e) => e.id), reason: 'Deterministic comparison against explicit condition' };
  });
  const missing = findings.filter((f) => ['UNAVAILABLE', 'STALE', 'REQUIRES_USER_REVIEW'].includes(f.status)).map((f) => f.conditionId);
  const critical = findings.some((f) => f.critical && f.status === 'TRIGGERED');
  const triggered = findings.some((f) => f.status === 'TRIGGERED');
  const sufficient = findings.length > 0 && missing.length === 0;
  return thesisEvaluationSchema.parse({ engineVersion: 'thesis-v1', assessment: sufficient ? critical ? 'INVALIDATED' : triggered ? 'WEAKENING' : 'UNCHANGED' : null, evaluationState: sufficient ? 'READY' : 'INSUFFICIENT_EVIDENCE', findings, signals: [...content.catalysts.filter((c)=>c.status==='MATERIALIZED').map((c)=>`CATALYST_MATERIALIZED:${c.id}`),...content.risks.filter((c)=>c.status==='MATERIALIZED').map((c)=>`RISK_MATERIALIZED:${c.id}`),...(critical ? ['INVALIDATION_TRIGGERED'] : []), ...(triggered ? ['CONDITION_TRIGGERED'] : []), ...(missing.length ? ['CONDITION_UNAVAILABLE'] : []), ...(findings.some((f) => f.status === 'STALE') ? ['STALE_EVIDENCE'] : []), ...(content.nextReviewAt && Date.parse(content.nextReviewAt) <= Date.parse(at) ? ['REVIEW_RECOMMENDED'] : [])], supportingEvidence: findings.filter((f) => f.status === 'NOT_TRIGGERED').flatMap((f) => f.evidenceRefs), contradictingEvidence: findings.filter((f) => f.status === 'TRIGGERED').flatMap((f) => f.evidenceRefs), missingCriticalData: missing.length ? missing : sufficient ? [] : ['No evaluable conditions'], suggestedContent: null });
}
export const thesisAIOutputSchema = z.object({ summary: z.string().min(1).max(4000), assessment: thesisAssessmentSchema.nullable(), evidenceRefs: z.array(z.string()).min(1).max(100), supportingEvidence: z.array(z.string()).max(30), contradictingEvidence: z.array(z.string()).max(30), suggestedChanges: z.array(z.object({ field: z.enum(['summary', 'bullCase', 'baseCase', 'bearCase']), value: z.string().max(4000), reason: z.string().min(1).max(2000), evidenceRefs: z.array(z.string()).min(1).max(30) }).strict()).max(4) }).strict();
export function validateThesisAI(raw: unknown, content: ThesisContent, evidence: readonly ThesisEvidence[], evaluation: ThesisEvaluation) {
  const result = thesisAIOutputSchema.parse(raw); const allowed = new Set(evidence.filter((e) => e.freshness === 'READY' && e.origin !== 'MOCK_TEST_DATA' && e.origin !== 'UNAVAILABLE').map((e) => e.id));
  if ([...result.evidenceRefs, ...result.supportingEvidence, ...result.contradictingEvidence, ...result.suggestedChanges.flatMap((s) => s.evidenceRefs)].some((r) => !allowed.has(r))) throw new Error('Unsupported thesis evidence');
  const numbers = new Set(JSON.stringify([content, evidence, evaluation]).match(/\d+(?:\.\d+)?/g) ?? []);
  if ((JSON.stringify(result).match(/\d+(?:\.\d+)?/g) ?? []).some((n) => !numbers.has(n))) throw new Error('Invented numeric thesis claim');
  if (new Set(result.suggestedChanges.map((s) => s.field)).size !== result.suggestedChanges.length) throw new Error('Duplicate suggested field');
  return { ...result, assessment: evaluation.evaluationState === 'INSUFFICIENT_EVIDENCE' ? null : evaluation.assessment === 'INVALIDATED' ? 'INVALIDATED' as const : result.assessment };
}
export const thesisEvidenceChangeSchema=z.object({metric:z.string(),kind:z.enum(['FUNDAMENTAL','TECHNICAL','VALUATION']),previousRef:z.string(),currentRef:z.string().nullable(),previousValue:z.number().finite().nullable(),currentValue:z.number().finite().nullable(),previousPeriod:z.string().nullable(),currentPeriod:z.string().nullable(),comparisonState:z.enum(['COMPARABLE','PERIOD_CHANGED_REQUIRES_REVIEW','CURRENT_UNAVAILABLE'])}).strict();
export function compareThesisEvidence(previous:readonly ThesisEvidence[],current:readonly ThesisEvidence[]){
 return previous.filter((p)=>p.metric&&['FUNDAMENTAL_METRIC','TECHNICAL_METRIC'].includes(p.type)).flatMap((p)=>{
  const next=current.find((n)=>n.assetId===p.assetId&&n.type===p.type&&n.metric===p.metric&&n.unit===p.unit&&n.currency===p.currency&&n.listing===p.listing);
  if(next&&next.value===p.value&&next.period===p.period)return [];
  return [thesisEvidenceChangeSchema.parse({metric:p.metric,kind:p.type==='TECHNICAL_METRIC'?'TECHNICAL':['pe','forwardPe','ps','evEbitda','peg'].includes(p.metric!)?'VALUATION':'FUNDAMENTAL',previousRef:p.id,currentRef:next?.id??null,previousValue:p.value,currentValue:next?.value??null,previousPeriod:p.period,currentPeriod:next?.period??null,comparisonState:!next?'CURRENT_UNAVAILABLE':p.period!==next.period?'PERIOD_CHANGED_REQUIRES_REVIEW':'COMPARABLE'})];
 });
}
export const thesisReviewRunSchema = z.object({ schemaVersion: z.literal(4), kind: z.literal('THESIS_REVIEW'), id: z.string().min(1).max(64), userId: z.string().min(1).max(64), selection: z.object({ workspaceId: z.string(), accountIds: z.array(z.string()).min(1).max(50), baseCurrency: z.string() }).strict(), thesisId: z.string(), headRevisionId: z.string(), evidenceChanges:z.array(thesisEvidenceChangeSchema).max(100).default([]), operation: z.literal('thesisReview'), requestOperation: z.enum(['REEVALUATE','SUGGEST','COMPARE']), content: thesisContentSchema, evidence: z.array(thesisEvidenceSchema).max(100), deterministic: thesisEvaluationSchema, ai: thesisAIOutputSchema.nullable(), diff: z.array(z.object({ field: z.string(), previous: z.unknown(), next: z.unknown() }).strict()).max(30), promptVersion: z.string(), provider: z.string(), model: z.string().nullable(), budget: z.object({ inputTokenBudget: z.number().int().positive(), contextBudget: z.number().int().positive(), outputTokenBudget: z.number().int().positive() }).strict(), usage: z.object({ provider: z.string(), model: z.string(), inputTokens: z.number().int().nonnegative(), outputTokens: z.number().int().nonnegative(), cachedTokens: z.number().int().nonnegative(), estimatedCostUsd: z.number().finite().nonnegative().nullable(), latencyMs: z.number().int().nonnegative() }).strict().nullable(), inputTokens:z.number().int().nonnegative().nullable(),outputTokens:z.number().int().nonnegative().nullable(),cachedTokens:z.number().int().nonnegative().nullable(),aiState: z.enum(['NOT_REQUESTED','READY','UNAVAILABLE','ERROR']), validation: z.string(), createdAt: z.string().datetime() }).strict().superRefine((r,ctx) => { if ((r.ai !== null) !== (r.aiState === 'READY') || r.aiState === 'READY' && (!r.usage || r.usage.inputTokens > r.budget.inputTokenBudget || r.usage.outputTokens > r.budget.outputTokenBudget)) ctx.addIssue({ code: 'custom', message: 'Invalid AI state/budget' }); });
export type ThesisReviewRun = z.infer<typeof thesisReviewRunSchema>;

/** Redaction cannot clear a known critical condition. A fresh compatible clear review can. */
export function thesisReviewBlocksIncrease(content:ThesisContent,reviews:readonly ThesisReviewRun[],at:string){
 const matching=reviews.filter((r)=>Date.parse(r.createdAt)<=Date.parse(at)&&JSON.stringify(r.content.conditions)===JSON.stringify(content.conditions)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id));
 for(const review of matching){
  const critical=review.deterministic.findings.filter((f)=>f.critical);
  if(Date.parse(at)-Date.parse(review.createdAt)<=4*86400000&&critical.length&&critical.every((f)=>f.status==='NOT_TRIGGERED'))return false;
  if(review.deterministic.signals.includes('INVALIDATION_TRIGGERED'))return true;
 }
 return false;
}
