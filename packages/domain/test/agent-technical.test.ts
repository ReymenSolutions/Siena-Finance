import { describe, expect, it } from 'vitest';
import { analyzeTechnicals, emaSeries, historicalSeriesSchema, rsi } from '../src';
import type { HistoricalSeries } from '../src';

function series(prices: number[], overrides: Partial<HistoricalSeries> = {}): HistoricalSeries {
  const candles = prices.map((p, i) => ({ date: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), open: String(p), close: String(p), high: String(p + 1), low: String(p - 1), volume: 100 }));
  return { symbol: 'TEST', currency: 'USD', source: 'fixture', retrievedAt: '2026-10-07T12:00:00Z', marketTimestamp: '2026-10-07T11:00:00Z', adjustment: 'SPLIT_ADJUSTED', fullListingHistory: false, candles, ...overrides };
}
describe('technical-v1 deterministic indicators', () => {
  it('matches Wilder reference RSI and neutral/one-direction cases', () => {
    const prices = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28];
    expect(rsi(prices)).toBeCloseTo(70.464135, 5);
    expect(rsi([...prices, 46])).toBeCloseTo(66.249619, 5);
    expect(rsi(Array(15).fill(20))).toBe(50);
    expect(rsi(Array.from({ length: 15 }, (_, i) => i + 1))).toBe(100);
    expect(rsi(Array.from({ length: 15 }, (_, i) => 20 - i))).toBe(0);
  });
  it('SMA seeds EMA without using future observations', () => {
    expect(emaSeries([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
    expect(emaSeries([1, 2, 3, 4, 99], 3).slice(0, 4)).toEqual([null, null, 2, 3]);
  });
  it('computes SMA/EMA/MACD/ATR/Bollinger on a constant series', () => {
    const t = analyzeTechnicals(series(Array(400).fill(100), { fullListingHistory: true }));
    expect(t.state).toBe('READY');
    expect([t.sma20, t.sma50, t.sma200, t.ema20, t.ema50]).toEqual([100, 100, 100, 100, 100]);
    expect([t.macd, t.macdSignal]).toEqual([0, 0]);
    expect(t.atr14).toBe(2);
    expect(t.bollinger).toEqual({ lower: 100, middle: 100, upper: 100 });
    expect(t.high52Week).toBe(101); expect(t.low52Week).toBe(99);
    expect(t.drawdownPct).toBe(0); expect(t.maxDrawdownPct).toBe(0);
    expect(t.distanceFromAthPct).toBeCloseTo(-0.990099, 5);
    expect(t.primaryTrend).toBe('SIDEWAYS');
    expect(t.consolidation).toBe(true); expect(t.breakout).toBe(false);
  });
  it('uses prior volume, distinguishes zero volume and range from all-time history', () => {
    const s = series(Array(60).fill(100));
    s.candles.at(-1)!.volume = 300;
    const t = analyzeTechnicals(s);
    expect(t.averageVolume20).toBe(100); expect(t.relativeVolume).toBe(3);
    expect(t.high52Week).toBeNull(); expect(t.distanceFromAthPct).toBeNull();
    expect(t.missing).toContain('fullListingHistory');
    expect(analyzeTechnicals({ ...s, candles: s.candles.map((b) => ({ ...b, volume: 0 })) }).relativeVolume).toBeNull();
  });
  it('exposes partial data and rejects unadjusted history instead of split-induced signals', () => {
    const short = analyzeTechnicals(series([100, 101]));
    expect(short.state).toBe('INSUFFICIENT_DATA'); expect(short.rsi14).toBeNull(); expect(short.macdSignal).toBeNull();
    const split = analyzeTechnicals(series([...Array(20).fill(100), ...Array(20).fill(50)], { adjustment: 'UNADJUSTED' }));
    expect(split.observations).toBe(0); expect(split.missing).toContain('adjustedOHLCV'); expect(split.drawdownPct).toBeNull();
  });
  it('calculates observed drawdown and does not label limited history ATH', () => {
    const t = analyzeTechnicals(series([100, 120, 90, 110]));
    expect(t.maxDrawdownPct).toBe(-25); expect(t.drawdownPct).toBeCloseTo(-8.333333, 5); expect(t.distanceFromAthPct).toBeNull();
  });
  it('validates dates, ranges, precision limits and nonfinite data', () => {
    const s = series([100, 101]);
    expect(historicalSeriesSchema.safeParse({ ...s, candles: [s.candles[1], s.candles[0]] }).success).toBe(false);
    expect(historicalSeriesSchema.safeParse({ ...s, candles: [s.candles[0], s.candles[0]] }).success).toBe(false);
    expect(() => analyzeTechnicals({ ...s, candles: [{ ...s.candles[0]!, high: '50' }] })).toThrow();
    expect(() => analyzeTechnicals({ ...s, marketTimestamp: '2027-01-01T00:00:00Z' })).toThrow();
    expect(() => analyzeTechnicals({ ...s, candles: [{ ...s.candles[0]!, volume: Infinity }] })).toThrow();
    expect(rsi([])).toBeNull(); expect(() => emaSeries([1], 0)).toThrow();
  });
});
