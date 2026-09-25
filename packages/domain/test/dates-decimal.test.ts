import { describe, expect, it } from 'vitest';
import {
  addDays, addMonths, daysInMonth, endOfMonth, endOfWeek, formatFixed8, fortnightRange, isLocalDate, multiplyToMinor,
  parseFixed8, previousRange, quantityForAmount, quarterRange, roundHalfEven, startOfWeek, unitPriceFromMinor,
} from '../src';

describe('local dates', () => {
  it('handles month lengths and leap years', () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(endOfMonth('2026-04-10')).toBe('2026-04-30');
    expect(isLocalDate('2026-02-29')).toBe(false);
    expect(isLocalDate('2024-02-29')).toBe(true);
  });

  it('clamps month arithmetic to the target month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
  });

  it('computes weeks (Monday start), quincenas and quarters', () => {
    expect(startOfWeek('2026-09-23')).toBe('2026-09-21'); // Wednesday → Monday
    expect(endOfWeek('2026-09-27')).toBe('2026-09-27'); // Sunday
    expect(fortnightRange('2026-09-15')).toEqual({ start: '2026-09-01', end: '2026-09-15' });
    expect(fortnightRange('2026-02-16')).toEqual({ start: '2026-02-16', end: '2026-02-28' });
    expect(quarterRange('2026-11-02')).toEqual({ start: '2026-10-01', end: '2026-12-31' });
    expect(previousRange({ start: '2026-03-01', end: '2026-03-31' })).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(previousRange({ start: '2026-09-21', end: '2026-09-27' })).toEqual({ start: '2026-09-14', end: '2026-09-20' });
  });
});

describe('fixed-point decimals', () => {
  it('parses and formats fractional quantities exactly', () => {
    expect(formatFixed8(parseFixed8('1.63519'))).toBe('1.63519');
    expect(formatFixed8(parseFixed8(0.25))).toBe('0.25');
    expect(formatFixed8(parseFixed8('3'))).toBe('3');
    expect(() => parseFixed8('0.123456789')).toThrow();
  });

  it('rounds half to even', () => {
    expect(roundHalfEven(5n, 2n)).toBe(2n);
    expect(roundHalfEven(7n, 2n)).toBe(4n);
    expect(roundHalfEven(-5n, 2n)).toBe(-2n);
    expect(roundHalfEven(10n, 3n)).toBe(3n);
  });

  it('converts between quantity, price and money', () => {
    expect(multiplyToMinor(parseFixed8('0.5'), parseFixed8('720'), 'USD')).toBe(36000n);
    expect(multiplyToMinor(parseFixed8('0.34'), parseFixed8('720'), 'USD')).toBe(24480n);
    // $200 of META at $700 → 0.28571429 shares (spec §68)
    expect(formatFixed8(quantityForAmount(20000n, parseFixed8('700'), 'USD'))).toBe('0.28571429');
    expect(formatFixed8(unitPriceFromMinor(40500n, parseFixed8('2'), 'USD'))).toBe('202.5');
  });
});
