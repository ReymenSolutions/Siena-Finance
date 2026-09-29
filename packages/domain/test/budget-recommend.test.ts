import { describe, expect, it } from 'vitest';
import { recommendBudget } from '../src';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-09-29T18:00:00.000Z' });
  await e.services.categories.seedDefaults(e.ctx);
  const cats = await e.services.categories.listCategories(e.ctx);
  const cat = (name: string) => cats.find((c) => c.name === name)!;
  const nomina = await e.services.accounts.createAccount(e.ctx, { name: 'Nómina', type: 'DEBIT', currency: 'MXN', openingBalance: '10000' });
  // Payroll every quincena: $15,000 × 2 = $30,000 a month.
  await e.services.recurring.createRule(e.ctx, { name: 'Nómina', type: 'INCOME', amount: '15000', accountId: nomina.id, frequency: 'SEMI_MONTHLY', startOn: '2026-06-15' });
  // Car loan paid each quincena ($3,800 × 2) and a subscription ($399).
  const auto = await e.services.accounts.createAccount(e.ctx, { name: 'Crédito automotriz', type: 'OTHER', currency: 'MXN', purpose: 'LOAN', openingBalance: '150000', installment: '3800' });
  await e.services.recurring.createRule(e.ctx, { name: 'Pago auto', type: 'TRANSFER', amount: '3800', accountId: nomina.id, destinationAccountId: auto.id, frequency: 'SEMI_MONTHLY', startOn: '2026-06-15' });
  const claude = await e.services.recurring.createRule(e.ctx, { name: 'Claude Pro', type: 'EXPENSE', amount: '399', accountId: nomina.id, frequency: 'MONTHLY', startOn: '2026-06-20', isSubscription: true });
  // Three complete months of variable spending: food $6,000/month, transport $1,500/month.
  for (const m of ['06', '07', '08']) {
    await e.services.transactions.recordExpense(e.ctx, { accountId: nomina.id, amount: '6000', categoryId: cat('Comida').id, occurredOn: `2026-${m}-10` });
    await e.services.transactions.recordExpense(e.ctx, { accountId: nomina.id, amount: '1500', categoryId: cat('Transporte').id, occurredOn: `2026-${m}-12` });
  }
  const recommend = async (plan?: Parameters<typeof recommendBudget>[0]['plan']) => {
    const snap = await e.services.finance.snapshot(e.ctx);
    return recommendBudget({ accounts: snap.accounts, transactions: snap.transactions, rules: snap.rules, categories: snap.categories, fx: snap.fx, today: '2026-09-29', plan: plan ?? null });
  };
  return { ...e, cat, auto, claude, recommend };
}

describe('recomendar presupuesto', () => {
  it('income − commitments − 10% savings, split into day, week, quincena and month', async () => {
    const e = await env();
    const r = await e.recommend();
    expect(r.incomeSource).toBe('RECURRING');
    expect(r.incomeMinor).toBe(3_000_000n);
    expect(r.commitments.map((c) => [c.label, c.monthlyMinor, c.kind])).toEqual([
      ['Crédito automotriz', 760_000n, 'LOAN'],
      ['Claude Pro', 39_900n, 'SUBSCRIPTION'],
    ]);
    expect(r.savingsMinor).toBe(300_000n); // 10% by default
    expect(r.freeMinor).toBe(3_000_000n - 760_000n - 39_900n - 300_000n); // $19,001
    expect(r.periods.biweeklyMinor).toBe(r.freeMinor / 2n);
    expect(r.periods.weeklyMinor).toBe((r.freeMinor * 12n) / 52n);
    expect(r.periods.dailyMinor).toBe((r.freeMinor * 12n) / 365n);
    // Variable spending fits: each category keeps what it really spends.
    expect(r.monthsOfHistory).toBe(3);
    expect(r.categories.map((c) => [c.categoryId, c.averageMinor, c.suggestedMinor])).toEqual([
      [e.cat('Comida').id, 600_000n, 600_000n],
      [e.cat('Transporte').id, 150_000n, 150_000n],
    ]);
  });

  it('the car loan can be left out, or every commitment with «solo ingresos»; savings is editable', async () => {
    const e = await env();
    const noCar = await e.recommend({ excluded: [`loan:${e.auto.id}`] });
    expect(noCar.commitments.find((c) => c.kind === 'LOAN')!.included).toBe(false);
    expect(noCar.commitmentsMinor).toBe(39_900n);
    expect(noCar.freeMinor).toBe(3_000_000n - 39_900n - 300_000n);

    const onlyIncome = await e.recommend({ mode: 'INCOME_ONLY', savingsBps: 2000 });
    expect(onlyIncome.commitmentsMinor).toBe(0n);
    expect(onlyIncome.savingsMinor).toBe(600_000n);
    expect(onlyIncome.freeMinor).toBe(2_400_000n);
  });

  it('when spending does not fit, every category shrinks in proportion; a shortfall is reported', async () => {
    const e = await env();
    const tight = await e.recommend({ savingsBps: 7500 }); // saving 75%: $7,500 − $8,000 commitments < 0
    expect(tight.freeMinor).toBe(0n);
    expect(tight.shortfallMinor).toBeLessThan(0n);
    const some = await e.recommend({ savingsBps: 5000 }); // free = 30,000 − 7,999 − 15,000 = 7,001
    const [food, transport] = some.categories;
    expect(food!.suggestedMinor + transport!.suggestedMinor).toBeLessThanOrEqual(some.freeMinor);
    expect(food!.suggestedMinor).toBeLessThan(food!.averageMinor);
    expect(Number(food!.suggestedMinor) / Number(transport!.suggestedMinor)).toBeCloseTo(4, 0);
  });

  it('the plan is saved with the account settings and survives a backup', async () => {
    const e = await env();
    await e.services.settings.updateSettings(e.ctx, { budgetPlan: { mode: 'INCOME_ONLY', savingsBps: 1500, excluded: [`loan:${e.auto.id}`] } });
    expect((await e.services.settings.getSettings(e.ctx)).budgetPlan).toEqual({ mode: 'INCOME_ONLY', savingsBps: 1500, excluded: [`loan:${e.auto.id}`] });
    // A partial change keeps the rest.
    await e.services.settings.updateSettings(e.ctx, { budgetPlan: { savingsBps: 1000 } });
    expect((await e.services.settings.getSettings(e.ctx)).budgetPlan.mode).toBe('INCOME_ONLY');
    const b = await createTestEnv({ now: '2026-09-29T18:00:00.000Z' });
    await b.services.backup.restoreBackup(b.ctx, await e.services.backup.createBackup(e.ctx));
    expect((await b.services.settings.getSettings(b.ctx)).budgetPlan).toMatchObject({ mode: 'INCOME_ONLY', savingsBps: 1000 });
  });

  it('without recurring income it uses the average of recent months; with no history it says so', async () => {
    const e = await createTestEnv({ now: '2026-09-29T18:00:00.000Z' });
    const acct = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '0' });
    const empty = await (async () => {
      const s = await e.services.finance.snapshot(e.ctx);
      return recommendBudget({ accounts: s.accounts, transactions: s.transactions, rules: s.rules, categories: s.categories, fx: s.fx, today: '2026-09-29' });
    })();
    expect(empty.incomeSource).toBe('NONE');
    expect(empty.monthsOfHistory).toBe(0);
    for (const m of ['07', '08']) await e.services.transactions.recordIncome(e.ctx, { accountId: acct.id, amount: '20000', occurredOn: `2026-${m}-01` });
    const s = await e.services.finance.snapshot(e.ctx);
    const r = recommendBudget({ accounts: s.accounts, transactions: s.transactions, rules: s.rules, categories: s.categories, fx: s.fx, today: '2026-09-29' });
    expect(r.incomeSource).toBe('HISTORY');
    expect(r.monthsOfHistory).toBe(2);
    expect(r.incomeMinor).toBe(2_000_000n);
  });
});
