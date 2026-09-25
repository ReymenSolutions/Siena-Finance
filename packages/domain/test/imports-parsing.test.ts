import { describe, expect, it } from 'vitest';
import { normalizeMerchantName, parseShortcutAmount, parseShortcutEvent } from '../src';

describe('merchant normalisation', () => {
  it.each([
    ['STARBUCKS STORE 12451', 'Starbucks'],
    ['HEB 123', 'H-E-B'],
    ['H-E-B GONZALITOS', 'H-E-B'],
    ['UBER *EATS', 'Uber Eats'],
    ['UBER *TRIP HELP.UBER.COM', 'Uber'],
    ['OXXO GAS 0042', 'Oxxo Gas'],
    ['WAL-MART SUPERCENTER 2331', 'Walmart'],
    ['SQ *TACOS EL GUERO', 'Tacos El Guero'],
    ['TACOS EL GUERO SA DE CV', 'Tacos El Guero'],
    ['MP *LA TIENDITA DE DOÑA ROSA MX', 'La Tiendita de Doña Rosa'],
    ['CAFE ANDATTI SUC 12', 'Cafe Andatti'],
  ])('%s → %s', (raw, name) => {
    expect(normalizeMerchantName(raw)?.name).toBe(name);
  });

  it('nothing meaningful → null', () => {
    expect(normalizeMerchantName('')).toBeNull();
    expect(normalizeMerchantName('12345 #99')).toBeNull();
    expect(normalizeMerchantName(null)).toBeNull();
  });
});

describe('Shortcut amounts', () => {
  it.each([
    [349.9, '349.9', null],
    ['$349.90', '349.90', null],
    ['MX$1,234.50', '1234.50', 'MXN'],
    ['1.234,50 €', '1234.50', 'EUR'],
    ['USD 12', '12', 'USD'],
    ['349,9', '349.9', null],
  ])('%s', (input, amount, currency) => {
    expect(parseShortcutAmount(input)).toEqual({ amount, currency });
  });

  it.each(['abc', '-5', '(12.00)', 0, '12.3456', 2_000_000])('rejects %s', (input) => {
    expect(() => parseShortcutAmount(input)).toThrow();
  });

  it('configurable maximum', () => {
    expect(() => parseShortcutAmount('600', 500)).toThrow(/máximo/);
  });
});

describe('Shortcut events', () => {
  const now = new Date('2026-09-15T18:00:00.000Z');
  it('sanitises text and drops unusable optional parts instead of failing', () => {
    const e = parseShortcutEvent(
      { eventId: 'evt-00000001', amount: '10', merchant: '  COSTCO\u0000‮  #45 ', transactionDate: '2030-01-01T00:00:00Z', location: { latitude: 99, longitude: 0 } },
      { now },
    );
    expect(e.merchant).toBe('COSTCO #45');
    expect(e.occurredAt).toBeNull();
    expect(e.location).toBeNull();
    expect(e.dropped).toEqual(['transactionDate', 'location']);
  });

  it('keeps a plausible transaction date', () => {
    expect(parseShortcutEvent({ eventId: 'evt-00000002', amount: 1, transactionDate: '2026-09-15T11:25:00-06:00' }, { now }).occurredAt).toBe('2026-09-15T17:25:00.000Z');
  });
});
