import { describe, expect, it } from 'vitest';
import type { ExchangeRate } from '../src/settings/model';
import { convertBetween } from '../src/engine/fx';

const rate = (currency: string, value: string) => ({ currency, rate: value, effectiveOn: '2026-09-01', deletedAt: null, updatedAt: '2026-09-01T00:00:00Z' }) as unknown as ExchangeRate;
const fx = { baseCurrency: 'MXN', rates: [rate('USD', '18.50'), rate('EUR', '20')] };

describe('convertBetween', () => {
  it('converts from base, to base and across currencies through the base', () => {
    expect(convertBetween(fx, 5_000_000n, 'MXN', 'USD')).toBe(270_270n); // $50,000 MXN → $2,702.70 USD
    expect(convertBetween(fx, 10_000n, 'USD', 'MXN')).toBe(185_000n);
    expect(convertBetween(fx, 10_000n, 'EUR', 'USD')).toBe(10_811n); // 100 EUR = 2,000 MXN = 108.11 USD
    expect(convertBetween(fx, 123n, 'USD', 'USD')).toBe(123n);
  });
  it('rounds once across currencies with different minor-unit exponents', () => {
    const cross = { baseCurrency: 'USD', rates: [rate('JPY', '0.003'), rate('MXN', '0.05')] };
    expect(convertBetween(cross, 1n, 'JPY', 'MXN')).toBe(6n);
    expect(convertBetween(cross, -1n, 'JPY', 'MXN')).toBe(-6n);
    expect(convertBetween({ ...cross, rates: [rate('JPY', '0'), rate('MXN', '0.05')] }, 1n, 'JPY', 'MXN')).toBeNull();
  });
  it('returns null when a rate is missing', () => {
    expect(convertBetween(fx, 100n, 'MXN', 'GBP')).toBeNull();
  });
});
