import { z } from 'zod';
import { isLocalDate } from '../../shared/dates';
import { isSupportedCurrency } from '../../shared/money';
import { marketInstantSchema } from '../../market/intelligence-provider';

const decimal = z.string().max(32).regex(/^-?\d+(\.\d+)?$/).refine((v) => Number.isFinite(Number(v)) && Math.abs(Number(v)) <= 1e15);
const amount = decimal.nullable();
export const financialPeriodSchema = z.object({
  endDate: z.string().refine(isLocalDate), publishedAt: marketInstantSchema,
  fiscalYear: z.number().int().min(1900).max(2200), quarter: z.number().int().min(1).max(4).nullable(),
  currency: z.string().refine(isSupportedCurrency),
  revenue: amount, eps: amount, grossProfit: amount, operatingIncome: amount, netIncome: amount,
  operatingCashFlow: amount, capex: amount, debt: amount, cash: amount, ebitda: amount,
  equity: amount, investedCapital: amount, nopat: amount,
}).strict().refine((p) => p.endDate <= p.publishedAt.slice(0, 10), 'Publication precedes period');
const metrics = z.object({
  grossMarginPct: z.number().finite().nullable(), operatingMarginPct: z.number().finite().nullable(),
  netMarginPct: z.number().finite().nullable(), pe: z.number().finite().nullable(), ps: z.number().finite().nullable(),
  evEbitda: z.number().finite().nullable(), roePct: z.number().finite().nullable(), roicPct: z.number().finite().nullable(),
}).strict();
export const fundamentalInputSchema = z.object({
  assetId: z.string().min(1).max(64), assetType: z.enum(['EQUITY', 'ETF']),
  currency: z.string().refine(isSupportedCurrency), asOf: marketInstantSchema,
  periods: z.array(financialPeriodSchema).max(80),
  valuation: z.object({ price: amount, marketCap: amount, enterpriseValue: amount, forwardEps: amount,
    /** Expected annual EPS growth in percentage points, not a ratio. */
    expectedEpsGrowthPct: z.number().finite().nullable(), observedAt: marketInstantSchema,
  }).strict().nullable(),
  earnings: z.array(z.object({ date: z.string().refine(isLocalDate), actualEps: amount, estimatedEps: amount }).strict()).max(40),
  guidance: z.object({ revenueMin: amount, revenueMax: amount, epsMin: amount, epsMax: amount, publishedAt: marketInstantSchema }).strict().nullable(),
  peers: z.array(z.object({ assetId: z.string().min(1).max(64), industry: z.string().min(1).max(120), currency: z.string().refine(isSupportedCurrency), asOf: marketInstantSchema, metrics }).strict()).max(20),
  industry: z.string().min(1).max(120).nullable(),
}).strict().superRefine((v, ctx) => {
  const seen = new Set<string>();
  for (const p of v.periods) {
    const key = `${p.fiscalYear}:${p.quarter}`;
    if (seen.has(key) || p.currency !== v.currency || Date.parse(p.publishedAt) > Date.parse(v.asOf)) ctx.addIssue({ code: 'custom', path: ['periods'], message: 'Duplicate, incompatible or future period; normalize restatements first' });
    seen.add(key);
  }
  if (v.valuation && v.valuation.price !== null && Number(v.valuation.price) <= 0) ctx.addIssue({ code: 'custom', message: 'Invalid valuation price' });
  if (v.guidance && (v.guidance.revenueMin !== null && v.guidance.revenueMax !== null && Number(v.guidance.revenueMin) > Number(v.guidance.revenueMax) || v.guidance.epsMin !== null && v.guidance.epsMax !== null && Number(v.guidance.epsMin) > Number(v.guidance.epsMax))) ctx.addIssue({ code: 'custom', message: 'Invalid guidance range' });
  if (v.valuation && Date.parse(v.valuation.observedAt) > Date.parse(v.asOf) || v.guidance && Date.parse(v.guidance.publishedAt) > Date.parse(v.asOf) || v.earnings.some((e) => e.date > v.asOf.slice(0, 10))) ctx.addIssue({ code: 'custom', message: 'Future evidence' });
});
export type FundamentalInput = z.infer<typeof fundamentalInputSchema>;
type Period = z.infer<typeof financialPeriodSchema>;
const n = (v: string | null): number | null => v === null ? null : Number(v);
const ratio = (a: number | null, b: number | null, multiplier = 1): number | null => a === null || b === null || b <= 0 ? null : a / b * multiplier;
const growth = (a: number | null, b: number | null): number | null => a === null || b === null || b <= 0 ? null : (a - b) / b * 100;
const fcf = (p: Period): number | null => p.operatingCashFlow === null || p.capex === null ? null : Number(p.operatingCashFlow) - Math.abs(Number(p.capex));
const median = (values: number[]): number | null => { values.sort((a, b) => a - b); const m = Math.floor(values.length / 2); return !values.length ? null : values.length % 2 ? values[m]! : (values[m - 1]! + values[m]!) / 2; };

/** Provider-independent analysis of normalized currency units; never portfolio sizing or AI. */
export function analyzeFundamentals(raw: FundamentalInput) {
  const input = fundamentalInputSchema.parse(raw);
  const sorted = [...input.periods].sort((a, b) => b.endDate.localeCompare(a.endDate) || Number(b.quarter !== null) - Number(a.quarter !== null));
  const latest = sorted[0];
  const unavailable = input.assetType === 'ETF' || !latest;
  const annual = sorted.find((p) => p.quarter === null);
  const qs = sorted.filter((p) => p.quarter !== null).slice(0, 4);
  const serial = (p: Period) => p.fiscalYear * 4 + p.quarter!;
  const consecutive = qs.length === 4 && qs.every((p, i) => i === 0 || serial(qs[i - 1]!) - serial(p) === 1) && qs[0]!.endDate === latest?.endDate;
  const annualUsable = annual && annual.endDate === latest?.endDate;
  const flows = (key: keyof Period): number | null => {
    if (unavailable) return null;
    if (consecutive) return qs.some((p) => p[key] === null) ? null : qs.reduce((s, p) => s + Number(p[key]), 0);
    return annualUsable ? n(annual[key] as string | null) : null;
  };
  const revenue = flows('revenue'), eps = flows('eps'), netIncome = flows('netIncome'), ebitda = flows('ebitda');
  const cashFlow = flows('operatingCashFlow'), capex = flows('capex');
  const freeCashFlow = cashFlow === null || capex === null ? null : cashFlow - Math.abs(capex);
  const prior = latest ? sorted.find((p) => p.fiscalYear === latest.fiscalYear - 1 && p.quarter === latest.quarter) : undefined;
  const previousQuarter = latest && latest.quarter !== null ? sorted.find((p) => p.quarter !== null && serial(p) === serial(latest!) - 1) : undefined;
  const priorPrior = prior ? sorted.find((p) => p.fiscalYear === prior.fiscalYear - 1 && p.quarter === prior.quarter) : undefined;
  const latestMetric = (key: 'revenue' | 'eps') => unavailable ? null : n(latest![key]);
  const yoyRevenue = growth(latestMetric('revenue'), prior ? n(prior.revenue) : null);
  const yoyEps = growth(latestMetric('eps'), prior ? n(prior.eps) : null);
  const previousGrowth = prior && priorPrior ? growth(n(prior.revenue), n(priorPrior.revenue)) : null;
  const debt = unavailable ? null : n(latest!.debt), cash = unavailable ? null : n(latest!.cash);
  const equity = latest && prior && latest.equity !== null && prior.equity !== null ? (Number(latest.equity) + Number(prior.equity)) / 2 : null;
  const capital = latest && prior && latest.investedCapital !== null && prior.investedCapital !== null ? (Number(latest.investedCapital) + Number(prior.investedCapital)) / 2 : null;
  const valuation = input.valuation;
  const values = {
    revenue, eps, freeCashFlow, debt, cash,
    grossMarginPct: ratio(flows('grossProfit'), revenue, 100), operatingMarginPct: ratio(flows('operatingIncome'), revenue, 100),
    netMarginPct: ratio(netIncome, revenue, 100), debtEbitda: ratio(debt, ebitda),
    pe: ratio(valuation ? n(valuation.price) : null, eps), forwardPe: unavailable ? null : ratio(valuation ? n(valuation.price) : null, valuation ? n(valuation.forwardEps) : null),
    ps: ratio(valuation ? n(valuation.marketCap) : null, revenue), evEbitda: ratio(valuation ? n(valuation.enterpriseValue) : null, ebitda),
    roePct: ratio(netIncome, equity, 100), roicPct: ratio(flows('nopat'), capital, 100),
    revenueGrowthYoYPct: yoyRevenue, epsGrowthYoYPct: yoyEps,
    revenueGrowthQoQPct: unavailable ? null : growth(latestMetric('revenue'), previousQuarter ? n(previousQuarter.revenue) : null),
    epsGrowthQoQPct: unavailable ? null : growth(latestMetric('eps'), previousQuarter ? n(previousQuarter.eps) : null),
    revenueAccelerationPp: yoyRevenue === null || previousGrowth === null ? null : yoyRevenue - previousGrowth,
    peg: null as number | null,
  };
  values.peg = ratio(values.pe, valuation?.expectedEpsGrowthPct ?? null);
  const peerMedians = Object.fromEntries(Object.keys(metrics.shape).map((key) => [key, median(input.peers.filter((p) => p.industry === input.industry && p.currency === input.currency && Date.parse(p.asOf) <= Date.parse(input.asOf) && Date.parse(input.asOf) - Date.parse(p.asOf) <= 180 * 86400000).flatMap((p) => { const v = p.metrics[key as keyof typeof p.metrics]; return v === null ? [] : [v]; }))]));
  const missing = Object.entries(values).filter(([, value]) => value === null).map(([key]) => key);
  return {
    engineVersion: 'fundamental-v1' as const, assetId: input.assetId, currency: input.currency, asOf: input.asOf,
    state: unavailable ? 'UNAVAILABLE' as const : missing.length ? 'PARTIAL' as const : 'READY' as const,
    reason: input.assetType === 'ETF' ? 'Corporate financial ratios not applicable to ETF' : !latest ? 'Financial statements unavailable' : null,
    basis: consecutive ? 'TTM' : annualUsable ? 'ANNUAL' : 'INSUFFICIENT_PERIODS', periodEnd: latest?.endDate ?? null,
    metrics: values, missing, peerMedians,
    trends: unavailable ? [] : sorted.slice(0, 12).map((p) => ({ endDate: p.endDate, quarter: p.quarter, fiscalYear: p.fiscalYear, revenue: n(p.revenue), eps: n(p.eps), grossMarginPct: ratio(n(p.grossProfit), n(p.revenue), 100), operatingMarginPct: ratio(n(p.operatingIncome), n(p.revenue), 100), netMarginPct: ratio(n(p.netIncome), n(p.revenue), 100), freeCashFlow: fcf(p) })),
    earningsSurprises: input.assetType === 'ETF' ? [] : input.earnings.map((e) => ({ date: e.date, actualEps: e.actualEps, estimatedEps: e.estimatedEps, surprisePct: e.actualEps === null || e.estimatedEps === null || Number(e.estimatedEps) === 0 ? null : (Number(e.actualEps) - Number(e.estimatedEps)) / Math.abs(Number(e.estimatedEps)) * 100 })),
    guidance: unavailable ? null : input.guidance,
  };
}
export type FundamentalAnalysis = ReturnType<typeof analyzeFundamentals>;
