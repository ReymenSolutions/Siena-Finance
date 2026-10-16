import { describe, expect, it } from 'vitest';
import { creditCardStatement, installmentAmountMinor, installmentProgress, pendingOccurrences } from '../src';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-09-02T18:00:00.000Z' });
  const bank = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '30000' });
  const card = await e.services.accounts.createAccount(e.ctx, { name: 'Oro', type: 'CREDIT_CARD', currency: 'MXN', openingBalance: '0', creditLimit: '50000', statementDay: 5, paymentDueDay: 25 });
  const statement = async (today: string) => {
    const snap = await e.services.finance.snapshot(e.ctx);
    return creditCardStatement(snap.accounts.find((a) => a.id === card.id)!, snap.transactions, today, snap.rules)!;
  };
  return { ...e, bank, card, statement };
}

describe('tarjetas: compras a meses', () => {
  it('splits the total in equal parts rounded to the nearest cent', () => {
    expect(installmentAmountMinor(1_200_000n, 12)).toBe(100_000n);
    expect(installmentAmountMinor(100_000n, 3)).toBe(33_333n);
    expect(installmentAmountMinor(100_001n, 3)).toBe(33_334n);
  });

  it('schedules the payments from when the statement that bills the purchase is due', async () => {
    const e = await env();
    // Bought before the cut of 5 Sep: billed on that statement, due 25 Sep.
    const before = await e.services.recurring.createInstallmentPlan(e.ctx, { name: 'Laptop', cardAccountId: e.card.id, fromAccountId: e.bank.id, amount: '12000', months: 12, purchaseOn: '2026-09-02' });
    expect(before).toMatchObject({ type: 'TRANSFER', frequency: 'MONTHLY', startOn: '2026-09-25', endOn: '2027-08-25', installmentMonths: 12, destinationAccountId: e.card.id, amountMinor: 100_000n });
    // Bought after the cut: the next statement (5 Oct), due 25 Oct.
    const after = await e.services.recurring.createInstallmentPlan(e.ctx, { name: 'Tele', cardAccountId: e.card.id, fromAccountId: e.bank.id, amount: '6000', months: 6, purchaseOn: '2026-09-10' });
    expect(after.startOn).toBe('2026-10-25');
    // The card's own day: a purchase on the cut-off day is still in that statement.
    expect((await e.services.recurring.createInstallmentPlan(e.ctx, { name: 'X', cardAccountId: e.card.id, fromAccountId: e.bank.id, amount: '300', months: 3, purchaseOn: '2026-09-05' })).startOn).toBe('2026-09-25');
    // Exactly `months` payments, then it ends.
    const snap = await e.services.finance.snapshot(e.ctx);
    const all = pendingOccurrences(snap.rules, snap.transactions, '2026-09-02', '2028-01-01').filter((o) => o.rule.id === before.id);
    expect(all).toHaveLength(12);
    expect(installmentProgress(before, '2026-12-30')).toMatchObject({ total: 12, paid: 4, remaining: 8, nextOn: '2027-01-25' });
  });

  it('the pay-to-avoid-interest amount leaves out the payments that are not due yet', async () => {
    const e = await env();
    await e.services.transactions.recordExpense(e.ctx, { accountId: e.card.id, amount: '12000', occurredOn: '2026-09-02' });
    await e.services.transactions.recordExpense(e.ctx, { accountId: e.card.id, amount: '800', occurredOn: '2026-08-20' });
    await e.services.recurring.createInstallmentPlan(e.ctx, { name: 'Laptop', cardAccountId: e.card.id, fromAccountId: e.bank.id, amount: '12000', months: 12, purchaseOn: '2026-09-02' });
    const s = await e.statement('2026-09-12');
    expect(s.statementBalanceMinor).toBe(1_280_000n);
    // 12,000 / 12 = 1,000 this statement + the 800 of other purchases; 11 payments come later.
    expect(s.deferredMinor).toBe(1_100_000n);
    expect(s.payToAvoidInterestMinor).toBe(180_000n);
    expect(s.currentOwedMinor).toBe(1_280_000n);
    // A purchase a meses made after the cut is not in this statement: nothing to leave out.
    await e.services.transactions.recordExpense(e.ctx, { accountId: e.card.id, amount: '6000', occurredOn: '2026-09-10' });
    await e.services.recurring.createInstallmentPlan(e.ctx, { name: 'Tele', cardAccountId: e.card.id, fromAccountId: e.bank.id, amount: '6000', months: 6, purchaseOn: '2026-09-10' });
    expect((await e.statement('2026-09-12')).payToAvoidInterestMinor).toBe(180_000n);
  });

  it('rejects what is not a card purchase', async () => {
    const e = await env();
    await expect(e.services.recurring.createInstallmentPlan(e.ctx, { name: 'X', cardAccountId: e.bank.id, fromAccountId: e.bank.id, amount: '100', months: 3, purchaseOn: '2026-09-02' })).rejects.toThrow(/tarjetas de crédito/);
    await expect(e.services.recurring.createInstallmentPlan(e.ctx, { name: 'X', cardAccountId: e.card.id, fromAccountId: e.bank.id, amount: '100', months: 1, purchaseOn: '2026-09-02' })).rejects.toThrow(/meses/);
  });
});
