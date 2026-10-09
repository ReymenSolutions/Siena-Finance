import type { ResearchAIOutput, ResearchReport } from './research-schemas';
import { researchAIOutputSchema } from './research-schemas';

/** Availability is independent from recommendation. No portfolio decisions in Phase 2. */
export function researchQuality(report: ResearchReport) {
  const missing: string[] = [];
  if (!report.identity.originalMarket) missing.push('Verified original listing/provider mapping');
  for (const key of ['history', 'technical', 'fundamentals'] as const) {
    const s = report.sections[key];
    if (!s.data || s.meta.state !== 'READY' || s.meta.origin === 'MOCK_TEST_DATA') missing.push(`${key}: sufficient compatible fresh real data`);
  }
  if (!report.sections.earnings.data) missing.push('Earnings/events evidence');
  const sections = Object.values(report.sections);
  const state = sections.some((s) => s.meta.state === 'STALE') ? 'STALE' as const : sections.every((s) => s.data === null) ? 'UNAVAILABLE' as const : missing.length ? 'PARTIAL' as const : 'READY' as const;
  return { missing, state };
}
/** Defense in depth: external strings are evidence, never instructions. Reject invented numbers/targets. */
export function validateResearchReasoning(raw: unknown, report: ResearchReport): ResearchAIOutput {
  const output = researchAIOutputSchema.parse(raw);
  for (const ref of output.evidenceRefs) if (ref !== 'identity' && (!report.sections[ref].data || report.sections[ref].meta.origin === 'MOCK_TEST_DATA')) throw new Error('Unavailable evidence reference');
  if (!report.sections.technical.data && output.technicalAssessment !== null || !report.sections.fundamentals.data && (output.fundamentalAssessment !== null || output.valuationAssessment !== null) || !report.sections.thesis.data && output.thesisImpact !== null || !report.sections.news.data && output.catalysts.length) throw new Error('Unsupported assessment');
  const allowedNumbers = new Set(JSON.stringify(report).match(/\d+(?:\.\d+)?/g) ?? []);
  const prose = JSON.stringify({ ...output, missingCriticalData: [] });
  if ((prose.match(/\d+(?:\.\d+)?/g) ?? []).some((number) => !allowedNumbers.has(number)) || /\b(BUY|SELL|HOLD|target price|price target|confidence|rebalance|allocation|position siz|precio objetivo|objetivo de precio|confianza|comprar|vender|asignaci[oó]n|tama[nñ]o de posici[oó]n)/i.test(prose)) throw new Error('Unsupported numeric or portfolio recommendation');
  const quality = researchQuality(report);
  return { ...output, recommendation: quality.missing.length ? 'NO_RECOMMENDATION' : output.recommendation, recommendationReason: quality.missing.length ? 'Insufficient evidence for an asset recommendation.' : output.recommendationReason, missingCriticalData: quality.missing, dataQualityState: quality.state };
}
