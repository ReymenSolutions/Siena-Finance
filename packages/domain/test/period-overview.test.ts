import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-09-15T18:00:00.000Z' });
  const s = e.services;
  const bank = await s.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '10000' });
  const card = await s.accounts.createAccount(e.ctx, { name: 'Amex', type: 'CREDIT_CARD', currency: 'MXN', creditLimit: '30000' });
  const savings = await s.accounts.createAccount(e.ctx, { name: 'Ahorro', type: 'SAVINGS', currency: 'MXN' });
  await s.transactions.recordIncome(e.ctx, { accountId: bank.id, amount: '20000', occurredOn: '2026-08-01' });
  await s.transactions.recordExpense(e.ctx, { accountId: bank.id, amount: '5000', occurredOn: '2026-08-10' });
  await s.transactions.recordIncome(e.ctx, { accountId: bank.id, amount: '15200', occurredOn: '2026-09-01' });
  await s.transactions.recordExpense(e.ctx, { accountId: bank.id, amount: '10449', occurredOn: '2026-09-05' });
  await s.transactions.recordExpense(e.ctx, { accountId: card.id, amount: '1000', occurredOn: '2026-09-06' });
  await s.transactions.recordTransfer(e.ctx, { fromAccountId: bank.id, toAccountId: savings.id, amount: '500', occurredOn: '2026-09-07' });
  await s.recurring.createRule(e.ctx, { name: 'Netflix', type: 'EXPENSE', amount: '299', accountId: bank.id, frequency: 'MONTHLY', startOn: '2026-09-20' });
  await s.recurring.createRule(e.ctx, { name: 'Nómina', type: 'INCOME', amount: '8000', accountId: bank.id, frequency: 'MONTHLY', startOn: '2026-09-30' });
  return e;
}

describe('period overview (home)', () => {
  it('a closed month: opening, flows and balance reconcile', async () => {
    const e = await env();
    const aug = await e.services.finance.periodOverview(e.ctx, '2026-08-20', '2026-09-15');
    expect(aug).toMatchObject({
      status: 'past',
      range: { start: '2026-08-01', end: '2026-08-31' },
      openingMinor: 1_000_000n,
      incomeMinor: 2_000_000n,
      expenseMinor: 500_000n,
      balanceMinor: 2_500_000n,
      otherMinor: 0n,
      changeMinor: 1_500_000n,
      safeToSpend: null,
      projection: null,
    });
    expect(aug.availableRatio).toBeCloseTo(25_000 / 30_000, 6);
  });

  it('by fortnight: each half of the month reconciles on its own, and the sum matches the month', async () => {
    const e = await env();
    const first = await e.services.finance.periodOverview(e.ctx, '2026-09-10', '2026-09-20', 'FORTNIGHT');
    expect(first).toMatchObject({
      granularity: 'FORTNIGHT',
      status: 'past',
      range: { start: '2026-09-01', end: '2026-09-15' },
      openingMinor: 2_500_000n,
      incomeMinor: 1_520_000n, // the 1st
      expenseMinor: 1_144_900n,
      safeToSpend: null,
      projection: null,
    });
    const second = await e.services.finance.periodOverview(e.ctx, '2026-09-20', '2026-09-20', 'FORTNIGHT');
    expect(second).toMatchObject({ status: 'current', range: { start: '2026-09-16', end: '2026-09-30' }, openingMinor: first.balanceMinor, incomeMinor: 0n, expenseMinor: 0n });
    // No month-end projection by fortnight.
    expect(second.projection).toBeNull();
    const month = await e.services.finance.periodOverview(e.ctx, '2026-09-20', '2026-09-20');
    expect(month.granularity).toBe('MONTH');
    expect(first.incomeMinor + second.incomeMinor).toBe(month.incomeMinor);
    expect(first.expenseMinor + second.expenseMinor).toBe(month.expenseMinor);
  });

  it('from a chosen day (payday) up to today: income and spending counted from there', async () => {
    const e = await env();
    // From the 6th: the 1 Sep payroll and the 5 Sep expense are before it.
    const custom = await e.services.finance.periodOverview(e.ctx, '2026-09-06', '2026-09-15', 'CUSTOM');
    expect(custom).toMatchObject({ granularity: 'CUSTOM', status: 'current', range: { start: '2026-09-06', end: '2026-09-15' }, incomeMinor: 0n, projection: null });
    expect(custom.openingMinor).toBe(2_500_000n + 1_520_000n - 1_044_900n); // liquid at the end of the 5th
    // From the 1st: the payroll and both expenses.
    const from1 = await e.services.finance.periodOverview(e.ctx, '2026-09-01', '2026-09-15', 'CUSTOM');
    expect(from1).toMatchObject({ incomeMinor: 1_520_000n, expenseMinor: 1_144_900n });
  });

  it('payments on a loan (car loan taken out of payroll) count as spending of the period', async () => {
    const e = await env();
    const bank = (await e.services.accounts.listAccounts(e.ctx)).find((a) => a.name === 'BBVA')!;
    const loan = await e.services.accounts.createAccount(e.ctx, { name: 'Crédito automotriz', type: 'OTHER', currency: 'MXN', purpose: 'LOAN', openingBalance: '60000' });
    await e.services.transactions.recordTransfer(e.ctx, { fromAccountId: bank.id, toAccountId: loan.id, amount: '3000', occurredOn: '2026-09-08' });
    const sep = await e.services.finance.periodOverview(e.ctx, '2026-09-15', '2026-09-15');
    expect(sep).toMatchObject({ debtPaymentsMinor: 300_000n, expenseMinor: 1_144_900n + 300_000n });
    // The reconciliation still adds up: nothing is counted twice.
    expect(sep.balanceMinor).toBe(sep.openingMinor + sep.incomeMinor - sep.expenseMinor + sep.otherMinor);
  });

  it('a custom period can end on a chosen day (default: today), and the breakdown lists what the figures add up', async () => {
    const e = await env();
    const upTo = await e.services.finance.periodOverview(e.ctx, '2026-09-01', '2026-09-15', 'CUSTOM', '2026-09-05');
    expect(upTo).toMatchObject({ range: { start: '2026-09-01', end: '2026-09-05' }, status: 'past', incomeMinor: 1_520_000n, expenseMinor: 1_044_900n });
    const snap = await e.services.finance.snapshot(e.ctx);
    const { periodMovements } = await import('../src');
    const incomes = periodMovements('income', snap.transactions, snap.accounts, upTo.range);
    expect(incomes.map((t) => t.type)).toEqual(['INCOME']);
    const expenses = periodMovements('expense', snap.transactions, snap.accounts, upTo.range);
    expect(expenses.reduce((s, t) => s + (t.baseAmountMinor ?? 0n), 0n)).toBe(upTo.expenseMinor);
  });

  it('the current month: card spending and transfers show as other movements, never hidden', async () => {
    const e = await env();
    const sep = await e.services.finance.periodOverview(e.ctx, '2026-09-15', '2026-09-15');
    expect(sep).toMatchObject({
      status: 'current',
      openingMinor: 2_500_000n,
      incomeMinor: 1_520_000n,
      expenseMinor: 1_144_900n, // debit + card
      balanceMinor: 2_925_100n, // liquid only: 25,000 + 15,200 − 10,449 − 500
      otherMinor: 50_000n, // +1,000 card not paid yet − 500 moved to savings
    });
    expect(sep.openingMinor + sep.incomeMinor - sep.expenseMinor + sep.otherMinor).toBe(sep.balanceMinor);
    // Seguro para gastar is the same engine as everywhere else, with its daily figure.
    const overview = await e.services.finance.overview(e.ctx, '2026-09-15');
    expect(sep.safeToSpend).toEqual(overview.safeToSpend);
    expect(sep.safeToSpend!.daysLeftInMonth).toBe(16);
    expect(sep.safeToSpend!.todayMinor).toBe(sep.safeToSpend!.monthMinor / 16n);
  });

  it('projects the end of the current month from known flows and the spending pace', async () => {
    const e = await env();
    const { projection } = await e.services.finance.periodOverview(e.ctx, '2026-09-15', '2026-09-15');
    expect(projection).toMatchObject({
      registeredBalanceMinor: 2_925_100n,
      pendingIncomeMinor: 800_000n, // Nómina on the 30th
      pendingPaymentsMinor: 29_900n, // Netflix on the 20th
      scheduledSavingsMinor: 0n,
      dailyVariableMinor: 76_326n, // 11,449 over 15 days
      remainingDays: 15,
      variableSpendMinor: 1_144_890n,
      projectedEndMinor: 2_925_100n + 800_000n - 29_900n - 1_144_890n,
      lowConfidence: false,
    });
  });

  it('the balance trajectory: registered up to today, projected to the month end', async () => {
    const e = await env();
    const sep = await e.services.finance.periodOverview(e.ctx, '2026-09-15', '2026-09-15');
    const t = sep.trajectory;
    expect(t).toHaveLength(30);
    expect(t[0]).toEqual({ date: '2026-09-01', actualMinor: 4_020_000n, projectedMinor: null });
    const today = t.find((p) => p.date === '2026-09-15')!;
    expect(today).toEqual({ date: '2026-09-15', actualMinor: 2_925_100n, projectedMinor: 2_925_100n });
    expect(t.filter((p) => p.actualMinor !== null)).toHaveLength(15);
    const daily = sep.projection!.dailyVariableMinor;
    // Netflix leaves on the 20th, Nómina arrives on the 30th.
    const at = (d: string) => t.find((p) => p.date === d)!.projectedMinor!;
    expect(at('2026-09-20') - at('2026-09-19')).toBe(-29_900n - daily);
    expect(at('2026-09-30') - at('2026-09-29')).toBe(800_000n - daily);
    expect(t[t.length - 1]!.projectedMinor).toBe(sep.projection!.projectedEndMinor);

    const aug = await e.services.finance.periodOverview(e.ctx, '2026-08-20', '2026-09-15');
    expect(aug.trajectory).toHaveLength(31);
    expect(aug.trajectory.every((p) => p.projectedMinor === null)).toBe(true);
    expect(aug.trajectory[30]!.actualMinor).toBe(aug.balanceMinor);
    expect((await e.services.finance.periodOverview(e.ctx, '2026-10-01', '2026-09-15')).trajectory).toEqual([]);
  });

  it('the spending trend runs day by day against the previous month', async () => {
    const e = await env();
    const { trend } = await e.services.finance.statistics(e.ctx, { start: '2026-09-01', end: '2026-09-30' }, '2026-09-15');
    expect(trend.current).toHaveLength(15);
    expect(trend.current[3]).toBe(0n);
    expect(trend.current[4]).toBe(1_044_900n);
    expect(trend.current[14]).toBe(1_144_900n);
    expect(trend.previous).toHaveLength(31);
    expect(trend.previous[9]).toBe(500_000n);
    expect(trend.previousRange).toEqual({ start: '2026-08-01', end: '2026-08-31' });
  });

  it('registering a recurring payment moves it from pending to spent, never twice', async () => {
    const e = await env();
    const rule = (await e.services.recurring.listRules(e.ctx)).find((r) => r.name === 'Netflix')!;
    const before = await e.services.finance.periodOverview(e.ctx, '2026-09-15', '2026-09-15');
    await e.services.transactions.recordOccurrence(e.ctx, rule, '2026-09-20');
    const after = await e.services.finance.periodOverview(e.ctx, '2026-09-15', '2026-09-15');
    expect(after.safeToSpend!.upcomingPaymentsMinor).toBe(before.safeToSpend!.upcomingPaymentsMinor - 29_900n);
    expect(after.expenseMinor).toBe(before.expenseMinor + 29_900n);
    // Recurring payments are not "variable pace".
    expect(after.projection!.dailyVariableMinor).toBe(before.projection!.dailyVariableMinor);
    expect(after.projection!.projectedEndMinor).toBe(before.projection!.projectedEndMinor);
  });

  it('a future month has no safe-to-spend or projection, and bounds limit navigation', async () => {
    const e = await env();
    const oct = await e.services.finance.periodOverview(e.ctx, '2026-10-01', '2026-09-15');
    expect(oct).toMatchObject({ status: 'future', openingMinor: 2_925_100n, incomeMinor: 0n, expenseMinor: 0n, safeToSpend: null, projection: null });
    expect(oct.earliestMonth).toBe('2026-08-01');
    expect(oct.latestMonth).toBe('2026-10-01');
  });

  it('net worth stays a separate figure: assets − liabilities', async () => {
    const e = await env();
    const overview = await e.services.finance.overview(e.ctx, '2026-09-15');
    // 29,251 bank + 500 savings − 1,000 card
    expect(overview.netWorth.netWorthMinor).toBe(2_875_100n);
    expect(overview.netWorth.assetsMinor - overview.netWorth.liabilitiesMinor).toBe(overview.netWorth.netWorthMinor);
  });
});
