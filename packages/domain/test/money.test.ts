import { describe, expect, it } from 'vitest';
import { formatMinor, isDomainError, parseMoney } from '../src';

describe('money', () => {
  it('parses decimals into minor units without floats', () => {
    expect(parseMoney('427.68', 'MXN').amountMinor).toBe(42768n);
    expect(parseMoney(0.1, 'USD').amountMinor).toBe(10n);
    expect(parseMoney('1,250', 'MXN').amountMinor).toBe(125000n);
    expect(parseMoney('18500.5', 'MXN').amountMinor).toBe(1850050n);
    expect(parseMoney('500', 'JPY').amountMinor).toBe(500n);
  });

  it('rejects too many decimals, garbage and unknown currencies', () => {
    for (const [input, currency] of [['1.234', 'MXN'], ['1.5', 'JPY'], ['abc', 'MXN'], ['-5', 'MXN'], ['10', 'XXX']] as const) {
      let error: unknown;
      try {
        parseMoney(input, currency);
      } catch (e) {
        error = e;
      }
      expect(isDomainError(error, 'VALIDATION_FAILED')).toBe(true);
    }
  });

  it('formats minor units', () => {
    expect(formatMinor(42768n, 'MXN')).toBe('427.68');
    expect(formatMinor(-5n, 'MXN')).toBe('-0.05');
    expect(formatMinor(500n, 'JPY')).toBe('500');
  });
});
