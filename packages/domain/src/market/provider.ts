import type { LocalDate } from '../shared/dates';

/**
 * Market data boundary (spec §96). Siena never depends on one vendor: the
 * app talks to a `MarketDataProvider`, and the concrete one (behind the Siena
 * server, where the API keys live — spec §221) can change freely.
 */

export interface MarketQuote {
  readonly symbol: string;
  /** Decimal string, e.g. "231.45". */
  readonly price: string;
  readonly currency: string;
  /** ISO instant of the price. */
  readonly asOf: string;
  readonly name?: string | null;
  /** Change vs previous close, percent (e.g. 1.25 = +1.25%). */
  readonly changePercent?: number | null;
  readonly source: string;
}

export interface SymbolMatch {
  readonly symbol: string;
  readonly name: string;
  readonly type: string | null;
  readonly exchange: string | null;
  readonly currency: string | null;
}

export interface FxQuote {
  /** Currency being priced, e.g. USD. */
  readonly currency: string;
  /** Your base currency, e.g. MXN. */
  readonly base: string;
  /** Units of `base` per 1 `currency` (decimal string), e.g. "18.4213". */
  readonly rate: string;
  readonly asOf: LocalDate;
  readonly source: string;
}

export interface HistoricalPrice {
  readonly date: LocalDate;
  readonly close: string;
}

export const CHART_RANGES = ['1D', '1W', '1M', '3M', '1Y', '5Y'] as const;
export type ChartRange = (typeof CHART_RANGES)[number];

export interface ChartPoint {
  /** Unix seconds. */
  readonly t: number;
  readonly c: number;
  /** Shares traded in the interval, when the provider says. */
  readonly v?: number;
}

/** Day statistics the provider reports with the quote (all optional: shown only when present). */
export interface ChartStats {
  readonly open: number | null;
  readonly dayHigh: number | null;
  readonly dayLow: number | null;
  readonly previousClose: number | null;
  readonly yearHigh: number | null;
  readonly yearLow: number | null;
  readonly volume: number | null;
  readonly exchange: string | null;
  readonly name: string | null;
}

/**
 * The price outside the regular session (before the open «PRE», after the close «POST»), when the stock trades there:
 * measured against the regular session's last price.
 */
export interface ExtendedQuote {
  readonly session: 'PRE' | 'POST';
  readonly price: number;
  /** ISO instant of that price. */
  readonly asOf: string;
  readonly change: number;
  readonly changePercent: number | null;
}

/** A price series for the chart (GBM-style: the day, week, month… of a stock). */
export interface PriceChart {
  readonly symbol: string;
  readonly currency: string;
  readonly range: ChartRange;
  readonly points: readonly ChartPoint[];
  /** Latest price, and the previous close the day's change is measured against. */
  readonly price: number;
  readonly previousClose: number | null;
  readonly stats: ChartStats;
  /** Price before the open or after the close, only while the market is not in its regular session. */
  readonly extended?: ExtendedQuote | null;
  readonly asOf: string;
  readonly source: string;
}

export interface MarketDataProvider {
  getChart?(symbol: string, range: ChartRange): Promise<PriceChart | null>;
  getQuotes(symbols: readonly string[]): Promise<MarketQuote[]>;
  searchSymbol(query: string): Promise<SymbolMatch[]>;
  getExchangeRates(base: string, currencies: readonly string[]): Promise<FxQuote[]>;
  getHistoricalPrices?(symbol: string, from: LocalDate, to: LocalDate): Promise<HistoricalPrice[]>;
}
