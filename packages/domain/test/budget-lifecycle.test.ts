import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-10-16T18:00:00.000Z' });
  const bank = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '60000' });
  return { ...e, bank };
}

async function spend(e: Awaited<ReturnType<typeof env>>, amount: string, occurredOn: string) {
  await e.services.transactions.recordExpense(e.ctx, { accountId: e.bank.id, amount, occurredOn, merchantName: 'Tienda' });
}

describe('presupuesto: inicio y finalizar', () => {
  it('a budget that starts today does not count what was spent earlier in the month', async () => {
    const e = await env();
    await spend(e, '17319', '2026-10-05');
    await e.services.budgets.createBudget(e.ctx, { name: 'Octubre', scope: 'GLOBAL', amount: '8000', period: 'MONTHLY', startsOn: '2026-10-16' });
    await e.services.budgets.createBudget(e.ctx, { name: 'Del mes', scope: 'GLOBAL', amount: '8000', period: 'MONTHLY' });
    const usages = e.services.finance.budgetUsages(await e.services.finance.snapshot(e.ctx), '2026-10-16');
    const fresh = usages.find((u) => u.budget.name === 'Octubre')!;
    expect(fresh.range).toEqual({ start: '2026-10-16', end: '2026-10-31' });
    expect(fresh.spentMinor).toBe(0n);
    expect(fresh.remainingMinor).toBe(800_000n);
    // Without a start day it still counts the whole month.
    expect(usages.find((u) => u.budget.name === 'Del mes')!.spentMinor).toBe(1_731_900n);
    // Spending after the start does count.
    await spend(e, '500', '2026-10-17');
    const after = e.services.finance.budgetUsages(await e.services.finance.snapshot(e.ctx), '2026-10-17').find((u) => u.budget.name === 'Octubre')!;
    expect(after.spentMinor).toBe(50_000n);
  });

  it('finishing keeps the budget as history with what was spent, and stops it from counting or alerting', async () => {
    const e = await env();
    const budget = await e.services.budgets.createBudget(e.ctx, { name: 'Quincena', scope: 'GLOBAL', amount: '3000', period: 'BIWEEKLY' });
    await spend(e, '1200', '2026-10-16');
    const closed = await e.services.budgets.finishBudget(e.ctx, budget.id);
    expect(closed.closedOn).toBe('2026-10-16');
    const snap = await e.services.finance.snapshot(e.ctx);
    expect(e.services.finance.budgetUsages(snap, '2026-10-16')).toHaveLength(0);
    const [history] = e.services.finance.closedBudgetUsages(snap, '2026-10-20');
    expect(history!.spentMinor).toBe(120_000n);
    expect(history!.range).toEqual({ start: '2026-10-16', end: '2026-10-16' });
    // Spending after it was finished is not part of it, and it raises no alert.
    await spend(e, '5000', '2026-10-18');
    const later = e.services.finance.closedBudgetUsages(await e.services.finance.snapshot(e.ctx), '2026-10-20')[0]!;
    expect(later.spentMinor).toBe(120_000n);
    const notes = await e.services.notifications.list(e.ctx, {});
    expect(JSON.stringify(notes)).not.toContain('Quincena excedido');
    // Finishing twice changes nothing; the budget is still listed (it was not deleted).
    expect((await e.services.budgets.finishBudget(e.ctx, budget.id)).closedOn).toBe('2026-10-16');
    expect(await e.services.budgets.listBudgets(e.ctx)).toHaveLength(1);
  });

  it('a custom range repeats with the same length when it is recurring; a non-recurring one ends and becomes history', async () => {
    const e = await env(); // today: 2026-10-16
    // Payday to payday: 14–28 Oct, 15 days. Recurring by default.
    const rec = await e.services.budgets.createBudget(e.ctx, { name: 'Quincena', scope: 'GLOBAL', amount: '4000', period: 'CUSTOM', customStart: '2026-09-14', customEnd: '2026-09-28' });
    expect(rec.recurring).toBe(true);
    const ranges = async (day: string) => e.services.finance.budgetUsages(await e.services.finance.snapshot(e.ctx), day as never)[0]!.range;
    expect(await ranges('2026-09-20')).toEqual({ start: '2026-09-14', end: '2026-09-28' });
    expect(await ranges('2026-10-01')).toEqual({ start: '2026-09-29', end: '2026-10-13' });
    expect(await ranges('2026-10-16')).toEqual({ start: '2026-10-14', end: '2026-10-28' });
    await e.services.budgets.updateBudget(e.ctx, rec.id, { name: 'Quincena', scope: 'GLOBAL', amount: '4000', period: 'CUSTOM', customStart: '2026-09-14', customEnd: '2026-09-28', recurring: false });
    let snap = await e.services.finance.snapshot(e.ctx);
    expect(e.services.finance.budgetUsages(snap, '2026-10-16')).toHaveLength(0); // its only period is over
    expect(e.services.finance.closedBudgetUsages(snap, '2026-10-16')[0]!.range).toEqual({ start: '2026-09-14', end: '2026-09-28' });
    // An edit that does not mention it keeps it.
    await e.services.budgets.updateBudget(e.ctx, rec.id, { name: 'Quincena', scope: 'GLOBAL', amount: '4500', period: 'CUSTOM', customStart: '2026-09-14', customEnd: '2026-09-28' });
    expect((await e.services.budgets.listBudgets(e.ctx))[0]!.recurring).toBe(false);
    // Calendar periods: monthly repeats; switched off it stays in its month.
    const month = await e.services.budgets.createBudget(e.ctx, { name: 'Mes', scope: 'GLOBAL', amount: '8000', period: 'MONTHLY' });
    snap = await e.services.finance.snapshot(e.ctx);
    expect(e.services.finance.budgetUsages(snap, '2026-11-10').some((u) => u.budget.id === month.id)).toBe(true);
    await e.services.budgets.updateBudget(e.ctx, month.id, { name: 'Mes', scope: 'GLOBAL', amount: '8000', period: 'MONTHLY', recurring: false });
    snap = await e.services.finance.snapshot(e.ctx);
    expect(e.services.finance.budgetUsages(snap, '2026-10-20').some((u) => u.budget.id === month.id)).toBe(true);
    expect(e.services.finance.budgetUsages(snap, '2026-11-10').some((u) => u.budget.id === month.id)).toBe(false);
    expect(e.services.finance.closedBudgetUsages(snap, '2026-11-10').find((u) => u.budget.id === month.id)!.range).toEqual({ start: '2026-10-01', end: '2026-10-31' });
  });
});
