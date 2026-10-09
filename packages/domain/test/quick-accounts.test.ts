import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-10-05T18:00:00.000Z' });
  const cash = await e.services.accounts.createAccount(e.ctx, { name: 'Efectivo', type: 'CASH', currency: 'MXN', openingBalance: '500' });
  const card = await e.services.accounts.createAccount(e.ctx, { name: 'Crédito BBVA', type: 'CREDIT_CARD', currency: 'MXN', openingBalance: '0' });
  const payroll = await e.services.accounts.createAccount(e.ctx, { name: 'Nómina', type: 'DEBIT', currency: 'MXN', openingBalance: '1000' });
  await e.services.settings.updateSettings(e.ctx, { defaultAccountId: cash.id });
  return { ...e, cash, card, payroll };
}

describe('cuentas de gasto e ingreso rápido', () => {
  it('quick expense goes to the account chosen for it, else the default one', async () => {
    const e = await env();
    expect((await e.services.quickExpense.defaultAccount(e.ctx))?.name).toBe('Efectivo');
    await e.services.settings.updateSettings(e.ctx, { quickAccounts: { expenseAccountId: e.card.id } });
    expect((await e.services.quickExpense.defaultAccount(e.ctx))?.name).toBe('Crédito BBVA');
    const r = await e.services.quickExpense.record(e.ctx, { amount: '85', concept: 'Café' });
    expect(r.account.name).toBe('Crédito BBVA');
    // Changing only the income side keeps the expense choice; clearing goes back to the default.
    await e.services.settings.updateSettings(e.ctx, { quickAccounts: { incomeAccountId: e.payroll.id } });
    expect((await e.services.settings.getSettings(e.ctx)).quickAccounts).toEqual({ expenseAccountId: e.card.id, incomeAccountId: e.payroll.id });
    await e.services.settings.updateSettings(e.ctx, { quickAccounts: { expenseAccountId: null } });
    expect((await e.services.quickExpense.defaultAccount(e.ctx))?.name).toBe('Efectivo');
  });

  it('quick income lands in the chosen account, never a credit card, and moves the balance', async () => {
    const e = await env();
    await e.services.settings.updateSettings(e.ctx, { quickAccounts: { incomeAccountId: e.payroll.id } });
    expect((await e.services.quickIncome.defaultAccount(e.ctx))?.name).toBe('Nómina');
    const r = await e.services.quickIncome.record(e.ctx, { amount: '2500', concept: 'Pago de cliente' });
    expect(r).toMatchObject({ message: 'Ingreso registrado correctamente', account: { name: 'Nómina' } });
    expect(r.transaction).toMatchObject({ type: 'INCOME', amountMinor: 250_000n });
    const toCash = await e.services.quickIncome.record(e.ctx, { amount: '100', concept: 'Venta', account: 'efectivo' });
    expect(toCash.account.name).toBe('Efectivo');
    // A card can be chosen in settings but is never the default landing place when it is picked by mistake.
    await e.services.settings.updateSettings(e.ctx, { quickAccounts: { incomeAccountId: e.card.id } });
    expect((await e.services.quickIncome.defaultAccount(e.ctx))?.name).toBe('Efectivo');
    await expect(e.services.quickIncome.record(e.ctx, { amount: '0', concept: 'x' })).rejects.toThrow();
  });
});
