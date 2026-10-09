import { z } from 'zod';
import { isLocalDate } from '../shared/dates';
import { isSupportedCurrency } from '../shared/money';

/** Separate capability: legacy quotes/close-only history adapters stay compatible. */
export const marketInstantSchema = z.iso.datetime({ offset: true });
export const marketDecimalSchema = z.string().max(32).regex(/^\d+(\.\d+)?$/).refine((s) => Number.isFinite(Number(s)) && Number(s) > 0 && Number(s) <= 1e15);
export const candleSchema = z.object({
  date: z.string().refine(isLocalDate),
  open: marketDecimalSchema, high: marketDecimalSchema, low: marketDecimalSchema, close: marketDecimalSchema,
  volume: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
}).strict().refine((b) => Number(b.low) <= Math.min(Number(b.open), Number(b.close)) && Number(b.high) >= Math.max(Number(b.open), Number(b.close)), 'Invalid OHLC range');

export const historicalSeriesSchema = z.object({
  symbol: z.string().min(1).max(32),
  currency: z.string().refine(isSupportedCurrency),
  source: z.string().min(1).max(80),
  retrievedAt: marketInstantSchema,
  marketTimestamp: marketInstantSchema,
  adjustment: z.enum(['SPLIT_ADJUSTED', 'TOTAL_RETURN_ADJUSTED', 'UNADJUSTED']),
  /** True only when provider guarantees the complete listing history. */
  fullListingHistory: z.boolean(),
  candles: z.array(candleSchema).max(10000),
}).strict().superRefine((s, ctx) => {
  for (let i = 1; i < s.candles.length; i++) {
    if (s.candles[i]!.date <= s.candles[i - 1]!.date) ctx.addIssue({ code: 'custom', path: ['candles', i, 'date'], message: 'Dates must be unique and ascending' });
  }
  if (Date.parse(s.marketTimestamp) > Date.parse(s.retrievedAt)) ctx.addIssue({ code: 'custom', path: ['marketTimestamp'], message: 'Market timestamp cannot be in the future of retrieval' });
  const last = s.candles.at(-1);
  if (last && last.date > s.marketTimestamp.slice(0, 10)) ctx.addIssue({ code: 'custom', path: ['candles'], message: 'Candle after market timestamp' });
});
export type HistoricalSeries = z.infer<typeof historicalSeriesSchema>;
export type MarketSession = 'PRE_MARKET' | 'OPEN' | 'AFTER_HOURS' | 'CLOSED' | 'UNKNOWN';
export type MarketCapability = 'OHLCV' | 'ADJUSTED_OHLCV' | 'EOD_HISTORY' | 'PROFILE' | 'FINANCIALS' | 'EARNINGS' | 'NEWS' | 'ESTIMATES' | 'MARKET_STATUS' | 'CORPORATE_ACTIONS';
export interface IntelligenceMarketDataProvider {
  readonly id: string;
  readonly capabilities: ReadonlySet<MarketCapability>;
  getHistoricalSeries(input: { symbol: string; from: string; to: string; signal?: AbortSignal }): Promise<HistoricalSeries>;
}
export type ProviderErrorCode = 'NOT_CONFIGURED' | 'UNSUPPORTED' | 'RATE_LIMITED' | 'TIMEOUT' | 'CANCELLED' | 'BUDGET_EXCEEDED' | 'REFUSED' | 'TRUNCATED' | 'UNAVAILABLE' | 'INVALID_DATA';
/** Never include vendor URLs, request headers or keys in these messages. */
export class AgentProviderError extends Error {
  constructor(readonly code: ProviderErrorCode, readonly provider: string) {
    super(`Provider ${provider}: ${code}`);
    this.name = 'AgentProviderError';
  }
}
