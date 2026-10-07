import type { ResearchReport } from '@siena/domain';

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
