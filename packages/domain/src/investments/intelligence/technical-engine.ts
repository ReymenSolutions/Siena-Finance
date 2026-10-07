import { DomainError } from '../../shared/errors';
import type { HistoricalSeries } from '../../market/intelligence-provider';
import { historicalSeriesSchema } from '../../market/intelligence-provider';

function mean(values: readonly number[]): number { return values.reduce((s, n) => s + n, 0) / values.length; }
function lastMean(values: readonly number[], period: number): number | null {
  return values.length < period ? null : mean(values.slice(-period));
}
/** SMA-seeded EMA; each prefix uses only observations already available. */
export function emaSeries(values: readonly number[], period: number): (number | null)[] {
  if (!Number.isInteger(period) || period < 1) throw new DomainError('VALIDATION_FAILED', 'Periodo inválido');
  let previous: number | null = null;
  return values.map((value, i) => {
    if (!Number.isFinite(value)) throw new DomainError('VALIDATION_FAILED', 'Serie inválida');
    if (i < period - 1) return null;
    previous = previous === null ? mean(values.slice(0, period)) : value * (2 / (period + 1)) + previous * (1 - 2 / (period + 1));
    return previous;
  });
}
/** Wilder smoothing; flat series has neutral RSI 50, never NaN. */
export function rsi(values: readonly number[], period = 14): number | null {
  if (!Number.isInteger(period) || period < 1 || values.some((v) => !Number.isFinite(v))) throw new DomainError('VALIDATION_FAILED', 'Serie inválida');
  if (values.length <= period) return null;
  let gains = 0; let losses = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i]! - values[i - 1]!;
    gains += Math.max(0, d); losses += Math.max(0, -d);
  }
  gains /= period; losses /= period;
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i]! - values[i - 1]!;
    gains = (gains * (period - 1) + Math.max(0, d)) / period;
    losses = (losses * (period - 1) + Math.max(0, -d)) / period;
  }
  return losses === 0 ? gains === 0 ? 50 : 100 : 100 - 100 / (1 + gains / losses);
}
function atr(bars: HistoricalSeries['candles'], period = 14): number | null {
  if (bars.length <= period) return null;
  const ranges = bars.slice(1).map((b, i) => Math.max(Number(b.high) - Number(b.low), Math.abs(Number(b.high) - Number(bars[i]!.close)), Math.abs(Number(b.low) - Number(bars[i]!.close))));
  let result = mean(ranges.slice(0, period));
  for (const tr of ranges.slice(period)) result = (result * (period - 1) + tr) / period;
  return result;
}
export interface TechnicalAnalysis {
  readonly engineVersion: 'technical-v1';
  readonly state: 'READY' | 'PARTIAL_DATA' | 'INSUFFICIENT_DATA';
  readonly source: string; readonly retrievedAt: string; readonly marketTimestamp: string;
  readonly adjustment: HistoricalSeries['adjustment']; readonly observations: number;
  readonly sma20: number | null; readonly sma50: number | null; readonly sma200: number | null;
  readonly ema20: number | null; readonly ema50: number | null;
  readonly rsi14: number | null; readonly macd: number | null; readonly macdSignal: number | null;
  readonly atr14: number | null;
  readonly bollinger: { lower: number; middle: number; upper: number } | null;
  readonly averageVolume20: number | null; readonly relativeVolume: number | null;
  readonly high52Week: number | null; readonly low52Week: number | null;
  readonly distanceFromAthPct: number | null;
  readonly momentum20Pct: number | null; readonly drawdownPct: number | null; readonly maxDrawdownPct: number | null;
  readonly primaryTrend: 'BULLISH' | 'BEARISH' | 'SIDEWAYS' | 'UNKNOWN';
  readonly secondaryTrend: 'BULLISH' | 'BEARISH' | 'SIDEWAYS' | 'UNKNOWN';
  readonly supportLevels: readonly number[]; readonly resistanceLevels: readonly number[];
  readonly breakout: boolean | null; readonly pullback: boolean | null; readonly consolidation: boolean | null;
  readonly overbought: boolean | null; readonly oversold: boolean | null;
  readonly missing: readonly string[];
}
/** No scores, trading advice, LLM calls or cash calculations. Staleness is evaluated by caller. */
export function analyzeTechnicals(raw: HistoricalSeries): TechnicalAnalysis {
  const parsed = historicalSeriesSchema.safeParse(raw);
  if (!parsed.success) throw new DomainError('VALIDATION_FAILED', 'Histórico OHLCV inválido');
  const series = parsed.data;
  const bars = series.adjustment === 'UNADJUSTED' ? [] : series.candles;
  const closes = bars.map((b) => Number(b.close)); const latest = closes.at(-1) ?? null;
  const sma20 = lastMean(closes, 20); const sma50 = lastMean(closes, 50); const sma200 = lastMean(closes, 200);
  const ema20 = emaSeries(closes, 20).at(-1) ?? null; const ema50 = emaSeries(closes, 50).at(-1) ?? null;
  const rsi14 = rsi(closes);
  const fast = emaSeries(closes, 12); const slow = emaSeries(closes, 26);
  const macds = slow.flatMap((s, i) => s === null ? [] : [fast[i]! - s]);
  const macd = macds.at(-1) ?? null; const macdSignal = emaSeries(macds, 9).at(-1) ?? null;
  const atr14 = atr(bars);
  const sd = sma20 === null ? null : Math.sqrt(mean(closes.slice(-20).map((v) => (v - sma20) ** 2)));
  const bollinger = sma20 === null || sd === null ? null : { middle: sma20, lower: sma20 - 2 * sd, upper: sma20 + 2 * sd };
  // Relative volume denominator excludes today's volume; no look-ahead or self-dilution.
  const averageVolume20 = bars.length < 21 ? null : mean(bars.slice(-21, -1).map((b) => b.volume));
  const relativeVolume = !averageVolume20 ? null : bars.at(-1)!.volume / averageVolume20;
  const cutoff = bars.length ? new Date(Date.parse(bars.at(-1)!.date) - 365 * 86400000).toISOString().slice(0, 10) : '';
  const yearCovered = bars.length > 0 && (series.fullListingHistory || bars[0]!.date <= cutoff);
  const yearBars = bars.filter((b) => b.date >= cutoff);
  const high52Week = yearCovered ? Math.max(...yearBars.map((b) => Number(b.high))) : null;
  const low52Week = yearCovered ? Math.min(...yearBars.map((b) => Number(b.low))) : null;
  const ath = series.fullListingHistory && bars.length ? Math.max(...bars.map((b) => Number(b.high))) : null;
  const distanceFromAthPct = ath === null || latest === null ? null : (latest / ath - 1) * 100;
  const momentum20Pct = closes.length < 21 ? null : (latest! / closes.at(-21)! - 1) * 100;
  let peak = 0; let worst = 0;
  for (const close of closes) { peak = Math.max(peak, close); worst = Math.min(worst, (close / peak - 1) * 100); }
  const drawdownPct = latest === null ? null : (latest / peak - 1) * 100;
  const supports: number[] = []; const resistances: number[] = [];
  for (let i = 2; i < bars.length - 2; i++) {
    const neighbors = [bars[i - 2]!, bars[i - 1]!, bars[i + 1]!, bars[i + 2]!];
    const low = Number(bars[i]!.low); const high = Number(bars[i]!.high);
    if (neighbors.every((b) => Number(b.low) > low) && latest !== null && low < latest) supports.push(low);
    if (neighbors.every((b) => Number(b.high) < high) && latest !== null && high > latest) resistances.push(high);
  }
  const trend = (short: number | null, long: number | null): TechnicalAnalysis['primaryTrend'] =>
    short === null || long === null ? 'UNKNOWN' : Math.abs(short / long - 1) < 0.01 ? 'SIDEWAYS' : short > long ? 'BULLISH' : 'BEARISH';
  const previous20 = bars.slice(-21, -1);
  const breakout = bars.length < 21 ? null : latest! > Math.max(...previous20.map((b) => Number(b.high)));
  const consolidation = bollinger === null || latest === null ? null : (bollinger.upper - bollinger.lower) / latest < 0.04;
  const primaryTrend = trend(sma50, sma200); const secondaryTrend = trend(ema20, ema50);
  const pullback = primaryTrend === 'UNKNOWN' || ema20 === null || latest === null ? null : primaryTrend === 'BULLISH' && latest < ema20 && latest > sma200!;
  const required = { sma20, sma50, sma200, ema20, ema50, rsi14, macd, macdSignal, atr14, bollinger, averageVolume20, relativeVolume, high52Week, low52Week };
  const missing = Object.entries(required).filter(([, v]) => v === null).map(([k]) => k);
  if (!series.fullListingHistory) missing.push('fullListingHistory');
  if (series.adjustment === 'UNADJUSTED') missing.push('adjustedOHLCV');
  return {
    engineVersion: 'technical-v1', state: bars.length < 15 ? 'INSUFFICIENT_DATA' : missing.length ? 'PARTIAL_DATA' : 'READY',
    source: series.source, retrievedAt: series.retrievedAt, marketTimestamp: series.marketTimestamp, adjustment: series.adjustment,
    observations: bars.length, sma20, sma50, sma200, ema20, ema50, rsi14, macd, macdSignal, atr14, bollinger,
    averageVolume20, relativeVolume, high52Week, low52Week, distanceFromAthPct, momentum20Pct,
    drawdownPct, maxDrawdownPct: bars.length ? worst : null, primaryTrend, secondaryTrend,
    supportLevels: [...new Set(supports)].sort((a, b) => b - a).slice(0, 3),
    resistanceLevels: [...new Set(resistances)].sort((a, b) => a - b).slice(0, 3),
    breakout, pullback, consolidation, overbought: rsi14 === null ? null : rsi14 >= 70,
    oversold: rsi14 === null ? null : rsi14 <= 30, missing,
  };
}
