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

describe('split watch', () => {
  const quote = (price: string, asOf: string): MarketDataProvider => fakeProvider({ getQuotes: async () => [{ symbol: 'META', price, currency: 'USD', asOf, source: 'fake' }] });

  it('warns once when the price jumps by a whole factor, and never for an ordinary move', async () => {
    const e = await env();
    await e.services.market.refreshQuotes(e.ctx, quote('600', '2026-09-14T20:00:00Z'));
    await e.services.market.refreshQuotes(e.ctx, quote('630', '2026-09-15T14:00:00Z')); // +5%: nothing
    expect(await e.services.notifications.list(e.ctx)).toHaveLength(0);
    await e.services.market.refreshQuotes(e.ctx, quote('210', '2026-09-15T16:00:00Z')); // 630 → 210: split 3:1
    const alerts = await e.services.notifications.list(e.ctx);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ type: 'INVESTMENT', title: 'Posible split de META', relatedEntityType: 'asset', relatedEntityId: 'META', metadata: { suggestion: '3:1' } });
    // The same day's later refreshes (now compared with the new price) do not repeat it.
    await e.services.market.refreshQuotes(e.ctx, quote('211', '2026-09-15T17:00:00Z'));
    expect(await e.services.notifications.list(e.ctx)).toHaveLength(1);
  });

  it('a reverse split is suggested as 1:N, and a stale or last-trade price is not compared', async () => {
    const e = await env();
    // Only the buy price is known (a stock that simply rose): no alert.
    await e.services.market.refreshQuotes(e.ctx, quote('1800', '2026-09-13T14:00:00Z'));
    expect(await e.services.notifications.list(e.ctx)).toHaveLength(0);
    await e.services.market.refreshQuotes(e.ctx, quote('600', '2026-09-14T15:00:00Z'));
    await e.services.market.refreshQuotes(e.ctx, quote('1800.5', '2026-09-15T16:00:00Z'));
    const suggestions = (await e.services.notifications.list(e.ctx)).map((n) => n.metadata.suggestion);
    expect(suggestions.sort()).toEqual(['1:3', '3:1']); // 1800 → 600 was a split; 600 → 1800 a reverse split
  });
});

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

  it('a position registered today at its average cost is valued at the market price of the day', async () => {
    // GBM shows META bought long ago at an average of 593.35; it is registered today after the close.
    const e = await createTestEnv({ now: '2026-09-28T21:35:00.000Z' });
    const gbm = await e.services.accounts.createAccount(e.ctx, { name: 'GBM', type: 'BROKERAGE', currency: 'USD', openingBalance: '1000' });
    await e.services.investments.recordBuy(e.ctx, { accountId: gbm.id, symbol: 'META', quantity: '1.0341', unitPrice: '593.35' });
    // The day's quote carries the time of the last trade on the exchange (the close), earlier than the registration.
    const close = fakeProvider({ getQuotes: async () => [{ symbol: 'META', price: '715.63', currency: 'USD', asOf: '2026-09-28T20:00:00Z', source: 'fake' }] });
    await e.services.market.refreshQuotes(e.ctx, close);
    const snap = await e.services.finance.snapshot(e.ctx);
    const meta = e.services.finance.investments(snap, e.services.finance.valuations(snap)).portfolios[0]!.holdings.find((h) => h.asset.symbol === 'META')!;
    expect(meta.valuation.price).toMatchObject({ source: 'PROVIDER' });
    expect(meta.valuation.marketValueMinor).toBe(74_003n); // 1.0341 × 715.63 = 740.03

    // A quote from an earlier day never beats a newer trade.
    const e2 = await createTestEnv({ now: '2026-09-28T21:35:00.000Z' });
    const gbm2 = await e2.services.accounts.createAccount(e2.ctx, { name: 'GBM', type: 'BROKERAGE', currency: 'USD', openingBalance: '1000' });
    await e2.services.investments.recordBuy(e2.ctx, { accountId: gbm2.id, symbol: 'META', quantity: '1', unitPrice: '700' });
    await e2.services.market.refreshQuotes(e2.ctx, fakeProvider({ getQuotes: async () => [{ symbol: 'META', price: '650', currency: 'USD', asOf: '2026-09-25T20:00:00Z', source: 'fake' }] }));
    const snap2 = await e2.services.finance.snapshot(e2.ctx);
    const meta2 = e2.services.finance.investments(snap2, e2.services.finance.valuations(snap2)).portfolios[0]!.holdings[0]!;
    expect(meta2.valuation.price).toMatchObject({ source: 'LAST_TRADE' });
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
