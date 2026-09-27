import { describe, expect, it } from 'vitest';
import type { MarketDataProvider } from '../src';
import { toBase } from '../src';
import { createTestEnv } from '../src/testing/env';

function fakeProvider(overrides: Partial<MarketDataProvider> = {}): MarketDataProvider & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    async getQuotes(symbols) {
      calls.push([...symbols]);
      return [
        { symbol: 'META', price: '777.29', currency: 'USD', asOf: '2026-09-15T18:00:00Z', source: 'fake' },
        { symbol: 'MSFT', price: '516.10', currency: 'EUR', asOf: '2026-09-15T16:00:00Z', source: 'fake' },
        { symbol: 'EVIL', price: '1', currency: 'USD', asOf: '2026-09-15T16:00:00Z', source: 'fake' },
      ];
    },
    async searchSymbol() {
      return [{ symbol: 'META', name: 'Meta Platforms', type: 'Common Stock', exchange: 'NASDAQ', currency: 'USD' }];
    },
    async getExchangeRates(base, currencies) {
      return currencies.map((c) => ({ currency: c, base, rate: '18.4213', asOf: '2026-09-15', source: 'fake' }));
    },
    ...overrides,
  };
}

async function env() {
  const e = await createTestEnv({ now: '2026-09-15T18:00:00.000Z' });
  await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '1000' });
  const gbm = await e.services.accounts.createAccount(e.ctx, { name: 'GBM', type: 'BROKERAGE', currency: 'USD', openingBalance: '5000' });
  await e.services.investments.recordBuy(e.ctx, { accountId: gbm.id, symbol: 'META', quantity: '1', unitPrice: '600' });
  await e.services.investments.recordBuy(e.ctx, { accountId: gbm.id, symbol: 'MSFT', quantity: '1', unitPrice: '500' });
  await e.services.investments.recordBuy(e.ctx, { accountId: gbm.id, symbol: 'NBIS', quantity: '1', unitPrice: '100' });
  await e.services.investments.recordSell(e.ctx, { accountId: gbm.id, symbol: 'NBIS', quantity: '1', unitPrice: '110' });
  return e;
}

describe('market data (Alpha 0.4)', () => {
  it('prices held positions only, rejects other currencies, and keeps one provider price per day', async () => {
    const e = await env();
    const provider = fakeProvider();
    const r = await e.services.market.refreshQuotes(e.ctx, provider);
    expect(provider.calls[0]!.sort()).toEqual(['META', 'MSFT']); // NBIS is sold out
    expect(r).toEqual({ updated: 1, unchanged: 0, missing: [], mismatched: ['MSFT'] });
    const snap = await e.services.finance.snapshot(e.ctx);
    const inv = e.services.finance.investments(snap, e.services.finance.valuations(snap));
    const meta = inv.portfolios[0]!.holdings.find((h) => h.asset.symbol === 'META')!;
    expect(meta.valuation.price).toMatchObject({ source: 'PROVIDER' });
    expect(meta.valuation.marketValueMinor).toBe(77_729n);

    // Refreshing again the same day updates in place (no new rows).
    expect(await e.services.market.refreshQuotes(e.ctx, provider)).toMatchObject({ updated: 0, unchanged: 1 });
    const later = fakeProvider({ getQuotes: async () => [{ symbol: 'META', price: '780', currency: 'USD', asOf: '2026-09-15T17:00:00Z', source: 'fake' }] });
    expect(await e.services.market.refreshQuotes(e.ctx, later)).toMatchObject({ updated: 1 });
    const snaps = (await e.services.investments.listPriceSnapshots(e.ctx)).filter((s) => s.source === 'PROVIDER');
    expect(snaps).toHaveLength(1);
  });

  it('saves automatic exchange rates for the currencies in use', async () => {
    const e = await env();
    const r = await e.services.market.refreshRates(e.ctx, fakeProvider());
    expect(r).toEqual({ updated: 1, missing: [] });
    const snap = await e.services.finance.snapshot(e.ctx);
    expect(toBase(snap.fx, 10_000n, 'USD')).toBe(184_213n);
    expect(snap.fx.rates[0]).toMatchObject({ source: 'PROVIDER', effectiveOn: '2026-09-15' });
  });

  it('a provider outage keeps the last known values', async () => {
    const e = await env();
    const down = fakeProvider({
      getQuotes: async () => {
        throw new Error('network');
      },
    });
    await expect(e.services.market.refreshQuotes(e.ctx, down)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });
});
