import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-09-15T18:00:00.000Z' });
  const mxn = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '50000' });
  const usd = await e.services.accounts.createAccount(e.ctx, { name: 'Wise USD', type: 'DEBIT', currency: 'USD', openingBalance: '100' });
  return { ...e, mxn, usd };
}

describe('Presupuestos entre monedas', () => {
  it('counts a USD expense recorded before its rate existed, with the rate added later', async () => {
    const e = await env();
    const s = e.services;
    await s.budgets.createBudget(e.ctx, { name: 'Mes', scope: 'GLOBAL', amount: '10000', period: 'MONTHLY', alertThresholds: [] });
    await s.transactions.recordExpense(e.ctx, { accountId: e.usd.id, amount: '20', occurredOn: '2026-09-10' });
    let [usage] = s.finance.budgetUsages(await s.finance.snapshot(e.ctx), '2026-09-15');
    expect(usage!.unconvertedCount).toBe(1);
    expect(usage!.spentMinor).toBe(0n);
    await s.settings.addRate(e.ctx, { currency: 'USD', rate: '18.50', effectiveOn: '2026-09-12' });
    [usage] = s.finance.budgetUsages(await s.finance.snapshot(e.ctx), '2026-09-15');
    expect(usage!.unconvertedCount).toBe(0);
    expect(usage!.spentMinor).toBe(37_000n); // 20 USD × 18.50
  });
});

describe('Recurrentes entre monedas', () => {
  it('a monthly MXN → USD transfer arrives converted with the rate of that day', async () => {
    const e = await env();
    const s = e.services;
    const rule = await s.recurring.createRule(e.ctx, {
      name: 'Ahorro en dólares', type: 'TRANSFER', amount: '1850', accountId: e.mxn.id, destinationAccountId: e.usd.id,
      categoryId: null, merchantName: null, frequency: 'MONTHLY', interval: 1, startOn: '2026-09-15', dayOfMonth: null, isSubscription: false, isActive: true,
    });
    await expect(s.transactions.recordOccurrence(e.ctx, rule, '2026-09-15')).rejects.toThrow(/tipo de cambio de USD/);
    await s.settings.addRate(e.ctx, { currency: 'USD', rate: '18.50', effectiveOn: '2026-09-01' });
    const tx = await s.transactions.recordOccurrence(e.ctx, rule, '2026-09-15');
    expect(tx.amountMinor).toBe(185_000n);
    expect(tx.destinationAmountMinor).toBe(10_000n); // 1,850 MXN → 100 USD
    // An explicit amount received wins over the rate.
    const next = await s.transactions.recordOccurrence(e.ctx, rule, '2026-10-15', { destinationAmount: '99.10' });
    expect(next.destinationAmountMinor).toBe(9_910n);
  });
});
