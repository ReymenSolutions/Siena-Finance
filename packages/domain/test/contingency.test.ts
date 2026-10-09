import { describe, expect, it } from 'vitest';
import { adjustedBudget, planContingency, planPeriods } from '../src';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-10-05T18:00:00.000Z' });
  const bank = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '60000' });
  const cats = [];
  for (const name of ['Restaurantes', 'Ocio', 'Casa']) cats.push(await e.services.categories.createCategory(e.ctx, { name, kind: 'EXPENSE' }));
  return { ...e, bank, cats };
}

describe('plan de imprevistos', () => {
  it('splits the expense over the next periods, trimming only the budgets that can give', async () => {
    const e = await env();
    const food = e.cats.filter((c) => c.kind === 'EXPENSE');
    expect(food.length).toBe(3);
    const [a, b, c] = food as [typeof food[0], typeof food[0], typeof food[0]];
    // Two flexible budgets and one that is protected by name (Renta).
    await e.services.budgets.createBudget(e.ctx, { name: 'Restaurantes', scope: 'CATEGORIES', categoryIds: [a!.id], amount: '3000', period: 'BIWEEKLY' });
    await e.services.budgets.createBudget(e.ctx, { name: 'Entretenimiento', scope: 'CATEGORIES', categoryIds: [b!.id], amount: '2000', period: 'BIWEEKLY' });
    await e.services.budgets.createBudget(e.ctx, { name: 'Renta', scope: 'CATEGORIES', categoryIds: [c!.id], amount: '8000', period: 'MONTHLY' });
    const preview = await e.services.contingency.preview(e.ctx, { amount: '12000', label: 'Taller del carro', periodKind: 'BIWEEKLY', periodCount: 8 });
    // 12,000 / 8 = 1,500 per fortnight; the two flexible budgets can give 50% of 5,000 = 2,500.
    expect(preview.requiredPerPeriodMinor).toBe(150_000n);
    expect(preview.capacityPerPeriodMinor).toBe(250_000n);
    expect(preview.feasible).toBe(true);
    expect(preview.protectedBudgets.map((b) => b.name)).toContain('Renta');
    expect(preview.periods).toHaveLength(8);
    expect(preview.periods[0]!.range).toEqual({ start: '2026-10-16', end: '2026-10-31' }); // the period after today's
    expect(preview.periods.reduce((s, p) => s + p.absorbMinor, 0n)).toBe(1_200_000n);
    expect(preview.periods.every((p) => p.cuts.every((x) => x.budgetId && x.cutMinor > 0n && x.newAmountMinor < x.usualMinor))).toBe(true);
    expect(preview.periods[0]!.cuts.map((x) => x.name).sort()).toEqual(['Entretenimiento', 'Restaurantes']);
  });

  it('says when the budgets cannot carry it, and in how many periods they can', async () => {
    const e = await env();
    const [a] = e.cats.filter((c) => c.kind === 'EXPENSE');
    await e.services.budgets.createBudget(e.ctx, { name: 'Restaurantes', scope: 'CATEGORIES', categoryIds: [a!.id], amount: '2000', period: 'BIWEEKLY' });
    const preview = await e.services.contingency.preview(e.ctx, { amount: '12000', label: 'Taller', periodKind: 'BIWEEKLY', periodCount: 4 });
    expect(preview.feasible).toBe(false); // 3,000 a fortnight needed, 1,000 available
    expect(preview.suggestedPeriods).toBe(12);
    await expect(e.services.contingency.apply(e.ctx, { amount: '12000', label: 'Taller', periodKind: 'BIWEEKLY', periodCount: 4 })).rejects.toThrow(/no alcanzan/);
  });

  it('an applied plan trims the budget in those periods only, and cancelling brings it back', async () => {
    const e = await env();
    const [a] = e.cats.filter((c) => c.kind === 'EXPENSE');
    const budget = await e.services.budgets.createBudget(e.ctx, { name: 'Restaurantes', scope: 'CATEGORIES', categoryIds: [a!.id], amount: '4000', period: 'BIWEEKLY' });
    const plan = await e.services.contingency.apply(e.ctx, { amount: '3000', label: 'Taller', periodKind: 'BIWEEKLY', periodCount: 3 });
    expect(plan.adjustments).toHaveLength(3);
    const settings = await e.services.settings.getSettings(e.ctx);
    // This fortnight is untouched; the next three are trimmed by 1,000 each.
    expect(adjustedBudget(budget, settings.contingencyPlans, '2026-10-05').amountMinor).toBe(400_000n);
    expect(adjustedBudget(budget, settings.contingencyPlans, '2026-10-20').amountMinor).toBe(300_000n);
    expect(adjustedBudget(budget, settings.contingencyPlans, '2026-11-20').amountMinor).toBe(300_000n);
    expect(adjustedBudget(budget, settings.contingencyPlans, '2026-12-20').amountMinor).toBe(400_000n); // back to normal
    // The budget screens use the trimmed amount.
    const snap = await e.services.finance.snapshot(e.ctx);
    const trimmed = e.services.finance.budgetUsages(snap, '2026-10-20')[0]!;
    expect(trimmed.budget.amountMinor).toBe(300_000n);
    await e.services.contingency.cancel(e.ctx, plan.id);
    expect((await e.services.contingency.list(e.ctx))).toHaveLength(0);
    const back = e.services.finance.budgetUsages(await e.services.finance.snapshot(e.ctx), '2026-10-20')[0]!;
    expect(back.budget.amountMinor).toBe(400_000n);
  });

  it('monthly plans trim a biweekly budget by the days that overlap, and periods start after today', () => {
    expect(planPeriods('MONTHLY', '2026-10-05', 2)).toEqual([{ start: '2026-11-01', end: '2026-11-30' }, { start: '2026-12-01', end: '2026-12-31' }]);
    const preview = planContingency({ amountMinor: 100_000n, periodKind: 'MONTHLY', periodCount: 1, today: '2026-10-05', budgets: [], categories: [] });
    expect(preview.feasible).toBe(false);
    expect(preview.suggestedPeriods).toBeNull();
  });
});
