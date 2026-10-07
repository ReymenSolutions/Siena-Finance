import { describe, expect, it } from 'vitest';
import { analyzeFundamentals, fundamentalInputSchema } from '../src';
import type { FundamentalInput } from '../src';
const annual = (year: number, revenue: string) => ({ fiscalYear: year, quarter: null, endDate: `${year}-12-31`, publishedAt: `${year + 1}-02-01T00:00:00.000Z`, currency: 'USD', revenue, eps: '5', grossProfit: '60', operatingIncome: '30', netIncome: '20', operatingCashFlow: '25', capex: '-5', debt: '40', cash: '15', ebitda: '40', equity: '80', investedCapital: '100', nopat: '25' });
export function fundamentals(): FundamentalInput {
  return { assetId: 'a', assetType: 'EQUITY', currency: 'USD', asOf: '2026-03-01T00:00:00.000Z', periods: [annual(2025, '100'), annual(2024, '80'), annual(2023, '70')], valuation: { price: '100', marketCap: '1000', enterpriseValue: '1200', forwardEps: '10', expectedEpsGrowthPct: 10, observedAt: '2026-03-01T00:00:00.000Z' }, earnings: [{ date: '2026-02-01', actualEps: '2', estimatedEps: '1.5' }], guidance: null, industry: 'Test', peers: [] };
}
describe('provider independent fundamental engine', () => {
  it('calculates annual ratios, growth, acceleration and FCF without an AI/provider', () => {
    const result = analyzeFundamentals(fundamentals());
    expect(result.basis).toBe('ANNUAL');
    expect(result.metrics).toMatchObject({ revenue: 100, freeCashFlow: 20, revenueGrowthYoYPct: 25, grossMarginPct: 60, operatingMarginPct: 30, netMarginPct: 20, pe: 20, forwardPe: 10, peg: 2, ps: 10, evEbitda: 30, roePct: 25, roicPct: 25, debtEbitda: 1 });
    expect(result.metrics.revenueAccelerationPp).toBeCloseTo(10.7142857);
    expect(result.earningsSurprises[0]!.surprisePct).toBeCloseTo(33.333333);
  });
  it('computes TTM only with four consecutive quarters and separates YoY/QoQ', () => {
    const f = fundamentals();
    f.periods = Array.from({ length: 8 }, (_, i) => ({ ...annual(i < 4 ? 2025 : 2024, i < 4 ? '30' : '20'), quarter: 4 - i % 4, endDate: `${i < 4 ? 2025 : 2024}-${['12','09','06','03'][i % 4]}-${i % 4 === 0 ? '31' : '30'}`, eps: '1' }));
    const r = analyzeFundamentals(f);
    expect(r.basis).toBe('TTM'); expect(r.metrics.revenue).toBe(120); expect(r.metrics.eps).toBe(4); expect(r.metrics.revenueGrowthYoYPct).toBe(50); expect(r.metrics.revenueGrowthQoQPct).toBe(0);
    f.periods.splice(1, 1);
    expect(analyzeFundamentals(f).metrics.revenue).toBeNull();
  });
  it('does not calculate ratios with zero/negative denominators or invent missing fields', () => {
    const f = fundamentals(); Object.assign(f.periods[0]!, { revenue: '0', eps: '-1', ebitda: '0', capex: null });
    const r = analyzeFundamentals(f);
    expect(r.metrics.pe).toBeNull(); expect(r.metrics.grossMarginPct).toBeNull(); expect(r.metrics.debtEbitda).toBeNull(); expect(r.metrics.freeCashFlow).toBeNull(); expect(r.state).toBe('PARTIAL');
  });
  it('rejects currency mixes, duplicate restatements and future information', () => {
    const f = fundamentals(); f.periods[0]!.currency = 'MXN'; expect(() => analyzeFundamentals(f)).toThrow();
    f.periods[0]!.currency = 'USD'; f.periods.push(f.periods[0]!); expect(() => analyzeFundamentals(f)).toThrow();
    f.periods.pop(); f.asOf = '2025-01-01T00:00:00.000Z'; expect(fundamentalInputSchema.safeParse(f).success).toBe(false);
  });
  it('treats ETFs and absent financials explicitly as unavailable', () => {
    const f = fundamentals(); f.assetType = 'ETF'; expect(analyzeFundamentals(f).metrics.pe).toBeNull(); expect(analyzeFundamentals(f).state).toBe('UNAVAILABLE');
    f.assetType = 'EQUITY'; f.periods = []; expect(analyzeFundamentals(f).state).toBe('UNAVAILABLE');
  });
  it('compares only same industry/currency and fresh peers; negative estimates have valid surprise', () => {
    const f = fundamentals(); const metrics = { pe: 10, ps: null, evEbitda: null, roePct: null, roicPct: null, grossMarginPct: null, operatingMarginPct: null, netMarginPct: null };
    f.peers = [{ assetId: 'p', industry: 'Test', currency: 'USD', asOf: f.asOf, metrics }, { assetId: 'q', industry: 'Other', currency: 'USD', asOf: f.asOf, metrics: { ...metrics, pe: 999 } }];
    f.earnings[0] = { date: '2026-02-01', actualEps: '-1', estimatedEps: '-2' };
    expect(analyzeFundamentals(f).peerMedians.pe).toBe(10); expect(analyzeFundamentals(f).earningsSurprises[0]!.surprisePct).toBe(50);
  });
});
