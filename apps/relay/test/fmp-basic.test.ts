import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyzeTechnicals } from '@siena/domain';
import type { Fetcher } from '../src/market';
import { RelayStore } from '../src/store';
import { developmentMarketFromEnv, FmpBasicDevelopmentProvider } from '../src/market-data/fmp-basic';
import type { DevelopmentInstrument } from '../src/market-data/fmp-basic';

const instrument: DevelopmentInstrument = { assetId: 'internal-apple-id', providerSymbol: 'AAPL', originalMarket: 'NASDAQ', currency: 'USD' };
const eod = [{ symbol: 'AAPL', date: '2026-10-06', price: 100, volume: 1000 }, { symbol: 'AAPL', date: '2026-10-05', price: 99, volume: 900 }];
const profile = [{ symbol: 'AAPL', companyName: 'Apple Inc.', currency: 'USD', exchange: 'NASDAQ', isin: 'US0378331005' }];
function setup(options: { dailyLimit?: number; timeoutMs?: number } = {}) {
  const store = new RelayStore(':memory:');
  let time = Date.parse('2026-10-07T12:00:00Z'); let status = 200; let body: unknown = eod;
  const calls: string[] = [];
  const fetcher: Fetcher = async (url) => { calls.push(url); return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => '' }; };
  const provider = new FmpBasicDevelopmentProvider({ key: 'test-secret', fetcher, now: () => time, reserve: (scope, limit, at) => store.reserveMarketCall(scope, limit, at), ...options });
  return { provider, store, calls, advance: (ms: number) => { time += ms; }, upstream: (value: unknown, code = 200) => { body = value; status = code; } };
}
const history = (p: FmpBasicDevelopmentProvider, i = instrument) => p.getEndOfDayPrices(i, '2026-10-01', '2026-10-06');

describe('FMP Basic evaluation adapter (mock upstream only)', () => {
  it('normalizes EOD prices, coalesces requests and isolates cache by stable identity', async () => {
    const { provider: p, store, calls } = setup();
    try {
      const [a, b] = await Promise.all([history(p), history(p)]);
      expect(a).toEqual(b); expect(calls).toHaveLength(1);
      expect(a.data.prices).toEqual([{ date: '2026-10-05', price: '99', volume: 900 }, { date: '2026-10-06', price: '100', volume: 1000 }]);
      expect(a.data.adjustment).toBe('UNKNOWN'); expect(a.state).toBe('READY');
      a.data.instrument.assetId = 'mutated';
      const cached = await history(p); expect(cached.cached).toBe(true); expect(cached.data.instrument.assetId).toBe(instrument.assetId);
      await history(p, { ...instrument, assetId: 'other-listing-id' }); expect(calls).toHaveLength(2);
    } finally { store.close(); }
  });
  it('Scout dispatch budget is shared across concurrent calls and is never reserved for cache hits',async()=>{
    const {provider:p,store,calls,advance}=setup();let dispatches=0;const reserve=()=>{dispatches++;return dispatches<=1;};
    try{
      const a=await p.getEndOfDayPrices(instrument,'2026-10-01','2026-10-06',undefined,reserve);
      const cache=await p.getEndOfDayPrices(instrument,'2026-10-01','2026-10-06',undefined,()=>false);
      expect(cache.cached).toBe(true);expect(dispatches).toBe(1);expect(calls).toHaveLength(1);
      advance(7*3600000);const stale=await p.getEndOfDayPrices(instrument,'2026-10-01','2026-10-06',undefined,()=>false);
      expect(stale.state).toBe('STALE_DATA');expect(stale.retrievedAt).toBe(a.retrievedAt);expect(calls).toHaveLength(1);
      await expect(p.getProfile(instrument,undefined,()=>false)).rejects.toMatchObject({code:'RATE_LIMITED'});expect(calls).toHaveLength(1);
    }finally{store.close();}
  });
  it('serves validated reference profiles and detects unsupported premium capabilities without a call', async () => {
    const { provider: p, store, calls, upstream } = setup();
    try {
      upstream(profile); expect((await p.getProfile(instrument)).data.isin).toBe('US0378331005');
      expect(p.capability('PROFILE').evidence).toBe('USER_DECLARED');
      for (const capability of ['OHLCV', 'ADJUSTED_OHLCV', 'FINANCIALS', 'NEWS', 'EARNINGS', 'ESTIMATES', 'CORPORATE_ACTIONS'] as const) expect(p.capability(capability).available).toBe(false);
      await expect(p.getHistoricalSeries({ symbol: 'AAPL', from: '2026-10-01', to: '2026-10-06' })).rejects.toMatchObject({ code: 'UNSUPPORTED' });
      expect(calls).toHaveLength(1);
    } finally { store.close(); }
  });
  it('blocks requests beyond a low persistent quota and returns marked stale cache', async () => {
    const { provider: p, store, calls, advance } = setup({ dailyLimit: 1 });
    try {
      const first = await history(p); advance(7 * 3_600_000);
      const stale = await history(p); expect(stale.state).toBe('STALE_DATA'); expect(stale.degradedReason).toBe('RATE_LIMITED'); expect(stale.retrievedAt).toBe(first.retrievedAt);
      await expect(p.getProfile(instrument)).rejects.toMatchObject({ code: 'RATE_LIMITED' }); expect(calls).toHaveLength(1);
      advance(24 * 3_600_000); await history(p); expect(calls).toHaveLength(2);
    } finally { store.close(); }
  });
  it('preserves rolling quota across restart and fails closed on corrupted counters or clock rollback', () => {
    const dir = mkdtempSync(join(tmpdir(), 'siena-fmp-')); const file = join(dir, 'relay.db'); const key = 'market.fmp.basic.fixture'; const at = Date.parse('2026-10-07T12:00:00Z');
    let store = new RelayStore(file);
    try {
      expect(store.reserveMarketCall(key, 2, at)).toBe(true); store.close(); store = new RelayStore(file);
      expect(store.reserveMarketCall(key, 2, at + 1)).toBe(true); expect(store.reserveMarketCall(key, 2, at + 2)).toBe(false);
      expect(store.reserveMarketCall(key, 2, at - 1)).toBe(false);
      expect(store.reserveMarketCall(key, 2, at + 86_400_000)).toBe(true);
      store.setSetting(key, 'bad-json', new Date(at).toISOString()); expect(store.reserveMarketCall(key, 2, at)).toBe(false);
    } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
  });
  it('uses a conservative six-per-minute burst limit without automatic retry', async () => {
    const { provider: p, store, calls, advance } = setup();
    try {
      for (let i = 0; i < 6; i++) await history(p, { ...instrument, assetId: `asset-${i}` });
      await expect(history(p, { ...instrument, assetId: 'asset-7' })).rejects.toMatchObject({ code: 'RATE_LIMITED' }); expect(calls).toHaveLength(6);
      advance(60_000); await history(p, { ...instrument, assetId: 'asset-7' }); expect(calls).toHaveLength(7);
    } finally { store.close(); }
  });
  it('detects upstream entitlement denial and never retries paid endpoints', async () => {
    const { provider: p, store, calls, upstream } = setup();
    try {
      upstream({ 'Error Message': 'Upgrade to premium test-secret' }, 402);
      await expect(history(p)).rejects.toMatchObject({ code: 'UNSUPPORTED', message: 'Provider fmp-basic-development: UNSUPPORTED' });
      expect(p.capability('EOD_HISTORY').evidence).toBe('RUNTIME_DENIED'); expect(p.capabilities.has('EOD_HISTORY')).toBe(false);
      await expect(history(p)).rejects.toMatchObject({ code: 'UNSUPPORTED' }); expect(calls).toHaveLength(1);
      upstream(profile); await p.getProfile(instrument); expect(p.capabilities.has('PROFILE')).toBe(true);
    } finally { store.close(); }
  });
  it('detects 200 premium error envelopes without inferring data', async () => {
    const { provider: p, store, upstream } = setup();
    try { upstream({ 'Error Message': 'Special Endpoint: premium subscription' }); await expect(history(p)).rejects.toMatchObject({ code: 'UNSUPPORTED' }); }
    finally { store.close(); }
  });
  it('degrades on provider outages only within bounded staleness and rejects malformed data', async () => {
    const { provider: p, store, advance, upstream } = setup();
    try {
      await history(p); advance(7 * 3_600_000); upstream({}, 503);
      expect((await history(p)).degradedReason).toBe('UNAVAILABLE'); advance(24 * 3_600_000);
      await expect(history(p)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
      upstream([{ ...eod[0], price: -1 }]); await expect(history(p)).rejects.toMatchObject({ code: 'INVALID_DATA' });
    } finally { store.close(); }
  });
  it('rejects unverified listing currencies/identity mismatches and duplicate or future dates', async () => {
    const { provider: p, store, upstream, calls } = setup();
    try {
      await expect(history(p, { ...instrument, currency: 'MXN' } as unknown as DevelopmentInstrument)).rejects.toMatchObject({ code: 'INVALID_DATA' }); expect(calls).toHaveLength(0);
      await expect(p.getEndOfDayPrices({ ...instrument, representation: 'LOCAL', providerMarket: null }, '2026-10-01', '2026-10-06')).rejects.toMatchObject({ code: 'INVALID_DATA' });
      await expect(p.getEndOfDayPrices({ ...instrument, representation: 'ORIGINAL', providerMarket: 'NYSE' }, '2026-10-01', '2026-10-06')).rejects.toMatchObject({ code: 'INVALID_DATA' });
      upstream([{ ...eod[0], symbol: 'OTHER' }]); await expect(history(p)).rejects.toMatchObject({ code: 'INVALID_DATA' });
      upstream([eod[0], eod[0]]); await expect(history(p)).rejects.toMatchObject({ code: 'INVALID_DATA' });
      upstream([{ ...profile[0], exchange: 'NYSE' }]); await expect(p.getProfile(instrument)).rejects.toMatchObject({ code: 'INVALID_DATA' });
      await expect(p.getEndOfDayPrices(instrument, '2026-10-01', '2027-01-01')).rejects.toMatchObject({ code: 'INVALID_DATA' });
    } finally { store.close(); }
  });
  it('sanitizes transport errors and caller cancellation; timeout is typed', async () => {
    const store = new RelayStore(':memory:');
    try {
      const reserve = (scope: string, limit: number, at: number) => store.reserveMarketCall(scope, limit, at);
      const failing = new FmpBasicDevelopmentProvider({ key: 'secret', reserve, fetcher: async () => { throw new Error('https://vendor?apikey=secret'); } });
      await expect(history(failing)).rejects.toMatchObject({ code: 'UNAVAILABLE', message: 'Provider fmp-basic-development: UNAVAILABLE' });
      const signal = AbortSignal.abort(); await expect(failing.getEndOfDayPrices(instrument, '2026-10-01', '2026-10-06', signal)).rejects.toMatchObject({ code: 'CANCELLED' });
      const slow: Fetcher = (_url, init) => new Promise((_resolve, reject) => { init!.signal!.addEventListener('abort', () => reject(new Error('transport abort'))); });
      const timed = new FmpBasicDevelopmentProvider({ key: 'secret', reserve, fetcher: slow, timeoutMs: 5 });
      await expect(history(timed)).rejects.toMatchObject({ code: 'TIMEOUT' });
    } finally { store.close(); }
  });
  it('is available only in explicitly requested development mode and never in production', async () => {
    const store = new RelayStore(':memory:');
    try {
      expect(developmentMarketFromEnv({}, store)).toBeNull();
      expect(developmentMarketFromEnv({ NODE_ENV: 'production', SIENA_AGENT_MARKET_MODE: 'development', SIENA_MARKET_FMP_KEY: 'secret' }, store)).toBeNull();
      const p = developmentMarketFromEnv({ SIENA_AGENT_MARKET_MODE: 'development' }, store)!;
      expect(p.capabilities.size).toBe(0); await expect(history(p)).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
    } finally { store.close(); }
  });
  it('keeps technical Foundation testable with adjusted fixtures independent of premium access', () => {
    const result = analyzeTechnicals({ symbol: 'FIXTURE', currency: 'USD', source: 'fixture-only', retrievedAt: '2026-10-07T12:00:00Z', marketTimestamp: '2026-10-06T23:59:59Z', adjustment: 'SPLIT_ADJUSTED', fullListingHistory: false, candles: Array.from({ length: 35 }, (_, i) => ({ date: new Date(Date.UTC(2026, 8, i + 1)).toISOString().slice(0, 10), open: '100', high: '101', low: '99', close: '100', volume: 100 })) });
    expect(result.rsi14).toBe(50); expect(result.state).toBe('PARTIAL_DATA');
  });
});
