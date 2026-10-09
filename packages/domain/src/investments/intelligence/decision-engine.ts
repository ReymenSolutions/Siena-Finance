import { portfolioCandidateSchema, portfolioDecisionSchema } from './portfolio-schemas';
import type { PortfolioReport, PortfolioDecision } from './portfolio-schemas';
import { constrainPositionSize } from './position-sizing';
/** AI cannot set weights, limits, confidence, price, targets or thesis state. */
export function decidePortfolio(raw: unknown, report: PortfolioReport, evidenceIds: readonly string[], context = ''): PortfolioDecision {
  const candidate = portfolioCandidateSchema.parse(raw);
  const allowedNumbers = new Set((JSON.stringify(report) + context).match(/\d+(?:\.\d+)?/g) ?? []);
  const prose = JSON.stringify([candidate.overallAssessment, candidate.portfolioRisks, candidate.concentrationIssues, candidate.diversificationIssues, candidate.positionRecommendations.map((r) => r.rationale)]);
  if (/\b(target price|price target|confidence|probability|precio objetivo|confianza|probabilidad)\b/i.test(prose) || (prose.match(/\d+(?:\.\d+)?/g) ?? []).some((n) => !allowedNumbers.has(n))) throw new Error('Unsupported numerical assessment');
  const seen = new Set<string>();
  const overrides: string[] = []; const accountSpent = new Map<string, bigint>(); let totalSpent = 0n;
  const economicSpent = new Map<string, bigint>(), sectorSpent = new Map<string, bigint>(); let highRiskSpent = 0n;
  const recommendations: PortfolioDecision['positionRecommendations'] = candidate.positionRecommendations.map((c) => {
    const key = `${c.accountId}:${c.assetId}`;
    if (seen.has(key)) throw new Error('Duplicate action'); seen.add(key);
    const p = report.positions.find((p) => p.assetId === c.assetId && p.accountId === c.accountId);
    if (!p || !report.selection.accountIds.includes(c.accountId)) throw new Error('Foreign position');
    if (c.evidence.some((e) => !evidenceIds.includes(e))) throw new Error('Unverified evidence reference');
    const boundary = report.risk.boundaries.find((b) => b.assetId === c.assetId && b.accountId === c.accountId)!;
    const increase = c.action === 'BUY' || c.action === 'ADD'; const decrease = c.action === 'REDUCE' || c.action === 'EXIT';
    const reasons = increase ? [...boundary.reasons] : [];
    if (increase && (p.thesisInvalidationTriggered || p.thesisContext === 'AMBIGUOUS' || ['INVALIDATED','WEAKENING','UNDER_REVIEW','CLOSED'].includes(p.thesisLifecycle ?? '') || p.thesisStatus === 'THESIS_INVALIDATED' || p.thesisStatus === 'THESIS_WEAKENING')) reasons.push('EFFECTIVE_THESIS_REQUIRES_RESOLUTION');
    const assetEvidence = c.evidence.some((e) => e.startsWith(`research:${p.assetId}:`)) || (c.action === 'REDUCE' || c.action === 'EXIT') && c.evidence.some((e) => e === `risk:POSITION_LIMIT:${p.economicKey}` && report.risk.hardRules.includes(`POSITION_LIMIT:${p.economicKey}`) || e === `thesis:${p.thesisId}` && (p.thesisStatus === 'THESIS_INVALIDATED' || p.thesisStatus === 'THESIS_WEAKENING') && p.thesisLifecycle !== 'CLOSED');
    if (!assetEvidence) reasons.push('ASSET_RESEARCH_EVIDENCE_REQUIRED');
    if (increase && (c.action === 'BUY' ? p.quantity !== '0' : p.quantity === '0')) reasons.push('ACTION_POSITION_MISMATCH');
    if ((decrease || c.action === 'HOLD') && p.quantity === '0') reasons.push('NO_POSITION');
    const targetAmount = p.targetAllocationBps === null ? null : (BigInt(report.analytics.totalValueMinor ?? '0') * BigInt(p.targetAllocationBps) / 10000n - BigInt(p.value?.convertedMinor ?? '0'));
    if (increase && targetAmount === null) reasons.push('EXPLICIT_TARGET_REQUIRED_FOR_SUGGESTED_SIZE');
    const targetRequest = targetAmount === null ? null : (targetAmount > 0n ? targetAmount : 0n).toString();
    const size = increase ? constrainPositionSize(boundary, targetRequest === null ? null : c.requestedSizeMinor === null || BigInt(c.requestedSizeMinor) > BigInt(targetRequest) ? targetRequest : c.requestedSizeMinor) : null;
    let eligible = reasons.length === 0 && (increase ? size !== null && BigInt(size) > 0n : decrease && p.executableQuote && p.priceState === 'READY' && p.value?.fxState === 'READY');
    if (increase && size === null) reasons.push('NO_EXPLICIT_SIZE');
    if (eligible && increase) {
      const amount = BigInt(size!); const cash = BigInt(report.analytics.cashMinor ?? '0'); const total = BigInt(report.analytics.totalValueMinor ?? '0');
      const reserve = report.policy.reserve.kind === 'PERCENTAGE' ? (total * BigInt(report.policy.reserve.minCashReserveBps) + 9999n) / 10000n : BigInt(report.policy.reserve.amountMinor);
      const accountCash = BigInt(report.cash.find((x) => x.accountId === p.accountId)?.value.convertedMinor ?? '0');
      const economic = BigInt(report.analytics.allocations.find((x) => x.key === p.economicKey)?.valueMinor ?? '0');
      const sector = BigInt(report.analytics.sectors.find((x) => x.key === p.sector)?.valueMinor ?? '0');
      const highRisk = report.positions.filter((x) => x.riskLevel === 'HIGH' || x.riskLevel === 'VERY_HIGH').reduce((s, x) => s + BigInt(x.value?.convertedMinor ?? '0'), 0n);
      const high = p.riskLevel === 'HIGH' || p.riskLevel === 'VERY_HIGH';
      if (totalSpent + amount > cash - reserve || (accountSpent.get(p.accountId) ?? 0n) + amount > accountCash || economic + (economicSpent.get(p.economicKey) ?? 0n) + amount > total * BigInt(Math.min(report.policy.maxSinglePositionBps, p.maxPositionSizeBps ?? 10000)) / 10000n || sector + (sectorSpent.get(p.sector ?? '') ?? 0n) + amount > total * BigInt(report.policy.maxSectorExposureBps) / 10000n || high && highRisk + highRiskSpent + amount > total * BigInt(report.policy.maxHighRiskExposureBps) / 10000n) { eligible = false; reasons.push('COMBINED_ACTION_LIMIT'); }
      else { totalSpent += amount; accountSpent.set(p.accountId, (accountSpent.get(p.accountId) ?? 0n) + amount); economicSpent.set(p.economicKey, (economicSpent.get(p.economicKey) ?? 0n) + amount); sectorSpent.set(p.sector ?? '', (sectorSpent.get(p.sector ?? '') ?? 0n) + amount); if (high) highRiskSpent += amount; }
    }
    if (increase && size !== null && c.requestedSizeMinor !== null && size !== c.requestedSizeMinor) overrides.push(`${key}:SIZE_CAPPED:${size}`);
    if (decrease && !eligible && !reasons.length) reasons.push('STALE_OR_UNVERIFIED_SIZING; analytical reduction retained, proposal blocked');
    if (reasons.length) overrides.push(`${key}:${reasons.join(',')}`);
    return { ...c, currentAllocation: p.currentAllocationBps, allowedAllocationRange: boundary.allowedAllocationRange, suggestedAllocationRange: boundary.suggestedAllocationRange, thesisImpact: p.thesisStatus, confidence: null, validatedSizeMinor: eligible ? size : null, proposalEligible: eligible, reasons };
  });
  const validated = recommendations.filter((r) => !r.reasons.length || (r.action === 'REDUCE' || r.action === 'EXIT') && r.reasons.every((v) => v.startsWith('STALE_OR_UNVERIFIED')));
  return portfolioDecisionSchema.parse({ ...candidate, positionRecommendations: validated, proposedActions: recommendations.filter((r) => r.proposalEligible), blockedActions: recommendations.filter((r) => r.reasons.length), riskOverrides: overrides, missingCriticalData: [...new Set([...report.missingCriticalData, ...recommendations.flatMap((r) => r.reasons.filter((v) => /UNKNOWN|REQUIRED|UNAVAILABLE|UNVERIFIED|INCOMPLETE/.test(v)))])], dataQualityState: report.dataQualityState, recommendation: validated.length ? 'RECOMMENDATIONS_AVAILABLE' : 'NO_RECOMMENDATION' });
}
