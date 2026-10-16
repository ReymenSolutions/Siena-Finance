import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { MarketDataProvider } from '@siena/domain';
import { createRelay } from '../src/app';
import type { Fetcher } from '../src/market';
import { CachedMarket, ChainedQuotes, FinnhubProvider, FrankfurterProvider, StooqProvider, YahooProvider } from '../src/market';
import { RelayStore } from '../src/store';

const PAIRING = 'codigo-de-emparejamiento-123';
const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((c) => c()));

/** Fake upstream: records URLs, answers from a table (never touches the network). */
function fakeFetch(table: Record<string, unknown>, calls: string[] = []): Fetcher {
  return async (url) => {
    calls.push(url);
    const key = Object.keys(table).find((k) => url.includes(k));
    if (!key) return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
    const body = table[key];
    return { ok: true, status: 200, json: async () => body, text: async () => String(body) };
  };
}

describe('market providers', () => {
  it('Finnhub: quote + profile currency; search; the API key only goes upstream', async () => {
    const calls: string[] = [];
    const f = fakeFetch(
      {
        '/quote?symbol=META': { c: 777.29, dp: 1.5, t: 1789488000 },
        '/stock/profile2?symbol=META': { currency: 'USD', name: 'Meta Platforms Inc' },
        '/quote?symbol=AMXB.MX': { c: 18.2, t: 1789488000 },
        '/stock/profile2?symbol=AMXB.MX': { currency: 'MXN', name: 'América Móvil' },
        '/search?q=meta': { result: [{ symbol: 'META', description: 'META PLATFORMS INC', type: 'Common Stock' }, { symbol: 'bad symbol!', description: 'x' }] },
      },
      calls,
    );
    const p = new FinnhubProvider('secret-key', f);
    const quotes = await p.getQuotes(['META', 'AMXB.MX', 'NOPE']);
    expect(quotes).toEqual([
      { symbol: 'META', price: '777.29', currency: 'USD', asOf: new Date(1789488000 * 1000).toISOString(), name: 'Meta Platforms Inc', changePercent: 1.5, source: 'finnhub' },
      expect.objectContaining({ symbol: 'AMXB.MX', currency: 'MXN', price: '18.2' }),
    ]);
    expect(await p.searchSymbol('meta')).toEqual([{ symbol: 'META', name: 'META PLATFORMS INC', type: 'Common Stock', exchange: null, currency: null }]);
    expect(calls.every((u) => u.includes('token=secret-key'))).toBe(true);
  });

  it('Stooq (no key) parses the CSV for US tickers', async () => {
    const csv = 'Symbol,Date,Time,Close\nMSFT.US,2026-09-15,22:00:07,516.1\nMETA.US,N/D,N/D,N/D\n';
    const p = new StooqProvider(fakeFetch({ 'stooq.com': csv }));
    expect(await p.getQuotes(['MSFT', 'META'])).toEqual([{ symbol: 'MSFT', price: '516.1', currency: 'USD', asOf: '2026-09-15T22:00:07.000Z', source: 'stooq' }]);
  });

  it('Stooq: a page that is not the CSV is an error, not an empty answer', async () => {
    const p = new StooqProvider(fakeFetch({ 'stooq.com': 'Get your apikey: https://stooq.com/…' }));
    await expect(p.getQuotes(['MSFT'])).rejects.toThrow(/unexpected response/);
  });

  it('Yahoo (no key): quotes in their own currency, change vs previous close; search', async () => {
    const calls: string[] = [];
    const chart = (meta: Record<string, unknown>) => ({ chart: { result: [{ meta }], error: null } });
    const p = new YahooProvider(
      fakeFetch(
        {
          '/chart/META?': chart({ currency: 'USD', symbol: 'META', regularMarketPrice: 777.29, regularMarketTime: 1789488000, chartPreviousClose: 765.8, longName: 'Meta Platforms, Inc.' }),
          '/chart/WALMEX.MX?': chart({ currency: 'MXN', symbol: 'WALMEX.MX', regularMarketPrice: 55.1, regularMarketTime: 1789488000 }),
          '/chart/NOPE?': { chart: { result: null, error: { code: 'Not Found' } } },
          '/v1/finance/search?q=walmart': { quotes: [{ symbol: 'WALMEX.MX', longname: 'Wal-Mart de México', quoteType: 'EQUITY', exchDisp: 'Mexico' }, { symbol: 'bad!', shortname: 'x' }] },
        },
        calls,
      ),
    );
    expect(await p.getQuotes(['META', 'WALMEX.MX', 'NOPE'])).toEqual([
      { symbol: 'META', price: '777.29', currency: 'USD', asOf: new Date(1789488000 * 1000).toISOString(), name: 'Meta Platforms, Inc.', changePercent: 1.5, source: 'yahoo' },
      expect.objectContaining({ symbol: 'WALMEX.MX', currency: 'MXN', price: '55.1', changePercent: null }),
    ]);
    expect(await p.searchSymbol('walmart')).toEqual([{ symbol: 'WALMEX.MX', name: 'Wal-Mart de México', type: 'EQUITY', exchange: 'Mexico', currency: null }]);
  });

  it('Yahoo: when every request fails it throws, so the next provider is tried', async () => {
    const p = new YahooProvider(async () => ({ ok: false, status: 429, json: async () => ({}), text: async () => '' }));
    await expect(p.getQuotes(['META'])).rejects.toThrow('upstream 429');
  });

  it('chains providers: missing symbols go to the next one; failures are logged', async () => {
    const logs: string[] = [];
    const q = (symbol: string, source: string) => ({ symbol, price: '1', currency: 'USD', asOf: '2026-09-15T00:00:00Z', source });
    const chain = new ChainedQuotes(
      [
        { label: 'down', getQuotes: async () => Promise.reject(new Error('upstream 403')), searchSymbol: async () => Promise.reject(new Error('upstream 403')) },
        { label: 'partial', getQuotes: async (s) => s.filter((x) => x === 'A').map((x) => q(x, 'partial')), searchSymbol: async () => [] },
        { label: 'rest', getQuotes: async (s) => s.map((x) => q(x, 'rest')), searchSymbol: async () => [{ symbol: 'A', name: 'A Corp', type: null, exchange: null, currency: null }] },
      ],
      (m) => logs.push(m),
    );
    expect((await chain.getQuotes(['A', 'B'])).map((x) => `${x.symbol}:${x.source}`)).toEqual(['A:partial', 'B:rest']);
    expect(await chain.searchSymbol('a')).toHaveLength(1);
    expect(logs).toEqual(['market: down quotes failed: upstream 403', 'market: down search failed: upstream 403']);
  });

  it('Frankfurter prices 1 unit of each currency in the base currency', async () => {
    const calls: string[] = [];
    const p = new FrankfurterProvider(fakeFetch({ 'base=USD&symbols=MXN': { date: '2026-09-15', rates: { MXN: 18.4213 } }, 'base=EUR&symbols=MXN': { date: '2026-09-15', rates: { MXN: 20.1 } } }, calls));
    expect(await p.getExchangeRates('MXN', ['USD', 'EUR', 'XXX1'])).toEqual([
      { currency: 'USD', base: 'MXN', rate: '18.4213', asOf: '2026-09-15', source: 'frankfurter' },
      { currency: 'EUR', base: 'MXN', rate: '20.1', asOf: '2026-09-15', source: 'frankfurter' },
    ]);
    expect(calls).toHaveLength(2);
  });

  it('caches quotes for a minute', async () => {
    let t = 0;
    let hits = 0;
    const quotes: Pick<MarketDataProvider, 'getQuotes' | 'searchSymbol'> = {
      getQuotes: async (s) => (hits++, s.map((symbol) => ({ symbol, price: '1', currency: 'USD', asOf: '2026-09-15T00:00:00Z', source: 't' }))),
      searchSymbol: async () => [],
    };
    const m = new CachedMarket(quotes, { getExchangeRates: async () => [] }, () => t);
    await m.getQuotes(['A']);
    await m.getQuotes(['A']);
    expect(hits).toBe(1);
    t = 61_000;
    await m.getQuotes(['A']);
    expect(hits).toBe(2);
  });
});

describe('gráfica de una acción', () => {
  const yahoo = {
    chart: {
      result: [
        {
          meta: { currency: 'USD', regularMarketPrice: 166.26, regularMarketTime: 1_791_000_000, chartPreviousClose: 160.04, previousClose: 160.04, regularMarketDayHigh: 168.1, regularMarketDayLow: 154.02, regularMarketVolume: 11_969_036, fiftyTwoWeekHigh: 217.1, fiftyTwoWeekLow: 132.66, fullExchangeName: 'NYSE', longName: 'Vistra Corp.' },
          timestamp: [1_790_990_000, 1_790_990_300, 1_790_990_600, 1_790_990_900],
          indicators: { quote: [{ open: [null, 154.77, 155, 156], close: [155.1, null, 160.5, 166.26], volume: [1000, 0, 2000, 3000] }] },
        },
      ],
    },
  };

  it('Yahoo: the day series with its statistics; gaps are skipped; bad ranges and answers give nothing', async () => {
    const calls: string[] = [];
    const y = new YahooProvider(fakeFetch({ '/v8/finance/chart/VST': yahoo }, calls));
    const chart = (await y.getChart('VST', '1D'))!;
    expect(calls[0]).toContain('range=1d&interval=5m');
    expect(chart.points.map((p) => p.c)).toEqual([155.1, 160.5, 166.26]); // the null close was dropped
    expect(chart).toMatchObject({ symbol: 'VST', currency: 'USD', price: 166.26, previousClose: 160.04, source: 'yahoo' });
    expect(chart.stats).toMatchObject({ open: 154.77, dayHigh: 168.1, dayLow: 154.02, volume: 11_969_036, yearHigh: 217.1, yearLow: 132.66, exchange: 'NYSE', name: 'Vistra Corp.' });
    expect((await y.getChart('VST', '5Y'))!.stats.open).toBeNull(); // the open is the day's: only the 1D chart has it
    expect(calls[1]).toContain('range=5y&interval=1wk');
    await expect(y.getChart('NOPE', '1D')).rejects.toThrow(/upstream 404/); // upstream 404 → error, caught by the caller
  });

  it('Yahoo: the price after the close (and before the open) is read apart from the regular line, for any range', async () => {
    const regular = { start: 1_790_980_000, end: 1_790_990_500 };
    const answer = {
      chart: {
        result: [
          {
            meta: { currency: 'USD', regularMarketPrice: 166.26, regularMarketTime: 1_790_990_400, chartPreviousClose: 160.04, currentTradingPeriod: { pre: { start: 1_790_970_000, end: regular.start }, regular, post: { start: regular.end, end: 1_791_005_000 } } },
            timestamp: [1_790_975_000, 1_790_985_000, 1_790_990_400, 1_790_992_000, 1_790_999_000],
            indicators: { quote: [{ open: [], close: [159.9, 163, 166.26, 166.9, 167.4], volume: [] }] },
          },
        ],
      },
    };
    const calls: string[] = [];
    const y = new YahooProvider(fakeFetch({ '/v8/finance/chart/VST': answer }, calls));
    const day = (await y.getChart('VST', '1D'))!;
    expect(calls[0]).toContain('includePrePost=true');
    expect(day.points.map((p) => p.c)).toEqual([163, 166.26]); // the regular session only
    expect(day.extended).toEqual({ session: 'POST', price: 167.4, asOf: new Date(1_790_999_000 * 1000).toISOString(), change: 1.14, changePercent: 0.69 });
    // Another range: the same extended price from one extra light request.
    const year = (await y.getChart('VST', '1Y'))!;
    expect(year.extended).toMatchObject({ session: 'POST', price: 167.4 });
    // Nothing traded outside the session (or no session data): no extended price.
    expect((await new YahooProvider(fakeFetch({ '/v8/finance/chart/VST': yahoo }, [])).getChart('VST', '1D'))!.extended).toBeNull();
  });

  it('CachedMarket keeps each symbol and range for a minute', async () => {
    const calls: string[] = [];
    let now = 0;
    const m = new CachedMarket({ getQuotes: async () => [], searchSymbol: async () => [] }, { getExchangeRates: async () => [] }, () => now, undefined, new YahooProvider(fakeFetch({ '/v8/finance/chart/VST': yahoo }, calls)));
    // The extended price of a range other than the day is one more light request (the day's own 5m series), not counted here.
    await m.getChart('VST', '1D');
    await m.getChart('VST', '1D');
    expect(calls).toHaveLength(1);
    await m.getChart('VST', '1M');
    expect(calls.filter((c) => c.includes('range=1mo'))).toHaveLength(1);
    now = 61_000;
    await m.getChart('VST', '1D');
    expect(calls.filter((c) => c.includes('range=1d&interval=5m'))).toHaveLength(3); // the day twice (each minute) + the extra of 1M
  });
});

describe('relay market endpoints', () => {
  async function start(market?: MarketDataProvider) {
    const store = new RelayStore(':memory:');
    const handle = createRelay({ store, pairingCode: PAIRING, ...(market ? { market } : {}) });
    const server = createServer((req, res) => void handle(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    closers.push(() => (server.close(), store.close()));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = async (path: string, auth?: string, init: RequestInit = {}) => {
      const res = await fetch(`${origin}${path}`, { ...init, headers: { 'x-forwarded-proto': 'https', ...(auth ? { authorization: auth } : {}), ...(init.headers as Record<string, string>) } });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const paired = await call('/api/shortcuts/v1/devices', undefined, { method: 'POST', headers: { 'x-siena-pairing-code': PAIRING, 'content-type': 'application/json' }, body: '{}' });
    return { call, device: `Device ${String(paired.body.deviceId)}.${String(paired.body.deviceSecret)}` };
  }
  const provider: MarketDataProvider = {
    getQuotes: async (s) => s.map((symbol) => ({ symbol, price: '10', currency: 'USD', asOf: '2026-09-15T00:00:00Z', source: 't' })),
    searchSymbol: async (q) => [{ symbol: q.toUpperCase(), name: 'X', type: null, exchange: null, currency: null }],
    getExchangeRates: async (base, cs) => cs.map((c) => ({ currency: c, base, rate: '18', asOf: '2026-09-15', source: 't' })),
  };

  it('serves a stock chart wrapped as { chart }, 404 without one, 400 for bad input', async () => {
    const chart = { symbol: 'VST', currency: 'USD', range: '1D', points: [{ t: 1, c: 1 }, { t: 2, c: 2 }], price: 2, previousClose: 1, stats: {}, asOf: '2026-09-15T00:00:00Z', source: 'yahoo' };
    const { call, device } = await start({ ...provider, getChart: async (symbol) => (symbol === 'VST' ? (chart as never) : null) });
    expect((await call('/api/market/v1/chart?symbol=VST&range=1D', device)).body).toEqual({ chart });
    expect((await call('/api/market/v1/chart?symbol=ZZZ&range=1D', device)).status).toBe(404);
    expect((await call('/api/market/v1/chart?symbol=VST&range=9Y', device)).status).toBe(400);
    expect((await call('/api/market/v1/chart?symbol=VST')).status).toBe(401);
  });

  it('serves quotes, search and fx to a paired phone only', async () => {
    const { call, device } = await start(provider);
    expect((await call('/api/market/v1/quotes?symbols=META,MSFT', device)).body.quotes).toHaveLength(2);
    expect((await call('/api/market/v1/search?q=meta', device)).body.results).toEqual([{ symbol: 'META', name: 'X', type: null, exchange: null, currency: null }]);
    expect((await call('/api/market/v1/fx?base=MXN&currencies=USD', device)).body.rates).toEqual([{ currency: 'USD', base: 'MXN', rate: '18', asOf: '2026-09-15', source: 't' }]);
    expect((await call('/api/market/v1/quotes?symbols=META')).status).toBe(401);
    expect((await call('/api/market/v1/quotes?symbols=META', 'Bearer sst_' + 'x'.repeat(43))).status).toBe(401);
    expect((await call('/api/market/v1/quotes?symbols=META;DROP', device)).status).toBe(400);
    expect((await call('/api/market/v1/fx?base=MX&currencies=USD', device)).status).toBe(400);
  });

  it('reports a missing or failing provider without leaking details', async () => {
    const none = await start();
    expect((await none.call('/api/market/v1/quotes?symbols=META', none.device)).status).toBe(503);
    const broken = await start({ ...provider, getQuotes: async () => { throw new Error('secret upstream detail'); } });
    const r = await broken.call('/api/market/v1/quotes?symbols=META', broken.device);
    expect(r.status).toBe(502);
    expect(JSON.stringify(r.body)).not.toContain('secret');
  });
});
