import type { ChartPoint } from './provider';

/**
 * «Técnicos» of a stock, computed from its daily closes (the 1-year chart). Plain arithmetic on a price series: no
 * opinion, no recommendation.
 */
export interface Technicals {
  readonly price: number;
  /** Simple moving averages of the last N closes; null when there are not N closes. */
  readonly sma20: number | null;
  readonly sma50: number | null;
  readonly sma200: number | null;
  /** Relative strength index (14 closes, Wilder), 0–100. */
  readonly rsi14: number | null;
  /** Change over about 1, 3 and 12 months, as a percentage. */
  readonly change1m: number | null;
  readonly change3m: number | null;
  readonly change1y: number | null;
  /** Standard deviation of daily returns over the last 30 closes, annualised, as a percentage. */
  readonly volatility30: number | null;
  /** Where the price sits between the lowest (0) and the highest (100) close of the series. */
  readonly rangePosition: number | null;
  readonly high: number;
  readonly low: number;
}

const sma = (closes: readonly number[], n: number): number | null => (closes.length >= n ? closes.slice(-n).reduce((a, b) => a + b, 0) / n : null);

/** Percent change from `n` closes back (about trading days), or null. */
const changeBack = (closes: readonly number[], n: number): number | null => {
  if (closes.length <= n) return null;
  const from = closes[closes.length - 1 - n]!;
  return from > 0 ? ((closes[closes.length - 1]! - from) / from) * 100 : null;
};

function rsi(closes: readonly number[], period = 14): number | null {
  if (closes.length <= period) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i]! - closes[i - 1]!;
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i]! - closes[i - 1]!;
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

export function technicals(points: readonly ChartPoint[]): Technicals | null {
  const closes = points.map((p) => p.c).filter((c) => c > 0);
  if (closes.length < 2) return null;
  const price = closes[closes.length - 1]!;
  const high = Math.max(...closes);
  const low = Math.min(...closes);
  let volatility: number | null = null;
  if (closes.length > 30) {
    const tail = closes.slice(-31);
    const returns = tail.slice(1).map((c, i) => Math.log(c / tail[i]!));
    const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
    const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / (returns.length - 1);
    volatility = Math.sqrt(variance) * Math.sqrt(252) * 100;
  }
  return {
    price,
    sma20: sma(closes, 20),
    sma50: sma(closes, 50),
    sma200: sma(closes, 200),
    rsi14: rsi(closes),
    change1m: changeBack(closes, 21),
    change3m: changeBack(closes, 63),
    change1y: changeBack(closes, Math.min(closes.length - 1, 252)),
    volatility30: volatility,
    rangePosition: high > low ? ((price - low) / (high - low)) * 100 : null,
    high,
    low,
  };
}
