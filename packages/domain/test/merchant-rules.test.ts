import { describe, expect, it } from 'vitest';
import { classifyMerchant, normalizeMerchantName } from '../src';
import { createTestEnv } from '../src/testing/env';
import { authorize } from '../src';

async function env() {
  const e = await createTestEnv({ now: '2026-09-02T18:00:00.000Z' });
  await e.services.categories.seedDefaults(e.ctx);
  const cats = await e.services.categories.listCategories(e.ctx);
  const cat = (name: string) => cats.find((c) => c.name === name)!;
  const account = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '10000' });
  const classify = async (raw: string) => {
    const snap = await e.services.finance.snapshot(e.ctx);
    return classifyMerchant(normalizeMerchantName(raw), { merchantRules: await e.services.imports.merchantRules(e.ctx), transactions: [], categories: snap.categories }, { today: '2026-09-02', baseCurrency: 'MXN' });
  };
  return { ...e, cat, cats, account, classify };
}

describe('reglas de categorización editables', () => {
  it('a rule matches the whole name or whole words in it', async () => {
    const e = await env();
    const super_ = e.cat('Supermercado') ?? e.cats.find((c) => c.kind === 'EXPENSE')!;
    const { rule } = await e.services.imports.saveMerchantRule(e.ctx, { merchant: 'OXXO', categoryId: super_.id });
    expect(rule.pattern).toBe('oxxo');
    expect((await e.classify('OXXO INSURGENTES 1234')).categoryId).toBe(super_.id);
    expect((await e.classify('OXXO INSURGENTES 1234')).source).toBe('USER_RULE');
    expect((await e.classify('NOXXON')).source).not.toBe('USER_RULE');
  });

  it('the most specific rule wins; one rule per merchant', async () => {
    const e = await env();
    const [a, b] = e.cats.filter((c) => c.kind === 'EXPENSE');
    await e.services.imports.saveMerchantRule(e.ctx, { merchant: 'La Esquina', categoryId: a!.id });
    await e.services.imports.saveMerchantRule(e.ctx, { merchant: 'La Esquina Bar', categoryId: b!.id });
    expect((await e.classify('LA ESQUINA BAR CENTRO')).categoryId).toBe(b!.id);
    expect((await e.classify('LA ESQUINA CAFE')).categoryId).toBe(a!.id);
    // Same merchant again: updates the rule, no duplicate.
    await e.services.imports.saveMerchantRule(e.ctx, { merchant: 'la esquina', categoryId: b!.id });
    const rules = (await e.services.imports.merchantRules(e.ctx)).filter((r) => r.pattern === 'la esquina');
    expect(rules).toHaveLength(1);
    expect(rules[0]!.categoryId).toBe(b!.id);
  });

  it('edits, deletes and revives rules, and rejects bad input', async () => {
    const e = await env();
    const [a, b] = e.cats.filter((c) => c.kind === 'EXPENSE');
    const income = e.cats.find((c) => c.kind === 'INCOME')!;
    const { rule } = await e.services.imports.saveMerchantRule(e.ctx, { merchant: 'Walmart', categoryId: a!.id });
    await e.services.imports.saveMerchantRule(e.ctx, { merchant: 'Soriana', categoryId: a!.id });
    await expect(e.services.imports.saveMerchantRule(e.ctx, { merchant: 'Soriana', categoryId: a!.id }, rule.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(e.services.imports.saveMerchantRule(e.ctx, { merchant: 'Walmart', categoryId: income.id })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(e.services.imports.saveMerchantRule(e.ctx, { merchant: '!!', categoryId: a!.id })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const edited = await e.services.imports.saveMerchantRule(e.ctx, { merchant: 'Walmart Express', categoryId: b!.id }, rule.id);
    expect(edited.rule.id).toBe(rule.id);
    expect(edited.rule.pattern).toBe('walmart express');
    await e.services.imports.deleteMerchantRule(e.ctx, rule.id);
    expect((await e.services.imports.merchantRules(e.ctx)).map((r) => r.pattern)).toEqual(['soriana']);
    // Creating it again revives the same row (UNIQUE per space).
    const again = await e.services.imports.saveMerchantRule(e.ctx, { merchant: 'Walmart Express', categoryId: a!.id });
    expect(again.rule.id).toBe(rule.id);
  });

  it('can recategorize past expenses that match', async () => {
    const e = await env();
    const [a, b] = e.cats.filter((c) => c.kind === 'EXPENSE');
    const spend = (merchantName: string) => e.services.transactions.recordExpense(e.ctx, { accountId: e.account.id, amount: '100', categoryId: a!.id, merchantName });
    await spend('SPOTIFY P1234');
    await spend('Spotify');
    await spend('Netflix');
    const r = await e.services.imports.saveMerchantRule(e.ctx, { merchant: 'Spotify', categoryId: b!.id, applyToExisting: true });
    expect(r.recategorized).toBe(2);
    const txs = await e.services.transactions.listTransactions(e.ctx);
    expect(txs.filter((t) => t.categoryId === b!.id).map((t) => t.merchantName).sort()).toEqual(['SPOTIFY P1234', 'Spotify']);
  });

  it('viewers cannot edit rules', async () => {
    const e = await env();
    const viewer = await authorize(e.identity, { kind: 'local-device', userId: e.user.id }, e.workspace.id, { maxRole: 'VIEWER' });
    await expect(e.services.imports.saveMerchantRule(viewer, { merchant: 'Oxxo', categoryId: e.cats[0]!.id })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
