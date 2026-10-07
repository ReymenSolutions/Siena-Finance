import { expect, it } from 'vitest';
import { researchTechnicalSection, researchFundamentalSection } from '../src';
import type { HistoricalSeries, ResearchSectionMeta } from '../src';
import { fundamentals } from './fundamental-fixtures';
const meta: ResearchSectionMeta = { origin: 'MOCK_TEST_DATA', state: 'READY', source: 'adjusted-fixture', retrievedAt: '2026-10-07T12:00:00.000Z', effectiveAt: '2026-10-06', reasons: [] };
function history(): HistoricalSeries {
  const candles = Array.from({ length: 300 }, (_, i) => { const close = String(100 + i); return { date: new Date(Date.parse('2025-10-01') + i * 86400000).toISOString().slice(0, 10), open: close, high: String(101 + i), low: String(99 + i), close, volume: 1000 }; });
  return { symbol: 'A', currency: 'USD', source: 'fixture', adjustment: 'SPLIT_ADJUSTED', fullListingHistory: false, retrievedAt: meta.retrievedAt!, marketTimestamp: meta.retrievedAt!, candles };
}
it('integrates valid adjusted bars and keeps fixture provenance visible', () => {
  const result = researchTechnicalSection(history(), meta);
  expect(result.meta.origin).toBe('MOCK_TEST_DATA'); expect(result.data?.sma20).toBe(389.5); expect(result.data?.rsi14).toBe(100); expect(result.data?.observations).toBe(300);
});
it('rejects incompatible EOD data instead of synthesizing candles or relaxing technical contracts', () => {
  expect(() => researchTechnicalSection({ ...history(), candles: [{ date: '2026-10-06', price: '100' }] } as unknown as HistoricalSeries, meta)).toThrow();
  expect(researchTechnicalSection({ ...history(), adjustment: 'UNADJUSTED' }, meta).data).toBeNull();
});
it('preserves stale state and exposes insufficient windows as partial', () => {
  expect(researchTechnicalSection(history(), { ...meta, state: 'STALE' }).meta.state).toBe('STALE');
  const short = history(); short.candles = short.candles.slice(0, 25);
  expect(researchTechnicalSection(short, meta).meta.state).toBe('PARTIAL'); expect(researchTechnicalSection(short, meta).data?.sma200).toBeNull();
});
it('integrates normalized fundamentals without knowing any provider and preserves unavailable/stale states', () => {
  expect(researchFundamentalSection(fundamentals(), meta).data?.metrics.pe).toBe(20);
  expect(researchFundamentalSection(fundamentals(), { ...meta, state: 'STALE' }).meta.state).toBe('STALE');
  const empty = fundamentals(); empty.periods = [];
  expect(researchFundamentalSection(empty, meta).data).toBeNull();
});
