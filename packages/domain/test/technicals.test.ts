import { describe, expect, it } from 'vitest';
import { technicals } from '../src';

const series = (closes: number[]) => closes.map((c, i) => ({ t: 1_700_000_000 + i * 86_400, c }));

describe('técnicos de una acción', () => {
  it('computes averages, changes and where the price sits in its range', () => {
    const t = technicals(series(Array.from({ length: 260 }, (_, i) => 100 + i)))!; // 100 … 359 rising
    expect(t.price).toBe(359);
    expect(t.sma20).toBeCloseTo(349.5, 6);
    expect(t.sma50).toBeCloseTo(334.5, 6);
    expect(t.sma200).toBeCloseTo(259.5, 6);
    expect(t.rsi14).toBe(100); // only gains
    expect(t.change1m).toBeCloseTo(((359 - 338) / 338) * 100, 6);
    expect(t.rangePosition).toBe(100);
    expect(t.high).toBe(359);
    expect(t.low).toBe(100);
  });

  it('says nothing it cannot know from a short series', () => {
    const t = technicals(series([10, 11, 12, 11, 13]))!;
    expect(t).toMatchObject({ sma20: null, sma50: null, sma200: null, rsi14: null, change1m: null, volatility30: null });
    expect(t.rangePosition).toBeCloseTo(((13 - 10) / 3) * 100, 6);
    expect(technicals(series([5]))).toBeNull();
  });

  it('RSI is 50 on a flat price, low after a fall and the volatility is positive for a moving price', () => {
    expect(technicals(series(Array.from({ length: 40 }, () => 50)))!.rsi14).toBe(50);
    const falling = technicals(series(Array.from({ length: 40 }, (_, i) => 100 - i)))!;
    expect(falling.rsi14).toBe(0);
    const wiggle = technicals(series(Array.from({ length: 40 }, (_, i) => 100 + (i % 2 ? 2 : -2))))!;
    expect(wiggle.volatility30).toBeGreaterThan(0);
  });
});
