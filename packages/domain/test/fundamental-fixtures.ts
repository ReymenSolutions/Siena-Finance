import type { FundamentalInput } from '../src';
export const annual = (year: number, revenue: string) => ({ fiscalYear: year, quarter: null, endDate: `${year}-12-31`, publishedAt: `${year + 1}-02-01T00:00:00.000Z`, currency: 'USD', revenue, eps: '5', grossProfit: '60', operatingIncome: '30', netIncome: '20', operatingCashFlow: '25', capex: '-5', debt: '40', cash: '15', ebitda: '40', equity: '80', investedCapital: '100', nopat: '25' });
export function fundamentals(): FundamentalInput {
  return { assetId: 'a', assetType: 'EQUITY', currency: 'USD', asOf: '2026-03-01T00:00:00.000Z', periods: [annual(2025, '100'), annual(2024, '80'), annual(2023, '70')], valuation: { price: '100', marketCap: '1000', enterpriseValue: '1200', forwardEps: '10', expectedEpsGrowthPct: 10, observedAt: '2026-03-01T00:00:00.000Z' }, earnings: [{ date: '2026-02-01', actualEps: '2', estimatedEps: '1.5' }], guidance: null, industry: 'Test', peers: [] };
}
