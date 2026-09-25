import { describe, expect, it } from 'vitest';
import type { AmountInputOptions } from '../src';
import { applyAmountEdit, formatAmountInput, missingAmountDecimals, parseMoney } from '../src';

const MXN = { decimals: 2 };

/** Types `keys` one by one at the end, like a person on the keypad. */
function type(keys: string, options: AmountInputOptions = MXN) {
  let shown = '';
  let raw = '';
  for (const key of keys) {
    const edit = applyAmountEdit(shown, shown + key, options);
    shown = edit.formatted;
    raw = edit.raw;
  }
  return { shown, raw };
}

describe('amount input formatting', () => {
  it('groups thousands while typing and keeps the raw value unformatted', () => {
    expect(type('5000')).toEqual({ shown: '5,000', raw: '5000' });
    expect(type('12500.5')).toEqual({ shown: '12,500.5', raw: '12500.5' });
    expect(type('1234567.89')).toEqual({ shown: '1,234,567.89', raw: '1234567.89' });
  });

  it('completes to two decimals for display', () => {
    expect(`$${formatAmountInput('5000')}${missingAmountDecimals('5000', 2)} MXN`).toBe('$5,000.00 MXN');
    expect(`$${formatAmountInput('12500.5')}${missingAmountDecimals('12500.5', 2)} MXN`).toBe('$12,500.50 MXN');
    expect(missingAmountDecimals('5000.', 2)).toBe('00');
    expect(missingAmountDecimals('', 2)).toBe('0.00');
    expect(missingAmountDecimals('7', 0)).toBe('');
  });

  it('rejects invalid characters, extra dots, extra decimals and leading zeros', () => {
    expect(type('5a0$0 ').raw).toBe('500');
    expect(type('1.2.3').raw).toBe('1.23');
    expect(type('9.999').raw).toBe('9.99');
    expect(type('007').raw).toBe('7');
    expect(type('0.5').raw).toBe('0.5');
    expect(type('.5').raw).toBe('0.5');
    expect(type('-5').raw).toBe('5');
    expect(type('-5', { decimals: 2, allowNegative: true }).raw).toBe('-5');
    expect(type('12345678901234567').raw).toBe('1234567890123');
    expect(type('3.5', { decimals: 0 }).raw).toBe('35');
  });

  it('accepts a comma key as the decimal point', () => {
    expect(type('12,5').raw).toBe('12.5');
  });

  it('parses pasted formatted amounts', () => {
    expect(applyAmountEdit('', '$5,000.00 MXN', MXN).raw).toBe('5000.00');
  });

  it('keeps the caret next to the same digit when separators move', () => {
    // "1,234|" → type 5 in the middle: "1,2|34" + "5" → "12,5|34"
    const edit = applyAmountEdit('1,234', '1,2534', MXN);
    expect(edit.formatted).toBe('12,534');
    expect(edit.formatted.slice(0, edit.caret)).toBe('12,5');
    // Deleting the first digit: "1|,234" → ",234" → "234" with the caret at the start.
    const del = applyAmountEdit('1,234', ',234', MXN);
    expect(del).toEqual({ raw: '234', formatted: '234', caret: 0 });
  });

  it('backspace over a separator deletes the digit before it', () => {
    // "12,|345" backspace → removes the comma → really removes the "2".
    const edit = applyAmountEdit('12,345', '12345', MXN);
    expect(edit.raw).toBe('1345');
    expect(edit.formatted).toBe('1,345');
    expect(edit.formatted.slice(0, edit.caret)).toBe('1');
  });

  it('the raw value parses exactly into minor units', () => {
    expect(parseMoney(type('12500.5').raw, 'MXN').amountMinor).toBe(1_250_050n);
    expect(parseMoney('5000.', 'MXN').amountMinor).toBe(500_000n);
  });
});
