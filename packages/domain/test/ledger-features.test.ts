import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing';
import type { RecurringRule } from '../src';
import {
  budgetSpendingByCategory, calculateSafeToSpend, filterTransactions, findPossibleDuplicates, frequentTemplates, fuelCategoryIds, isDomainError, occurrencesBetween,
  pendingOccurrences, transactionsToCsv,
} from '../src';

async function setup() {
  const env = await createTestEnv({ now: '2026-09-15T18:00:00.000Z' });
  const s = env.services;
  await s.categories.seedDefaults(env.ctx);
  const cats = await s.categories.listCategories(env.ctx);
  const cat = (name: string) => cats.find((c) => c.name === name)!;
  const bbva = await s.accounts.createAccount(env.ctx, { name: 'BBVA Débito', type: 'DEBIT', currency: 'MXN', openingBalance: '30500' });
  const cash = await s.accounts.createAccount(env.ctx, { name: 'Efectivo', type: 'CASH', currency: 'MXN', openingBalance: '0' });
  const savings = await s.accounts.createAccount(env.ctx, { name: 'Ahorro', type: 'SAVINGS', currency: 'MXN', openingBalance: '40000' });
  const amex = await s.accounts.createAccount(env.ctx, {
    name: 'Amex', type: 'CREDIT_CARD', currency: 'MXN', openingBalance: '0', creditLimit: '30000', statementDay: 18, paymentDueDay: 5,
  });
  return { env, s, cat, bbva, cash, savings, amex };
}

async function expectCode(p: Promise<unknown>, code: string) {
  await p.then(
    () => {
      throw new Error(`expected ${code}`);
    },
    (e) => expect(isDomainError(e) ? e.code : e).toBe(code),
  );
}

describe('categories', () => {
  it('seeds the spec §30 tree once, with subcategories', async () => {
    const { s, env, cat } = await setup();
    expect(await s.categories.seedDefaults(env.ctx)).toBe(0);
    expect(cat('Gasolina').parentId).toBe(cat('Transporte').id);
    expect(cat('Restaurantes').parentId).toBe(cat('Comida').id);
    await expectCode(s.categories.createCategory(env.ctx, { name: 'X', kind: 'EXPENSE', parentId: cat('Gasolina').id }), 'VALIDATION_FAILED');
    await s.categories.deleteCategory(env.ctx, cat('Transporte').id);
    const after = await s.categories.listCategories(env.ctx);
    expect(after.find((c) => c.name === 'Gasolina')!.parentId).toBeNull();
  });
});

describe('movements', () => {
  it('handles transfers, cards, refunds and adjustments without double counting', async () => {
    const { s, env, cat, bbva, cash, amex } = await setup();
    await s.transactions.recordExpense(env.ctx, { accountId: amex.id, amount: '7850', categoryId: cat('Supermercado').id, merchantName: 'Costco' });
    await s.transactions.recordTransfer(env.ctx, { fromAccountId: bbva.id, toAccountId: cash.id, amount: '1000' });
    await s.transactions.recordTransfer(env.ctx, { fromAccountId: bbva.id, toAccountId: amex.id, amount: '7850' });
    await s.transactions.recordRefund(env.ctx, { accountId: amex.id, amount: '850', categoryId: cat('Supermercado').id, merchantName: 'Costco' });
    const o = await s.finance.overview(env.ctx, '2026-09-15');
    expect(o.month.expenseMinor).toBe(700000n); // 7850 − 850 refund; transfers & card payment excluded
    expect(o.month.incomeMinor).toBe(0n);
    expect((await s.accounts.getBalance(env.ctx, amex.id)).amountMinor).toBe(85000n);
    expect((await s.accounts.getBalance(env.ctx, bbva.id)).amountMinor).toBe(3050000n - 100000n - 785000n);

    const adj = await s.transactions.recordAdjustment(env.ctx, { accountId: cash.id, newBalance: '950' });
    expect(adj?.adjustmentDirection).toBe('DECREASE');
    expect(adj?.amountMinor).toBe(5000n);
    expect((await s.accounts.getBalance(env.ctx, cash.id)).amountMinor).toBe(95000n);
    expect(await s.transactions.recordAdjustment(env.ctx, { accountId: cash.id, newBalance: '950' })).toBeNull();
  });

  it('edits, deletes with undo, tags and remembers local dates', async () => {
    const { s, env, cat, bbva } = await setup();
    const tx = await s.transactions.recordExpense(env.ctx, {
      accountId: bbva.id, amount: '245', categoryId: cat('Restaurantes').id, merchantName: "Carl's Jr", tags: ['#ViajeCancun', 'trabajo'],
      occurredOn: '2026-09-13',
    });
    expect(tx.occurredOn).toBe('2026-09-13');
    expect(tx.tagIds).toHaveLength(2);
    const edited = await s.transactions.updateTransaction(env.ctx, tx.id, { amount: '260', tags: ['ViajeCancun'] });
    expect(edited.amountMinor).toBe(26000n);
    expect(edited.tagIds).toHaveLength(1);
    expect(edited.version).toBe(2);
    expect(edited.occurredOn).toBe('2026-09-13');
    expect((await s.tags.listTags(env.ctx)).map((t) => t.name).sort()).toEqual(['ViajeCancun', 'trabajo']);

    await s.transactions.deleteTransaction(env.ctx, tx.id);
    expect((await s.accounts.getBalance(env.ctx, bbva.id)).amountMinor).toBe(3050000n);
    await s.transactions.restoreTransaction(env.ctx, tx.id);
    expect((await s.accounts.getBalance(env.ctx, bbva.id)).amountMinor).toBe(3050000n - 26000n);

    await expectCode(s.transactions.recordIncome(env.ctx, { accountId: bbva.id, amount: '1', categoryId: cat('Gasolina').id }), 'VALIDATION_FAILED');
    await expectCode(s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '0' }), 'VALIDATION_FAILED');
    await expectCode(s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '10', currency: 'USD' }), 'CURRENCY_MISMATCH');
  });

  it('handles multi-currency transfers and freezes the base amount (spec §58)', async () => {
    const { s, env, bbva } = await setup();
    const ib = await s.accounts.createAccount(env.ctx, { name: 'IBKR', type: 'BROKERAGE', currency: 'USD' });
    await expectCode(s.transactions.recordTransfer(env.ctx, { fromAccountId: bbva.id, toAccountId: ib.id, amount: '9100' }), 'CURRENCY_MISMATCH');
    await s.transactions.recordTransfer(env.ctx, { fromAccountId: bbva.id, toAccountId: ib.id, amount: '9100', destinationAmount: '500' });
    expect((await s.accounts.getBalance(env.ctx, ib.id)).amountMinor).toBe(50000n);

    const usdCard = await s.accounts.createAccount(env.ctx, { name: 'USD card', type: 'DEBIT', currency: 'USD', openingBalance: '100' });
    const before = await s.transactions.recordExpense(env.ctx, { accountId: usdCard.id, amount: '10' });
    expect(before.baseAmountMinor).toBeNull();
    await s.settings.addRate(env.ctx, { currency: 'USD', rate: '18.20', effectiveOn: '2026-09-01' });
    const after = await s.transactions.recordExpense(env.ctx, { accountId: usdCard.id, amount: '10' });
    expect(after.exchangeRate).toBe('18.2');
    expect(after.baseAmountMinor).toBe(18200n);
    await s.settings.addRate(env.ctx, { currency: 'USD', rate: '19', effectiveOn: '2026-09-10' });
    const stored = (await s.transactions.listTransactions(env.ctx)).find((t) => t.id === after.id)!;
    expect(stored.baseAmountMinor).toBe(18200n); // history never rewritten

    const o = await s.finance.overview(env.ctx, '2026-09-15');
    const usd = o.netWorth.accounts.find((a) => a.account.id === usdCard.id)!;
    expect(usd.baseTotalMinor).toBe(8000n * 19n);
  });
});

describe('recurring rules', () => {
  const rule = (over: Partial<RecurringRule>): RecurringRule =>
    ({
      id: 'r', workspaceId: 'w', createdBy: 'u', name: 'Netflix', type: 'EXPENSE', amountMinor: 29900n, currency: 'MXN', accountId: 'a',
      destinationAccountId: null, categoryId: null, merchantName: null, frequency: 'MONTHLY', interval: 1, startOn: '2026-01-31', endOn: null,
      dayOfMonth: null, isSubscription: true, isActive: true, createdAt: '', updatedAt: '', version: 1, deletedAt: null, originDeviceId: null,
      ...over,
    }) as RecurringRule;

  it('generates monthly dates clamped to month end, and the "last day" option', () => {
    expect(occurrencesBetween(rule({}), '2026-01-01', '2026-04-30')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    expect(occurrencesBetween(rule({ startOn: '2024-01-15', dayOfMonth: 'LAST' }), '2024-01-01', '2024-03-31')).toEqual(['2024-01-31', '2024-02-29', '2024-03-31']);
    expect(occurrencesBetween(rule({ startOn: '2026-01-10', interval: 3 }), '2026-01-01', '2026-12-31')).toEqual(['2026-01-10', '2026-04-10', '2026-07-10', '2026-10-10']);
  });

  it('supports quincenas (15th and last day), weekly, every-N-weeks and yearly', () => {
    expect(occurrencesBetween(rule({ frequency: 'SEMI_MONTHLY', startOn: '2026-02-01' }), '2026-02-01', '2026-03-31')).toEqual([
      '2026-02-15', '2026-02-28', '2026-03-15', '2026-03-31',
    ]);
    expect(occurrencesBetween(rule({ frequency: 'WEEKLY', interval: 2, startOn: '2026-09-01' }), '2026-09-01', '2026-09-30')).toEqual([
      '2026-09-01', '2026-09-15', '2026-09-29',
    ]);
    expect(occurrencesBetween(rule({ frequency: 'YEARLY', startOn: '2024-02-29' }), '2024-01-01', '2026-12-31')).toEqual([
      '2024-02-29', '2025-02-28', '2026-02-28',
    ]);
    expect(occurrencesBetween(rule({ frequency: 'DAILY', startOn: '2026-09-01', endOn: '2026-09-03' }), '2026-08-01', '2026-09-30')).toHaveLength(3);
  });

  it('tracks registered occurrences and subscription totals', async () => {
    const { s, env, bbva, cat } = await setup();
    const netflix = await s.recurring.createRule(env.ctx, {
      name: 'Netflix', type: 'EXPENSE', amount: '299', accountId: bbva.id, categoryId: cat('Suscripciones').id, frequency: 'MONTHLY',
      startOn: '2026-09-16', isSubscription: true,
    });
    await s.recurring.createRule(env.ctx, {
      name: 'Spotify', type: 'EXPENSE', amount: '129', accountId: bbva.id, frequency: 'MONTHLY', startOn: '2026-09-01', isSubscription: true,
    });
    let snapshot = await s.finance.snapshot(env.ctx);
    let pending = pendingOccurrences(snapshot.rules, snapshot.transactions, '2026-09-15', '2026-09-30');
    expect(pending.map((p) => `${p.rule.name}@${p.date}${p.overdue ? '!' : ''}`)).toEqual(['Spotify@2026-09-01!', 'Netflix@2026-09-16']);

    const tx = await s.transactions.recordOccurrence(env.ctx, netflix, '2026-09-16');
    expect(tx.source).toBe('RECURRING');
    expect(tx.amountMinor).toBe(29900n);
    await expectCode(s.transactions.recordOccurrence(env.ctx, netflix, '2026-09-16'), 'CONFLICT');
    snapshot = await s.finance.snapshot(env.ctx);
    pending = pendingOccurrences(snapshot.rules, snapshot.transactions, '2026-09-15', '2026-09-30');
    expect(pending.map((p) => p.rule.name)).toEqual(['Spotify']);

    const subs = s.finance.subscriptions(snapshot);
    expect(subs.monthlyTotalMinor).toBe(42800n);
    expect(subs.yearlyTotalMinor).toBe(513600n);
  });
});

describe('budgets and safe to spend', () => {
  it('shows what takes each budget: spending per category, subcategories in their parent, refunds subtracted', async () => {
    const { s, env, bbva, cat } = await setup();
    const global = await s.budgets.createBudget(env.ctx, { name: 'Quincena', scope: 'GLOBAL', amount: '8000', period: 'BIWEEKLY' });
    const food = await s.budgets.createBudget(env.ctx, { name: 'Comida', scope: 'CATEGORIES', categoryIds: [cat('Comida').id], amount: '3000', period: 'BIWEEKLY' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '1200', categoryId: cat('Restaurantes').id, occurredOn: '2026-09-17' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '300', categoryId: cat('Comida').id, occurredOn: '2026-09-18' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '2000', categoryId: cat('Gasolina').id, occurredOn: '2026-09-20' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '150', occurredOn: '2026-09-21' });
    // Outside the quincena (Sep 16–30): not counted.
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '999', categoryId: cat('Gasolina').id, occurredOn: '2026-09-10' });
    const snap = await s.finance.snapshot(env.ctx);
    const breakdown = (b: typeof global) => budgetSpendingByCategory(b, snap.transactions, snap.categories, '2026-09-25', snap.fx);

    const top = cat('Restaurantes').parentId ?? cat('Restaurantes').id;
    expect(breakdown(global).map((r) => [r.categoryId, r.spentMinor])).toEqual([
      [cat('Gasolina').parentId ?? cat('Gasolina').id, 200_000n],
      [top, 150_000n],
      [null, 15_000n],
    ]);
    // A category budget goes one level down (Restaurantes) and keeps what was recorded on Comida itself; the bars add up to what it spent.
    const onlyFood = breakdown(food);
    expect(onlyFood.map((r) => [r.categoryId, r.spentMinor])).toEqual([
      [cat('Restaurantes').id, 120_000n],
      [cat('Comida').id, 30_000n],
    ]);
    const usage = (await s.finance.overview(env.ctx, '2026-09-25')).budgets.find((u) => u.budget.id === food.id)!;
    expect(onlyFood.reduce((sum, r) => sum + r.spentMinor, 0n)).toBe(usage.spentMinor);
  });

  it('reports usage, thresholds and a neutral projected overrun date', async () => {
    const { s, env, bbva, cat } = await setup();
    const budget = await s.budgets.createBudget(env.ctx, { name: 'Restaurantes', scope: 'CATEGORIES', categoryIds: [cat('Comida').id], amount: '4000', period: 'MONTHLY' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '2860', categoryId: cat('Restaurantes').id, occurredOn: '2026-09-10' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '500', categoryId: cat('Gasolina').id, occurredOn: '2026-09-10' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '999', categoryId: cat('Restaurantes').id, occurredOn: '2026-08-31' });
    const usage = (await s.finance.overview(env.ctx, '2026-09-15')).budgets.find((b) => b.budget.id === budget.id)!;
    expect(usage.spentMinor).toBe(286000n);
    expect(usage.remainingMinor).toBe(114000n);
    expect(usage.usedRatio).toBeCloseTo(0.715, 6);
    expect(usage.reachedThreshold).toBe(50);
    // 2860 in 15 days → ~190.67/day → passes 4000 on day 21.
    expect(usage.projectedOverrunOn).toBe('2026-09-21');
  });

  it('explains Disponible para gastar (spec §11–§13)', async () => {
    const { s, env, bbva, savings, amex, cat } = await setup();
    await s.settings.updateSettings(env.ctx, { protectedReserve: '5000' });
    await s.recurring.createRule(env.ctx, { name: 'Renta', type: 'EXPENSE', amount: '9200', accountId: bbva.id, frequency: 'MONTHLY', startOn: '2026-09-25', categoryId: cat('Vivienda').id });
    await s.recurring.createRule(env.ctx, { name: 'Ahorro mensual', type: 'TRANSFER', amount: '4000', accountId: bbva.id, destinationAccountId: savings.id, frequency: 'MONTHLY', startOn: '2026-09-30' });
    await s.recurring.createRule(env.ctx, { name: 'Pago Amex', type: 'TRANSFER', amount: '1000', accountId: bbva.id, destinationAccountId: amex.id, frequency: 'MONTHLY', startOn: '2026-09-20' });
    await s.recurring.createRule(env.ctx, { name: 'Nómina', type: 'INCOME', amount: '18000', accountId: bbva.id, frequency: 'SEMI_MONTHLY', startOn: '2026-09-01' });
    await s.transactions.recordExpense(env.ctx, { accountId: amex.id, amount: '1300', categoryId: cat('Compras').id });
    const ib = await s.accounts.createAccount(env.ctx, { name: 'GBM', type: 'BROKERAGE', currency: 'MXN', openingBalance: '150000' });
    expect(ib.includeInLiquidity).toBe(false);

    const o = await s.finance.overview(env.ctx, '2026-09-15');
    const sts = o.safeToSpend;
    expect(sts.liquidCashMinor).toBe(3050000n);
    expect(sts.upcomingPaymentsMinor).toBe(920000n);
    expect(sts.scheduledSavingsMinor).toBe(400000n);
    expect(sts.creditCardDebtMinor).toBe(130000n);
    expect(sts.protectedReserveMinor).toBe(500000n);
    expect(sts.monthMinor).toBe(3050000n - 920000n - 400000n - 130000n - 500000n);
    expect(sts.daysLeftInMonth).toBe(16);
    expect(sts.todayMinor).toBe(sts.monthMinor / 16n);
    expect(sts.weekMinor).toBe((sts.monthMinor * 6n) / 16n); // Tue 15 → Sun 20
    expect(sts.fortnightMinor).toBe(sts.monthMinor / 16n); // quincena ends today
    // Investments are wealth, not spendable (spec §13).
    expect(o.netWorth.groups.INVESTMENTS).toBe(15000000n);
    expect(o.netWorth.netWorthMinor).toBe(3050000n + 4000000n + 15000000n - 130000n);

    await s.budgets.createBudget(env.ctx, { name: 'Global', scope: 'GLOBAL', amount: '6000', period: 'MONTHLY' });
    const withBudget = (await s.finance.overview(env.ctx, '2026-09-15')).safeToSpend;
    expect(withBudget.budgetCapacityMinor).toBe(600000n - 130000n);
    expect(withBudget.monthMinor).toBe(470000n);
  });

  it('never returns a negative amount', () => {
    const r = calculateSafeToSpend({
      today: '2026-09-30', valuations: [], pending: [], globalBudget: null, protectedReserveMinor: 100n, fx: { baseCurrency: 'MXN', rates: [] },
    });
    expect(r.monthMinor).toBe(0n);
    expect(r.cashCapacityMinor).toBe(-100n);
  });
});

describe('stats, search, duplicates, frequents and CSV', () => {
  it('summarises a month with categories, merchants and comparison', async () => {
    const { s, env, bbva, cat } = await setup();
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '850', categoryId: cat('Supermercado').id, merchantName: 'Costco', occurredOn: '2026-09-02' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '220', categoryId: cat('Uber / Taxi').id, merchantName: 'Uber', occurredOn: '2026-09-03' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '430', categoryId: cat('Restaurantes').id, occurredOn: '2026-09-03' });
    await s.transactions.recordIncome(env.ctx, { accountId: bbva.id, amount: '18000', categoryId: cat('Salario').id, occurredOn: '2026-09-15' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '3000', categoryId: cat('Compras').id, occurredOn: '2026-08-20' });
    const stats = await s.finance.statistics(env.ctx, { start: '2026-09-01', end: '2026-09-30' }, '2026-09-15');
    expect(stats.summary.expenseMinor).toBe(150000n);
    expect(stats.summary.incomeMinor).toBe(1800000n);
    expect(stats.summary.byCategory.map((c) => c.label)).toEqual(['Comida', 'Transporte']);
    expect(stats.summary.byMerchant[0]!.label).toBe('Costco');
    expect(stats.summary.dailyAverageMinor).toBe(10000n);
    expect(stats.summary.previous!.expenseMinor).toBe(300000n);
    expect(stats.summary.expenseChangeRatio).toBeCloseTo(-0.5, 6);
    expect(stats.series).toHaveLength(6);
  });

  it('searches by merchant, tag, amount and category tree', async () => {
    const { s, env, bbva, cat } = await setup();
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '500', categoryId: cat('Gasolina').id, merchantName: 'Pemex', tags: ['ViajeCancun'] });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '1250.50', categoryId: cat('Compras').id, merchantName: 'Amazon' });
    const snap = await s.finance.snapshot(env.ctx);
    const lookups = { accounts: snap.accounts, categories: snap.categories, tags: snap.tags };
    expect(filterTransactions(snap.transactions, { text: 'amazon' }, lookups)).toHaveLength(1);
    expect(filterTransactions(snap.transactions, { text: '#viajecancun' }, lookups)).toHaveLength(1);
    expect(filterTransactions(snap.transactions, { text: '500' }, lookups)).toHaveLength(1);
    expect(filterTransactions(snap.transactions, { text: 'gasolina' }, lookups)).toHaveLength(1);
    expect(filterTransactions(snap.transactions, { categoryIds: [cat('Transporte').id] }, lookups)).toHaveLength(1);
    expect(filterTransactions(snap.transactions, { minAmountMinor: 100000n }, lookups)).toHaveLength(1);

    expect(findPossibleDuplicates({ type: 'EXPENSE', amountMinor: 50000n, accountId: bbva.id, occurredOn: '2026-09-15', merchantName: 'PEMEX' }, snap.transactions)).toHaveLength(1);

    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '65', merchantName: 'Café', occurredOn: '2026-09-10' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '65', merchantName: 'café', occurredOn: '2026-09-12' });
    const frequent = frequentTemplates((await s.finance.snapshot(env.ctx)).transactions, '2026-09-15');
    expect(frequent[0]).toMatchObject({ amountMinor: 6500n, count: 2 });
    // Same place, different price: still frequent, suggesting the latest amount.
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '72', merchantName: 'CAFÉ', occurredOn: '2026-09-14' });
    const again = frequentTemplates((await s.finance.snapshot(env.ctx)).transactions, '2026-09-15');
    expect(again[0]).toMatchObject({ amountMinor: 7200n, count: 3, merchantName: 'CAFÉ' });
    // Two identical entries the same day count too (two coffees).
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '45', merchantName: 'Tacos', occurredOn: '2026-09-15' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '45', merchantName: 'Tacos', occurredOn: '2026-09-15' });
    expect(frequentTemplates((await s.finance.snapshot(env.ctx)).transactions, '2026-09-15').map((t) => [t.merchantName, t.count])).toContainEqual(['Tacos', 2]);
    // Fuel groups by category: tanks at Pemex (the $500 above, on the 15th), Shell and G500 are one frecuente, with the latest amount.
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '957.05', merchantName: 'Shell', categoryId: cat('Gasolina').id, occurredOn: '2026-09-13' });
    await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '961', merchantName: 'G500', categoryId: cat('Gasolina').id, occurredOn: '2026-09-14' });
    const fuelSnap = await s.finance.snapshot(env.ctx);
    const fuel = frequentTemplates(fuelSnap.transactions, '2026-09-15', { byCategory: fuelCategoryIds(fuelSnap.categories) }).filter((t) => t.categoryId === cat('Gasolina').id);
    expect(fuel).toHaveLength(1);
    expect(fuel[0]).toMatchObject({ amountMinor: 50000n, merchantName: null, count: 3 });
    // Across accounts too: the next tank with another card joins it, and the account follows the latest.
    const other = await s.accounts.createAccount(env.ctx, { name: 'Banorte', type: 'DEBIT', currency: 'MXN', openingBalance: '0' });
    await s.transactions.recordExpense(env.ctx, { accountId: other.id, amount: '958.40', merchantName: 'Pemex', categoryId: cat('Gasolina').id, occurredOn: '2026-09-16' });
    const both = await s.finance.snapshot(env.ctx);
    const one = frequentTemplates(both.transactions, '2026-09-16', { byCategory: fuelCategoryIds(both.categories) }).filter((t) => t.categoryId === cat('Gasolina').id);
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ amountMinor: 95840n, accountId: other.id, count: 4 });
    // By station, each was visited once: no frecuente at all.
    expect(frequentTemplates(fuelSnap.transactions, '2026-09-15').filter((t) => t.categoryId === cat('Gasolina').id)).toHaveLength(0);

    const csv = transactionsToCsv(snap.transactions, lookups, 'MXN');
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('fecha,hora_utc,tipo,monto');
    expect(csv).toContain('-1250.50');
    expect(csv).toContain('Transporte,Gasolina,Pemex,#ViajeCancun');
  });
});

describe('convert a movement into a recurring rule', () => {
  it('links the movement as the first occurrence so it is not pending nor double counted', async () => {
    const { s, env, bbva, cat } = await setup();
    const tx = await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '299', categoryId: cat('Suscripciones').id, merchantName: 'Netflix', occurredOn: '2026-09-10' });
    const before = (await s.finance.overview(env.ctx, '2026-09-15')).safeToSpend.monthMinor;
    const rule = await s.recurring.createRule(
      env.ctx,
      { name: 'Netflix', type: 'EXPENSE', amount: '299', accountId: bbva.id, categoryId: cat('Suscripciones').id, merchantName: 'Netflix', frequency: 'MONTHLY', startOn: '2026-09-10', isSubscription: true },
      { linkTransactionId: tx.id },
    );
    const linked = await s.transactions.getTransaction(env.ctx, tx.id);
    expect(linked).toMatchObject({ recurringRuleId: rule.id, recurrenceOn: '2026-09-10' });
    const snapshot = await s.finance.snapshot(env.ctx);
    const pending = pendingOccurrences(snapshot.rules, snapshot.transactions, '2026-09-15', '2026-10-31');
    expect(pending.map((p) => p.date)).toEqual(['2026-10-10']); // September already paid by this movement
    expect((await s.finance.overview(env.ctx, '2026-09-15')).safeToSpend.monthMinor).toBe(before);
    await expectCode(s.recurring.linkTransaction(env.ctx, rule, tx.id), 'CONFLICT');
  });

  it('does not link when the movement is not an occurrence of the rule', async () => {
    const { s, env, bbva } = await setup();
    const tx = await s.transactions.recordExpense(env.ctx, { accountId: bbva.id, amount: '500', occurredOn: '2026-09-12' });
    const rule = await s.recurring.createRule(env.ctx, { name: 'Quincena', type: 'EXPENSE', amount: '500', accountId: bbva.id, frequency: 'SEMI_MONTHLY', startOn: '2026-09-12' }, { linkTransactionId: tx.id });
    expect((await s.transactions.getTransaction(env.ctx, tx.id))!.recurringRuleId).toBeNull();
    expect(rule.frequency).toBe('SEMI_MONTHLY');
  });
});
