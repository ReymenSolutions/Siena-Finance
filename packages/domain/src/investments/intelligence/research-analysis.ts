import type { HistoricalSeries } from '../../market/intelligence-provider';
import type { ResearchReport, ResearchSectionMeta } from './research-schemas';
import { analyzeTechnicals } from './technical-engine';
import type { FundamentalInput } from './fundamental-engine';
import { analyzeFundamentals } from './fundamental-engine';

/** Shared integration boundary for future compatible datasets. Never fabricates OHLCV. */
export function researchTechnicalSection(series: HistoricalSeries, meta: ResearchSectionMeta): ResearchReport['sections']['technical'] {
  const a = analyzeTechnicals(series);
  if (a.state === 'INSUFFICIENT_DATA') return { meta: { origin: 'UNAVAILABLE', state: 'UNAVAILABLE', source: null, retrievedAt: null, effectiveAt: null, reasons: [...a.missing] }, data: null };
  return { meta: { ...meta, state: meta.state === 'STALE' ? 'STALE' : a.state === 'READY' ? 'READY' : 'PARTIAL', reasons: [...meta.reasons, ...a.missing] }, data: { adjustment:series.adjustment==='UNADJUSTED'?undefined:series.adjustment,ema20:a.ema20,ema50:a.ema50,relativeVolume:a.relativeVolume,averageVolume20:a.averageVolume20,momentum20Pct:a.momentum20Pct,drawdownPct:a.drawdownPct,distanceFromAthPct:a.distanceFromAthPct,high52Week:a.high52Week,low52Week:a.low52Week,breakout:a.breakout,pullback:a.pullback,consolidation:a.consolidation,engineVersion: a.engineVersion, state: a.state, observations: a.observations, primaryTrend: a.primaryTrend, sma20: a.sma20, sma50: a.sma50, sma200: a.sma200, rsi14: a.rsi14, macd: a.macd, atr14: a.atr14, supportLevels: [...a.supportLevels], resistanceLevels: [...a.resistanceLevels], missing: [...a.missing] } };
}
export function researchFundamentalSection(input: FundamentalInput, meta: ResearchSectionMeta): ResearchReport['sections']['fundamentals'] {
  const a = analyzeFundamentals(input);
  if (a.state === 'UNAVAILABLE') return { meta: { origin: 'UNAVAILABLE', state: 'UNAVAILABLE', source: null, retrievedAt: null, effectiveAt: null, reasons: [a.reason ?? 'Financial statements unavailable'] }, data: null };
  return { meta: { ...meta, state: meta.state === 'STALE' ? 'STALE' : a.state, reasons: [...meta.reasons, ...a.missing] }, data: { engineVersion: a.engineVersion, state: a.state, currency: a.currency, asOf: a.asOf, basis: a.basis, periodEnd: a.periodEnd, peerMedians:a.peerMedians, metrics: a.metrics, missing: a.missing } };
}
