import type { FxQuote, MarketDataProvider, MarketQuote, SymbolMatch } from '@siena/domain';

/**
 * Market data providers for the Siena server (Alpha 0.4). API keys live only
 * here (environment variables), never on the phone. Every response is
 * validated and reduced to the fields Siena uses.
 *
 *   Quotes & search: Finnhub (SIENA_MARKET_FINNHUB_KEY) or, without a key,
 *                    Stooq's public CSV for US tickers (no search).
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
    const lines = (await res.text()).trim().split(/\r?\n/).slice(1);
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
      } catch {
        // Skip this currency; the others still update.
      }
    }
    return out;
  }
}

/** Short-lived cache so many phones (or refreshes) do not hammer the providers. */
export class CachedMarket implements MarketDataProvider {
  private readonly quotes = new Map<string, { value: MarketQuote | null; at: number }>();
  private readonly searches = new Map<string, { value: SymbolMatch[]; at: number }>();
  private readonly rates = new Map<string, { value: FxQuote | null; at: number }>();

  constructor(
    private readonly quotesFrom: Pick<MarketDataProvider, 'getQuotes' | 'searchSymbol'>,
    private readonly ratesFrom: Pick<MarketDataProvider, 'getExchangeRates'>,
    private readonly now: () => number = Date.now,
    private readonly ttl = { quoteMs: 60_000, searchMs: 3_600_000, rateMs: 6 * 3_600_000 },
  ) {}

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
  const quotes = key ? new FinnhubProvider(key, fetcher) : new StooqProvider(fetcher);
  return new CachedMarket(quotes, new FrankfurterProvider(fetcher));
}
