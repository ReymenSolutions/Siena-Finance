import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-10-05T18:00:00.000Z' });
  await e.services.categories.seedDefaults(e.ctx);
  return e;
}

/** What the iPad left: a second copy of a parent with its subcategories. */
async function secondCopy(e: Awaited<ReturnType<typeof env>>, parentName: string) {
  const cats = await e.services.categories.listCategories(e.ctx);
  const parent = cats.find((c) => c.name === parentName && c.parentId === null)!;
  const copy = await e.services.categories.createCategory(e.ctx, { name: parent.name, kind: parent.kind, icon: parent.icon, color: parent.color });
  const kids = [];
  for (const k of cats.filter((c) => c.parentId === parent.id)) kids.push(await e.services.categories.createCategory(e.ctx, { name: k.name, kind: k.kind, icon: k.icon, color: k.color, parentId: copy.id }));
  return { parent, copy, kids };
}

describe('categorías duplicadas', () => {
  it('finds an unused second copy (with its subcategories) and removes it, children first', async () => {
    const e = await env();
    const before = (await e.services.categories.listCategories(e.ctx)).length;
    const { copy, kids } = await secondCopy(e, 'Comida');
    const groups = await e.services.categories.duplicates(e.ctx);
    const ids = groups.flatMap((g) => g.removable.map((c) => c.id));
    expect(ids).toContain(copy.id);
    for (const k of kids) expect(ids).toContain(k.id);
    expect(await e.services.categories.removeDuplicates(e.ctx)).toBe(1 + kids.length);
    expect((await e.services.categories.listCategories(e.ctx)).length).toBe(before);
    expect(await e.services.categories.duplicates(e.ctx)).toEqual([]);
    expect(await e.services.categories.removeDuplicates(e.ctx)).toBe(0); // repeating is harmless
  });

  it('never removes a copy that a movement uses: the used one stays', async () => {
    const e = await env();
    const account = await e.services.accounts.createAccount(e.ctx, { name: 'Efectivo', type: 'CASH', currency: 'MXN', openingBalance: '500' });
    const { parent, copy, kids } = await secondCopy(e, 'Comida');
    await e.services.transactions.recordExpense(e.ctx, { accountId: account.id, amount: '50', categoryId: copy.id, occurredOn: '2026-10-05' });
    const groups = await e.services.categories.duplicates(e.ctx);
    const comida = groups.find((g) => g.name === 'Comida' && g.removable.some((c) => c.id === parent.id));
    expect(comida?.keep.id).toBe(copy.id); // the used copy is the one kept
    await e.services.categories.removeDuplicates(e.ctx);
    const live = await e.services.categories.listCategories(e.ctx);
    expect(live.some((c) => c.id === copy.id)).toBe(true);
    expect(live.some((c) => c.id === parent.id)).toBe(false);
    // The original subcategories (under the removed parent) go with it; the copy's stay under the parent that stays.
    const kidsNow = live.filter((c) => c.parentId === copy.id);
    expect(kidsNow.length).toBe(kids.length);
    expect(live.filter((c) => c.parentId === null && kids.some((k) => k.name === c.name))).toEqual([]);
    expect((await e.services.transactions.listTransactions(e.ctx)).find((t) => t.amountMinor === 5000n)?.categoryId).toBe(copy.id);
  });

  it('keeps a duplicate parent that has a subcategory of its own, so nothing is stranded or lost', async () => {
    const e = await env();
    const { copy } = await secondCopy(e, 'Comida');
    await e.services.categories.createCategory(e.ctx, { name: 'Mi subcategoría', kind: 'EXPENSE', parentId: copy.id });
    const removed = await e.services.categories.removeDuplicates(e.ctx);
    const live = await e.services.categories.listCategories(e.ctx);
    expect(live.some((c) => c.id === copy.id)).toBe(true); // parent stays: it still has its own subcategory
    expect(live.some((c) => c.name === 'Mi subcategoría')).toBe(true);
    expect(removed).toBeGreaterThan(0); // the copies of the standard subcategories still go
  });
});
