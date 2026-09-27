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

export interface MarketDataProvider {
  getQuotes(symbols: readonly string[]): Promise<MarketQuote[]>;
  searchSymbol(query: string): Promise<SymbolMatch[]>;
  getExchangeRates(base: string, currencies: readonly string[]): Promise<FxQuote[]>;
  getHistoricalPrices?(symbol: string, from: LocalDate, to: LocalDate): Promise<HistoricalPrice[]>;
}
