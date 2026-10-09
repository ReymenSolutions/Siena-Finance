import type { ResearchReport, PortfolioReport, ThesisContent, ThesisEvidence, ThesisEvaluation, InvestmentThesisRevision } from '@siena/domain';

/** Bounded asset evidence only, never ledger/cash/allocation/credentials. Text is untrusted data. */
export function buildResearchContext(report: ResearchReport): string {
  const { identity, sections, missingCriticalData, dataQualityState } = report;
  const { profile, history, technical, fundamentals, strategy, thesis } = sections;
  return JSON.stringify({
    identity, profile, priceHistory: { meta: history.meta, data: history.data ? { currency: history.data.currency, adjustment: history.data.adjustment, prices: history.data.prices.slice(-30) } : null },
    technical, fundamentals,
    strategy: { meta: strategy.meta, data: strategy.data?.slice(0, 3).map((s) => ({ strategy: s.strategy, timeHorizon: s.timeHorizon, riskLevel: s.riskLevel })) ?? null },
    thesis: { meta: thesis.meta, data: thesis.data?.slice(0, 2).map((t) => ({ status: t.status, reasons: t.investmentReasons.slice(0, 3).map((v) => v.slice(0, 300)), bullCase: t.bullCase.slice(0, 400), baseCase: t.baseCase.slice(0, 400), bearCase: t.bearCase.slice(0, 400) })) ?? null },
    missingCriticalData, dataQualityState,
  });
}

/** Portfolio summary only: no ledger, raw candles or user credentials. */
export function buildPortfolioContext(report: PortfolioReport, research: readonly ResearchReport[], evidenceIds: readonly string[]): string {
  return JSON.stringify({ selection: report.selection, asOf: report.createdAt, cashKind: report.cashKind, cash: report.cash, analytics: report.analytics, policy: report.policy, risk: report.risk,
    positions: report.positions.slice(0, 50).map((p) => ({ assetId: p.assetId, accountId: p.accountId, quantity: p.quantity, currentAllocation: p.currentAllocationBps, identityVerified: p.identityVerified, originalMarket: p.originalMarket, holdingVenue: p.holdingVenue, strategy: p.strategy, targetAllocationBps: p.targetAllocationBps, thesisStatus: p.thesisStatus, thesisContext: p.thesisContext, thesisLifecycle: p.thesisLifecycle, thesisRevisionId: p.thesisRevisionId, priceState: p.priceState })),
    research: research.slice(0, 10).map((r) => ({ assetId: r.identity.assetId, createdAt: r.createdAt, quality: r.dataQualityState, missingCriticalData: r.missingCriticalData, fundamentals: r.sections.fundamentals.data, technical: r.sections.technical.data, thesis: r.sections.thesis.data?.slice(0, 2).map((t) => ({ id: t.id, status: t.status })) })), evidenceIds, missingCriticalData: report.missingCriticalData });
}

/** One current thesis + last revision + selected evidence; never indiscriminate history. */
export function buildThesisContext(content:ThesisContent,last:Pick<InvestmentThesisRevision,'reason'|'previousContent'>|undefined,evidence:ThesisEvidence[],deterministic:ThesisEvaluation,diff:unknown,operation:string,evidenceChanges:unknown=[]){
 const compact=(c:ThesisContent)=>({...c,thematicResearch:c.thematicResearch?{trend:c.thematicResearch.trend,summary:c.thematicResearch.aiSummary,missingData:c.thematicResearch.missingData}:null});
 return JSON.stringify({content:compact(content),lastRevision:last?{reason:last.reason,previousContent:last.previousContent?compact(last.previousContent):null}:null,evidence,evidenceChanges,deterministic,diff,operation});
}
