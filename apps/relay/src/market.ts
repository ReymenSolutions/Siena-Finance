import { opLog } from './logs';
import type { ChartPoint, ChartRange, ExtendedQuote, FxQuote, MarketDataProvider, MarketQuote, PriceChart, SymbolMatch } from '@siena/domain';

/**
 * Market data providers for the Siena server (Alpha 0.4). API keys live only
 * here (environment variables), never on the phone. Every response is
 * validated and reduced to the fields Siena uses.
 *
 *   Quotes & search: Finnhub (SIENA_MARKET_FINNHUB_KEY) when set, then Yahoo
 *                    Finance's public chart/search endpoints (no key; US and
 *                    other markets such as the BMV with .MX), then Stooq's
 *                    public CSV for US tickers. Each symbol a provider misses
 *                    is asked to the next one; failures are logged.
 *   Exchange rates:  Frankfurter (ECB reference rates, no key).
 */

export type Fetcher = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

const TIMEOUT_MS = 6000;
const SYMBOL = /^[A-Z0-9.\-^=]{1,15}$/;
const CURRENCY = /^[A-Z]{3}$/;

async function getJson(fetcher: Fetcher, url: string): Promise<unknown> {
  const res = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`upstream ${res.status}`);
  return res.json();
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** Decimal string with at most 8 decimals, no exponent. */
const decimal = (v: number): string => v.toFixed(8).replace(/\.?0+$/, '');

export class FinnhubProvider implements Pick<MarketDataProvider, 'getQuotes' | 'searchSymbol'> {
  constructor(
    private readonly key: string,
    private readonly fetcher: Fetcher = fetch as unknown as Fetcher,
    private readonly baseUrl = 'https://finnhub.io/api/v1',
  ) {}

  private url(path: string, params: Record<string, string>): string {
    return `${this.baseUrl}${path}?${new URLSearchParams({ ...params, token: this.key }).toString()}`;
  }

  async getQuotes(symbols: readonly string[]): Promise<MarketQuote[]> {
    const out: MarketQuote[] = [];
    for (const symbol of symbols) {
      if (!SYMBOL.test(symbol)) continue;
      try {
        const [quote, profile] = await Promise.all([getJson(this.fetcher, this.url('/quote', { symbol })), this.profile(symbol)]);
        const q = quote as Record<string, unknown>;
        const price = num(q.c);
        const t = num(q.t);
        if (!price || price <= 0 || !t) continue;
        out.push({
          symbol,
          price: decimal(price),
          currency: profile?.currency ?? 'USD',
          asOf: new Date(t * 1000).toISOString(),
          name: profile?.name ?? null,
          changePercent: num(q.dp),
          source: 'finnhub',
        });
      } catch {
        // One failing symbol never hides the others.
      }
    }
    return out;
  }

  private readonly profiles = new Map<string, { currency: string | null; name: string | null; at: number }>();
  private async profile(symbol: string): Promise<{ currency: string | null; name: string | null } | null> {
    const cached = this.profiles.get(symbol);
    if (cached && Date.now() - cached.at < 7 * 86_400_000) return cached;
    try {
      const p = (await getJson(this.fetcher, this.url('/stock/profile2', { symbol }))) as Record<string, unknown>;
      const currency = typeof p.currency === 'string' && CURRENCY.test(p.currency) ? p.currency : null;
      const name = typeof p.name === 'string' ? p.name.slice(0, 120) : null;
      const value = { currency, name, at: Date.now() };
      this.profiles.set(symbol, value);
      return value;
    } catch {
      return null;
    }
  }

  async searchSymbol(query: string): Promise<SymbolMatch[]> {
    const r = (await getJson(this.fetcher, this.url('/search', { q: query.slice(0, 40) }))) as { result?: unknown };
    if (!Array.isArray(r.result)) return [];
    return r.result
      .map((x: Record<string, unknown>) => ({
        symbol: String(x.symbol ?? '').toUpperCase(),
        name: String(x.description ?? '').slice(0, 120),
        type: typeof x.type === 'string' ? x.type : null,
        exchange: null,
        currency: null,
      }))
      .filter((m) => SYMBOL.test(m.symbol) && m.name)
      .slice(0, 15);
  }
}

/** Keyless fallback for US-listed tickers (daily close). */
export class StooqProvider implements Pick<MarketDataProvider, 'getQuotes' | 'searchSymbol'> {
  constructor(
    private readonly fetcher: Fetcher = fetch as unknown as Fetcher,
    private readonly baseUrl = 'https://stooq.com/q/l/',
  ) {}

  async getQuotes(symbols: readonly string[]): Promise<MarketQuote[]> {
    const valid = symbols.filter((s) => /^[A-Z.-]{1,10}$/.test(s));
    if (valid.length === 0) return [];
    const res = await this.fetcher(`${this.baseUrl}?s=${valid.map((s) => `${s.toLowerCase()}.us`).join('+')}&f=sd2t2c&h&e=csv`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`upstream ${res.status}`);
    const body = (await res.text()).trim();
    // Anything but the CSV (a notice, a captcha page, a key request) is a failure, not "no prices".
    if (!/^symbol,/i.test(body)) throw new Error(`unexpected response: ${body.slice(0, 80).replace(/\s+/g, ' ')}`);
    const lines = body.split(/\r?\n/).slice(1);
    const out: MarketQuote[] = [];
    for (const line of lines) {
      const [sym, date, time, close] = line.split(',');
      const symbol = (sym ?? '').replace(/\.US$/i, '').toUpperCase();
      const price = Number(close);
      if (!valid.includes(symbol) || !Number.isFinite(price) || price <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) continue;
      out.push({ symbol, price: decimal(price), currency: 'USD', asOf: new Date(`${date}T${/^\d{2}:\d{2}:\d{2}$/.test(time ?? '') ? time : '21:00:00'}Z`).toISOString(), source: 'stooq' });
    }
    return out;
  }

  async searchSymbol(): Promise<SymbolMatch[]> {
    return [];
  }
}

export class FrankfurterProvider implements Pick<MarketDataProvider, 'getExchangeRates'> {
  constructor(
    private readonly fetcher: Fetcher = fetch as unknown as Fetcher,
    private readonly baseUrl = 'https://api.frankfurter.dev/v1',
  ) {}

  async getExchangeRates(base: string, currencies: readonly string[]): Promise<FxQuote[]> {
    if (!CURRENCY.test(base)) return [];
    const out: FxQuote[] = [];
    for (const currency of currencies) {
      if (!CURRENCY.test(currency) || currency === base) continue;
      try {
        // Price 1 unit of `currency` in `base` directly (no inversion, no precision loss).
        const r = (await getJson(this.fetcher, `${this.baseUrl}/latest?base=${currency}&symbols=${base}`)) as { date?: unknown; rates?: Record<string, unknown> };
        const rate = num(r.rates?.[base]);
        if (!rate || rate <= 0 || typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
        out.push({ currency, base, rate: decimal(rate), asOf: r.date as FxQuote['asOf'], source: 'frankfurter' });
      } catch (error) {
        // Skip this currency; the others still update.
        console.warn(`market: frankfurter ${currency}/${base} failed: ${error instanceof Error ? error.message : String(error)}`);
        opLog({ category: 'AUTOMATION', severity: 'WARN', event: 'market.fx_failed', message: `frankfurter ${currency}/${base}: ${error instanceof Error ? error.message : String(error)}` });
      }
    }
    return out;
  }
}

/** Start and end (unix seconds) of one trading period of the day, from the chart's metadata. */
function tradingPeriod(meta: Record<string, unknown>, which: 'pre' | 'regular' | 'post'): { start: number; end: number } | null {
  const period = (meta.currentTradingPeriod as Record<string, { start?: unknown; end?: unknown }> | undefined)?.[which];
  const start = num(period?.start);
  const end = num(period?.end);
  return start !== null && end !== null && end > start ? { start, end } : null;
}

/**
 * The extended price: the latest trade outside the regular session of the day (before the open or after the close),
 * measured against the regular session's last price. Null when nothing traded outside it.
 */
function extendedQuote(outside: readonly ChartPoint[], regular: { start: number; end: number } | null, regularPrice: number): ExtendedQuote | null {
  const last = outside[outside.length - 1];
  if (!last || !regular || regularPrice <= 0) return null;
  const change = last.c - regularPrice;
  return {
    session: last.t < regular.start ? 'PRE' : 'POST',
    price: last.c,
    asOf: new Date(last.t * 1000).toISOString(),
    change: Math.round(change * 10_000) / 10_000,
    changePercent: Math.round((change / regularPrice) * 10_000) / 100,
  };
}

/** Yahoo's range and sampling for each chart range (about 80–250 points: enough to draw, light to send). */
const CHART_SPEC: Record<ChartRange, { range: string; interval: string }> = {
  '1D': { range: '1d', interval: '5m' },
  '1W': { range: '5d', interval: '15m' },
  '1M': { range: '1mo', interval: '60m' },
  '3M': { range: '3mo', interval: '1d' },
  '1Y': { range: '1y', interval: '1d' },
  '5Y': { range: '5y', interval: '1wk' },
};

/**
 * Keyless quotes and search from Yahoo Finance's public endpoints (the same
 * ones its website uses): US tickers (AAPL), Mexico (WALMEX.MX), ETFs, FX.
 */
export class YahooProvider implements Pick<MarketDataProvider, 'getQuotes' | 'searchSymbol'> {
  constructor(
    private readonly fetcher: Fetcher = fetch as unknown as Fetcher,
    private readonly baseUrl = 'https://query1.finance.yahoo.com',
  ) {}

  private get(url: string): Promise<unknown> {
    return this.fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (compatible; Siena)' } }).then((res) => {
      if (!res.ok) throw new Error(`upstream ${res.status}`);
      return res.json();
    });
  }

  private async quote(symbol: string): Promise<MarketQuote | null> {
    const r = (await this.get(`${this.baseUrl}/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`)) as { chart?: { result?: { meta?: Record<string, unknown> }[] | null } };
    const meta = r.chart?.result?.[0]?.meta;
    if (!meta) return null;
    const price = num(meta.regularMarketPrice);
    const time = num(meta.regularMarketTime);
    const currency = typeof meta.currency === 'string' ? meta.currency.toUpperCase() : null;
    if (!price || price <= 0 || !time || !currency || !CURRENCY.test(currency)) return null;
    const previous = num(meta.chartPreviousClose) ?? num(meta.previousClose);
    const name = typeof meta.longName === 'string' ? meta.longName : typeof meta.shortName === 'string' ? meta.shortName : null;
    return {
      symbol,
      price: decimal(price),
      currency,
      asOf: new Date(time * 1000).toISOString(),
      name: name ? name.slice(0, 120) : null,
      changePercent: previous && previous > 0 ? Math.round(((price - previous) / previous) * 10_000) / 100 : null,
      source: 'yahoo',
    };
  }

  /** A price series (1D…5Y) with the day's statistics: what the stock's detail screen draws. */
  async getChart(symbol: string, range: ChartRange): Promise<PriceChart | null> {
    if (!SYMBOL.test(symbol)) return null;
    const spec = CHART_SPEC[range];
    // The day also asks for pre and post market, to read the extended price from the same answer.
    const r = (await this.get(`${this.baseUrl}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${spec.range}&interval=${spec.interval}&includePrePost=${range === '1D'}`)) as {
      chart?: { result?: { meta?: Record<string, unknown>; timestamp?: unknown; indicators?: { quote?: { close?: unknown; open?: unknown; volume?: unknown }[] } }[] | null };
    };
    const result = r.chart?.result?.[0];
    const meta = result?.meta;
    const stamps = Array.isArray(result?.timestamp) ? (result!.timestamp as unknown[]) : [];
    const quote = result?.indicators?.quote?.[0];
    const closes = Array.isArray(quote?.close) ? (quote!.close as unknown[]) : [];
    const opens = Array.isArray(quote?.open) ? (quote!.open as unknown[]) : [];
    const volumes = Array.isArray(quote?.volume) ? (quote!.volume as unknown[]) : [];
    if (!meta) return null;
    const currency = typeof meta.currency === 'string' ? meta.currency.toUpperCase() : null;
    const price = num(meta.regularMarketPrice);
    if (!currency || !CURRENCY.test(currency) || !price || price <= 0) return null;
    const regular = tradingPeriod(meta, 'regular');
    const points: ChartPoint[] = [];
    const outside: ChartPoint[] = [];
    stamps.forEach((t, i) => {
      const time = num(t);
      const close = num(closes[i]);
      if (time === null || close === null || close <= 0) return; // gaps (halts, holidays) are skipped
      const volume = num(volumes[i]);
      const point = { t: time, c: close, ...(volume !== null ? { v: volume } : {}) };
      // The line shows the regular session; what is traded before or after goes to the extended price.
      if (range === '1D' && regular && (time < regular.start || time >= regular.end)) outside.push(point);
      else points.push(point);
    });
    if (points.length < 2) return null;
    const firstOpen = num(opens.find((o) => num(o) !== null));
    const name = typeof meta.longName === 'string' ? meta.longName : typeof meta.shortName === 'string' ? meta.shortName : null;
    return {
      symbol,
      currency,
      range,
      points,
      price,
      previousClose: num(meta.chartPreviousClose) ?? num(meta.previousClose),
      stats: {
        open: range === '1D' ? firstOpen : null,
        dayHigh: num(meta.regularMarketDayHigh),
        dayLow: num(meta.regularMarketDayLow),
        previousClose: num(meta.previousClose) ?? num(meta.chartPreviousClose),
        yearHigh: num(meta.fiftyTwoWeekHigh),
        yearLow: num(meta.fiftyTwoWeekLow),
        volume: num(meta.regularMarketVolume),
        exchange: typeof meta.fullExchangeName === 'string' ? meta.fullExchangeName.slice(0, 40) : typeof meta.exchangeName === 'string' ? meta.exchangeName.slice(0, 40) : null,
        name: name ? name.slice(0, 120) : null,
      },
      extended: range === '1D' ? extendedQuote(outside, regular, price) : await this.extendedFor(symbol, price),
      asOf: new Date((num(meta.regularMarketTime) ?? points[points.length - 1]!.t) * 1000).toISOString(),
      source: 'yahoo',
    };
  }

  /** The extended price when the chart asked for another range than the day: one light extra request, never fatal. */
  private async extendedFor(symbol: string, regularPrice: number): Promise<ExtendedQuote | null> {
    try {
      const r = (await this.get(`${this.baseUrl}/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=5m&includePrePost=true`)) as {
        chart?: { result?: { meta?: Record<string, unknown>; timestamp?: unknown; indicators?: { quote?: { close?: unknown }[] } }[] | null };
      };
      const result = r.chart?.result?.[0];
      const regular = tradingPeriod(result?.meta ?? {}, 'regular');
      const stamps = Array.isArray(result?.timestamp) ? (result!.timestamp as unknown[]) : [];
      const closes = Array.isArray(result?.indicators?.quote?.[0]?.close) ? (result!.indicators!.quote![0]!.close as unknown[]) : [];
      const outside: ChartPoint[] = [];
      stamps.forEach((t, i) => {
        const time = num(t);
        const close = num(closes[i]);
        if (time !== null && close !== null && close > 0 && regular && (time < regular.start || time >= regular.end)) outside.push({ t: time, c: close });
      });
      return extendedQuote(outside, regular, regularPrice);
    } catch {
      return null;
    }
  }

  async getQuotes(symbols: readonly string[]): Promise<MarketQuote[]> {
    const valid = symbols.filter((s) => SYMBOL.test(s));
    const out: MarketQuote[] = [];
    const errors: unknown[] = [];
    // A few at a time: fast for a portfolio, gentle with the upstream.
    for (let i = 0; i < valid.length; i += 5) {
      const results = await Promise.allSettled(valid.slice(i, i + 5).map((s) => this.quote(s)));
      for (const r of results) {
        if (r.status === 'fulfilled') {
          if (r.value) out.push(r.value);
        } else errors.push(r.reason);
      }
    }
    // Everything failed (blocked, down): say so, so the next provider is tried and it is logged.
    if (out.length === 0 && errors.length > 0) throw errors[0] instanceof Error ? errors[0] : new Error(String(errors[0]));
    return out;
  }

  async searchSymbol(query: string): Promise<SymbolMatch[]> {
    const params = new URLSearchParams({ q: query.slice(0, 40), quotesCount: '15', newsCount: '0', listsCount: '0' });
    const r = (await this.get(`${this.baseUrl}/v1/finance/search?${params.toString()}`)) as { quotes?: unknown };
    if (!Array.isArray(r.quotes)) return [];
    return r.quotes
      .map((x: Record<string, unknown>) => ({
        symbol: String(x.symbol ?? '').toUpperCase(),
        name: String(x.longname ?? x.shortname ?? '').slice(0, 120),
        type: typeof x.quoteType === 'string' ? x.quoteType : null,
        exchange: typeof x.exchDisp === 'string' ? x.exchDisp : typeof x.exchange === 'string' ? x.exchange : null,
        currency: null,
      }))
      .filter((m) => SYMBOL.test(m.symbol) && m.name)
      .slice(0, 15);
  }
}

type QuoteSource = Pick<MarketDataProvider, 'getQuotes' | 'searchSymbol'> & { readonly label: string };

/**
 * Asks each provider in order: the symbols one misses (or all of them, if it
 * fails) go to the next. Failures are logged without URLs, so API keys never
 * reach the logs.
 */
export class ChainedQuotes implements Pick<MarketDataProvider, 'getQuotes' | 'searchSymbol'> {
  constructor(
    private readonly sources: readonly QuoteSource[],
    private readonly log: (message: string) => void = (m) => {
      console.warn(m);
      opLog({ category: 'AUTOMATION', severity: 'WARN', event: 'market.quote_failed', message: m });
    },
  ) {}

  private fail(label: string, what: string, error: unknown) {
    this.log(`market: ${label} ${what} failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  async getQuotes(symbols: readonly string[]): Promise<MarketQuote[]> {
    const out: MarketQuote[] = [];
    let missing = [...symbols];
    for (const source of this.sources) {
      if (missing.length === 0) break;
      try {
        const got = await source.getQuotes(missing);
        out.push(...got);
        missing = missing.filter((s) => !got.some((q) => q.symbol === s));
      } catch (error) {
        this.fail(source.label, 'quotes', error);
      }
    }
    return out;
  }

  async searchSymbol(query: string): Promise<SymbolMatch[]> {
    for (const source of this.sources) {
      try {
        const results = await source.searchSymbol(query);
        if (results.length > 0) return results;
      } catch (error) {
        this.fail(source.label, 'search', error);
      }
    }
    return [];
  }
}

/** Short-lived cache so many phones (or refreshes) do not hammer the providers. */
export class CachedMarket implements MarketDataProvider {
  private readonly charts = new Map<string, { value: PriceChart | null; at: number }>();
  private readonly quotes = new Map<string, { value: MarketQuote | null; at: number }>();
  private readonly searches = new Map<string, { value: SymbolMatch[]; at: number }>();
  private readonly rates = new Map<string, { value: FxQuote | null; at: number }>();

  constructor(
    private readonly quotesFrom: Pick<MarketDataProvider, 'getQuotes' | 'searchSymbol'>,
    private readonly ratesFrom: Pick<MarketDataProvider, 'getExchangeRates'>,
    private readonly now: () => number = Date.now,
    private readonly ttl = { quoteMs: 60_000, searchMs: 3_600_000, rateMs: 6 * 3_600_000, chartMs: 60_000 },
    private readonly chartsFrom?: { getChart(symbol: string, range: ChartRange): Promise<PriceChart | null> },
  ) {}

  /** Charts come from one provider (Yahoo); each symbol and range is cached for a minute. */
  async getChart(symbol: string, range: ChartRange): Promise<PriceChart | null> {
    if (!this.chartsFrom) return null;
    const key = `${symbol}:${range}`;
    const hit = this.charts.get(key);
    if (hit && this.now() - hit.at < this.ttl.chartMs) return hit.value;
    const value = await this.chartsFrom.getChart(symbol, range);
    this.charts.set(key, { value, at: this.now() });
    if (this.charts.size > 300) this.charts.delete(this.charts.keys().next().value as string);
    return value;
  }

  async getQuotes(symbols: readonly string[]): Promise<MarketQuote[]> {
    const t = this.now();
    const stale = symbols.filter((s) => {
      const c = this.quotes.get(s);
      return !c || t - c.at > this.ttl.quoteMs;
    });
    if (stale.length > 0) {
      const fresh = await this.quotesFrom.getQuotes(stale);
      for (const s of stale) this.quotes.set(s, { value: fresh.find((q) => q.symbol === s) ?? null, at: t });
    }
    return symbols.map((s) => this.quotes.get(s)?.value).filter((q): q is MarketQuote => !!q);
  }

  async searchSymbol(query: string): Promise<SymbolMatch[]> {
    const key = query.trim().toLowerCase();
    const c = this.searches.get(key);
    if (c && this.now() - c.at < this.ttl.searchMs) return c.value;
    const value = await this.quotesFrom.searchSymbol(query);
    this.searches.set(key, { value, at: this.now() });
    return value;
  }

  async getExchangeRates(base: string, currencies: readonly string[]): Promise<FxQuote[]> {
    const t = this.now();
    const stale = currencies.filter((c) => {
      const hit = this.rates.get(`${base}:${c}`);
      return !hit || t - hit.at > this.ttl.rateMs;
    });
    if (stale.length > 0) {
      const fresh = await this.ratesFrom.getExchangeRates(base, stale);
      for (const c of stale) this.rates.set(`${base}:${c}`, { value: fresh.find((q) => q.currency === c) ?? null, at: t });
    }
    return currencies.map((c) => this.rates.get(`${base}:${c}`)?.value).filter((q): q is FxQuote => !!q);
  }
}

export function marketFromEnv(env: Record<string, string | undefined>, fetcher?: Fetcher): CachedMarket {
  const key = env.SIENA_MARKET_FINNHUB_KEY?.trim();
  const named = (label: string, p: Pick<MarketDataProvider, 'getQuotes' | 'searchSymbol'>): QuoteSource => ({ label, getQuotes: (s) => p.getQuotes(s), searchSymbol: (q) => p.searchSymbol(q) });
  const sources: QuoteSource[] = [
    ...(key ? [named('finnhub', new FinnhubProvider(key, fetcher))] : []),
    named('yahoo', new YahooProvider(fetcher)),
    named('stooq', new StooqProvider(fetcher)),
  ];
  return new CachedMarket(new ChainedQuotes(sources), new FrankfurterProvider(fetcher), Date.now, undefined, new YahooProvider(fetcher));
}
