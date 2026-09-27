import { describe, expect, it } from 'vitest';
import { loanInterestMinor, previousScheduledDate, summarizeLoans } from '../src';
import { createTestEnv } from '../src/testing/env';

describe('créditos con tasa de interés', () => {
  it('interest over a 360-day year, with IVA on the interest', () => {
    const loan = { interestRateBps: 1549, interestVat: true };
    // 80,020.68 × 15.49% / 360 × 15 días × 1.16 = 599.10
    expect(loanInterestMinor(8_002_068n, loan, 15)).toBe(59_910n);
    expect(loanInterestMinor(8_002_068n, { ...loan, interestVat: false }, 15)).toBe(51_647n);
    expect(loanInterestMinor(8_002_068n, { interestRateBps: null, interestVat: false }, 15)).toBe(0n);
    // IVA on the real interest only: a bank breakdown «Interés 1,116 · IVA 116.47» is 10.44% of the interest.
    expect(loanInterestMinor(17_291_156n, { interestRateBps: 1549, interestVat: false }, 15)).toBe(111_600n);
    expect(loanInterestMinor(17_291_156n, { interestRateBps: 1549, interestVat: true, interestVatBps: 1044 }, 15)).toBe(123_251n);
    expect(previousScheduledDate({ frequency: 'SEMI_MONTHLY', interval: 1 }, '2026-05-15')).toBe('2026-04-30');
    expect(previousScheduledDate({ frequency: 'SEMI_MONTHLY', interval: 1 }, '2026-05-31')).toBe('2026-05-15');
    expect(previousScheduledDate({ frequency: 'SEMI_MONTHLY', interval: 1 }, '2026-03-15')).toBe('2026-02-28');
    expect(previousScheduledDate({ frequency: 'MONTHLY', interval: 1 }, '2026-03-31')).toBe('2026-02-28');
  });

  it('car loan by payroll: each quincena adds the interest, then the payment lowers the principal', async () => {
    // The bank's app on May 1st: owed 80,020.68 at 15.49% + IVA, 3,830.05 every quincena.
    const e = await createTestEnv({ now: '2026-05-01T18:00:00.000Z' });
    const bank = await e.services.accounts.createAccount(e.ctx, { name: 'Nómina', type: 'DEBIT', currency: 'MXN', openingBalance: '100000' });
    const car = await e.services.accounts.createAccount(e.ctx, {
      name: 'Crédito automotriz', type: 'OTHER', currency: 'MXN', purpose: 'LOAN', openingBalance: '80020.68',
      target: '199000', installment: '3830.05', interestRate: '15.49', interestVat: true,
    });
    expect(car.interestRateBps).toBe(1549);
    await e.services.recurring.createRule(e.ctx, {
      name: 'Crédito automotriz (nómina)', type: 'TRANSFER', amount: '3830.05', accountId: bank.id, destinationAccountId: car.id,
      frequency: 'SEMI_MONTHLY', startOn: '2026-05-15', autoPost: true,
    });
    const r = await e.services.recurring.postDue(e.ctx, '2026-09-27');
    expect(r.posted).toHaveLength(9); // May 15 … Sep 15
    const snap = await e.services.finance.snapshot(e.ctx);
    const loan = summarizeLoans(snap.accounts, snap.transactions, snap.fx, '2026-09-27')[0]!;
    // Same schedule computed independently: 50,157.45 (± a cent of rounding per period).
    expect(Number(loan.owedMinor - 5_015_745n)).toBeLessThanOrEqual(10);
    expect(Number(5_015_745n - loan.owedMinor)).toBeLessThanOrEqual(10);
    const interest = snap.transactions.filter((t) => t.type === 'ADJUSTMENT' && t.accountId === car.id);
    expect(interest).toHaveLength(9);
    expect(interest[0]!.note).toBe('Intereses 15.49% + IVA · 15 días');
    // Running again adds nothing.
    expect((await e.services.recurring.postDue(e.ctx, '2026-09-27')).posted).toHaveLength(0);
    expect((await e.services.finance.snapshot(e.ctx)).transactions.filter((t) => t.type === 'ADJUSTMENT')).toHaveLength(9);
  });
});
