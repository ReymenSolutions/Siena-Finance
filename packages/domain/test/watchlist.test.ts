import { describe, expect, it } from 'vitest';
import { guidedReading } from '../src/investments/guided-reading';
import { newlyReached, watchStatus } from '../src/investments/watchlist';
import type { WatchItem } from '../src/investments/watchlist';
import { technicals } from '../src/market/technicals';

const item = (p: Partial<WatchItem> = {}): WatchItem => ({ id: '1', symbol: 'VST', name: 'Vistra', currency: 'USD', buyBelow: 100, sellAbove: 150, note: '', addedOn: '2026-10-09', notified: null, ...p });

describe('watchlist', () => {
  it('compares the price with the person’s own targets', () => {
    expect(watchStatus(item(), 99)).toBe('BUY_ZONE');
    expect(watchStatus(item(), 100)).toBe('BUY_ZONE');
    expect(watchStatus(item(), 150)).toBe('SELL_ZONE');
    expect(watchStatus(item(), 120)).toBe('WATCHING');
    expect(watchStatus(item({ buyBelow: null, sellAbove: null }), 5)).toBe('WATCHING');
    expect(watchStatus(item(), null)).toBe('WATCHING');
  });

  it('announces a reached target once', () => {
    const prices = new Map([['VST', 95]]);
    expect(newlyReached([item()], prices).map((r) => r.side)).toEqual(['BUY']);
    expect(newlyReached([item({ notified: 'BUY' })], prices)).toEqual([]);
    expect(newlyReached([item({ notified: 'BUY' })], new Map([['VST', 160]])).map((r) => r.side)).toEqual(['SELL']);
  });
});

describe('guidedReading', () => {
  const rising = Array.from({ length: 260 }, (_, i) => ({ t: i, c: 100 + i * 0.5 + (i % 3) }));
  it('explains each point with its steps and never recommends', () => {
    const t = technicals(rising)!;
    const r = guidedReading(t, null);
    expect(r.points.map((p) => p.id)).toEqual(['trend', 'rsi', 'momentum', 'range', 'volatility']);
    expect(r.points.every((p) => p.how.length >= 2)).toBe(true);
    expect(r.points[0]!.tone).toBe('positive');
    expect(r.disclaimer).toMatch(/No es asesoría/);
  });
  it('says there is not enough history instead of inventing a reading', () => {
    expect(guidedReading({ price: 1, sma20: null, sma50: null, sma200: null, rsi14: null, change1m: null, change3m: null, change1y: null, volatility30: null, rangePosition: null, high: 1, low: 1 }).points).toEqual([]);
  });
});

describe('WatchlistService', () => {
  it('adds, re-arms on new targets, rejects duplicates and removes', async () => {
    const { createTestEnv } = await import('../src/testing/env');
    const e = await createTestEnv({ now: '2026-10-05T18:00:00.000Z' });
    const w = e.services.watchlist;
    const added = await w.add(e.ctx, { symbol: 'vst', name: 'Vistra', buyBelow: 100, sellAbove: 150 });
    expect(added).toMatchObject({ symbol: 'VST', currency: 'USD', buyBelow: 100, notified: null });
    await expect(w.add(e.ctx, { symbol: 'VST' })).rejects.toThrow(/ya está/);
    await expect(w.add(e.ctx, { symbol: 'AAPL', buyBelow: 200, sellAbove: 100 })).rejects.toThrow(/menor/);
    await w.update(e.ctx, added.id, { notified: 'BUY' });
    expect((await w.list(e.ctx))[0]!.notified).toBe('BUY');
    expect((await w.update(e.ctx, added.id, { buyBelow: 90 })).notified).toBeNull();
    expect((await e.services.settings.getSettings(e.ctx)).watchlist).toHaveLength(1);
    await w.remove(e.ctx, added.id);
    expect(await w.list(e.ctx)).toEqual([]);
  });
});

describe('WatchlistService.checkPrices', () => {
  it('notifies once per reached target and re-arms when the price leaves the zone', async () => {
    const { createTestEnv } = await import('../src/testing/env');
    const e = await createTestEnv({ now: '2026-10-05T18:00:00.000Z' });
    const w = e.services.watchlist;
    await w.add(e.ctx, { symbol: 'VST', buyBelow: 100, sellAbove: 150 });
    expect(await w.checkPrices(e.ctx, new Map([['VST', 120]]))).toEqual([]);
    expect(await w.checkPrices(e.ctx, new Map([['VST', 95]]))).toEqual([{ symbol: 'VST', side: 'BUY', price: 95 }]);
    expect(await w.checkPrices(e.ctx, new Map([['VST', 94]]))).toEqual([]);
    expect((await e.services.notifications.list(e.ctx)).filter((n) => n.metadata.watchlist)).toHaveLength(1);
    expect(await w.checkPrices(e.ctx, new Map([['VST', 120]]))).toEqual([]);
    expect((await w.list(e.ctx))[0]!.notified).toBeNull();
    expect(await w.checkPrices(e.ctx, new Map([['VST', 90]]))).toHaveLength(1);
    expect((await e.services.notifications.list(e.ctx)).filter((n) => n.metadata.watchlist)).toHaveLength(1); // same target: deduped
  });
});

describe('study checklist', () => {
  it('counts filled points, saves the study and sums the mix', async () => {
    const { studyProgress, followedMix, EMPTY_STUDY } = await import('../src/investments/watchlist');
    const { createTestEnv } = await import('../src/testing/env');
    expect(studyProgress(undefined)).toEqual({ done: 0, total: 6 });
    const e = await createTestEnv({ now: '2026-10-05T18:00:00.000Z' });
    const added = await e.services.watchlist.add(e.ctx, { symbol: 'NVDA' });
    const saved = await e.services.watchlist.update(e.ctx, added.id, { study: { ...EMPTY_STUDY, country: 'EE. UU.', sector: 'Tecnología', capTier: 'LARGE', business: 'Chips para IA' } });
    expect(studyProgress(saved.study)).toEqual({ done: 4, total: 6 });
    expect(followedMix(await e.services.watchlist.list(e.ctx))).toEqual({ country: [['EE. UU.', 1]], sector: [['Tecnología', 1]], capTier: [['Gran capitalización', 1]] });
  });
});
