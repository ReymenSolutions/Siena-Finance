import { describe, expect, it } from 'vitest';
import { containsCardNumber, parseMoney } from '../src';
import { createTestEnv } from '../src/testing/env';

describe('amounts', () => {
  it('rejects NaN, Infinity, negatives, garbage and absurd sizes', () => {
    for (const bad of ['NaN', 'Infinity', '-5', '1e9', '12abc', '<script>', '', ' ', '1.2.3', '9'.repeat(16)]) {
      expect(() => parseMoney(bad, 'MXN'), bad).toThrow();
    }
    expect(() => parseMoney(Number.POSITIVE_INFINITY, 'MXN')).toThrow();
    expect(() => parseMoney(Number.NaN, 'MXN')).toThrow();
    expect(parseMoney('999999999999999.99', 'MXN').amountMinor).toBe(99_999_999_999_999_999n);
    expect(parseMoney('000120.50', 'MXN').amountMinor).toBe(12_050n);
  });
});

describe('card numbers (never stored)', () => {
  it('detects full card numbers but not ordinary numbers', () => {
    expect(containsCardNumber('Mi tarjeta 4111 1111 1111 1111')).toBe(true);
    expect(containsCardNumber('5555-5555-5555-4444')).toBe(true);
    expect(containsCardNumber('BBVA Débito')).toBe(false);
    expect(containsCardNumber('Folio 1234567890123')).toBe(false); // fails Luhn
    expect(containsCardNumber('Terminación 1234')).toBe(false);
  });

  it('refuses them in names and notes with a clear message', async () => {
    const e = await createTestEnv();
    const issue = async (p: Promise<unknown>) => {
      try {
        await p;
      } catch (err) {
        const issues = (err as { details?: { issues?: { message: string }[] } }).details?.issues ?? [];
        return issues.map((i) => i.message).join(' ');
      }
      return 'no falló';
    };
    expect(await issue(e.services.accounts.createAccount(e.ctx, { name: 'Tarjeta 4111111111111111', type: 'CREDIT_CARD', currency: 'MXN' }))).toMatch(/números de tarjeta/);
    await expect(e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', last4: '12345' })).rejects.toThrow();
    const acc = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA Débito', type: 'DEBIT', currency: 'MXN', openingBalance: '100' });
    expect(await issue(e.services.transactions.recordExpense(e.ctx, { accountId: acc.id, amount: '10', note: 'pagué con 4111-1111-1111-1111' }))).toMatch(/números de tarjeta/);
  });
});
