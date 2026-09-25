import { describe, expect, it } from 'vitest';
import type { ApiTokenId } from '../src';
import { authorize, isDomainError, principalFromApiToken, uuidv7Generator } from '../src';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-09-15T18:00:00.000Z' });
  await e.services.categories.seedDefaults(e.ctx);
  const bank = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA Débito', type: 'DEBIT', currency: 'MXN', openingBalance: '10000' });
  const usd = await e.services.accounts.createAccount(e.ctx, { name: 'Wise USD', type: 'DIGITAL_WALLET', currency: 'USD', openingBalance: '100' });
  await e.services.settings.updateSettings(e.ctx, { defaultAccountId: bank.id });
  const cat = async (id: string | null) => (await e.services.categories.listCategories(e.ctx)).find((c) => c.id === id)?.name ?? null;
  return { ...e, bank, usd, cat };
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (error) {
    if (isDomainError(error)) return error.code;
    throw error;
  }
  return 'OK';
}

describe('Gasto rápido', () => {
  it('amount + concept is enough: default account, its currency, now, suggested category', async () => {
    const e = await env();
    const r = await e.services.quickExpense.record(e.ctx, { amount: '250', concept: 'Gasolina' });
    expect(r.message).toBe('Gasto registrado correctamente');
    expect(r.detail).toBe('$250.00 MXN · Gasolina');
    expect(r.transaction).toMatchObject({ type: 'EXPENSE', amountMinor: 25000n, currency: 'MXN', accountId: e.bank.id, merchantName: 'Gasolina', occurredOn: '2026-09-15', source: 'QUICK_ENTRY' });
    expect(r.category?.name).toBe(await e.cat(r.transaction.categoryId));
    expect(r.category).not.toBeNull();
    // Same write path: balance and month summary reflect it.
    const overview = await e.services.finance.overview(e.ctx, '2026-09-15');
    expect(overview.month.expenseMinor).toBe(25000n);
  });

  it('suggests from memory first: the category used last time with that concept', async () => {
    const e = await env();
    const gifts = (await e.services.categories.listCategories(e.ctx)).find((c) => c.name === 'Regalos')!;
    await e.services.transactions.recordExpense(e.ctx, { accountId: e.bank.id, amount: '100', merchantName: 'Liverpool', categoryId: gifts.id });
    const r = await e.services.quickExpense.record(e.ctx, { amount: 90, concept: 'liverpool' });
    expect(r.category?.id).toBe(gifts.id);
  });

  it('with no suggestion the expense is saved without category (editable later)', async () => {
    const e = await env();
    const r = await e.services.quickExpense.record(e.ctx, { amount: '12.5', concept: 'Zxqv' });
    expect(r.category).toBeNull();
    expect(r.detail).toBe('$12.50 MXN · Zxqv');
  });

  it('accepts optional account, category, currency, date and note by name', async () => {
    const e = await env();
    const r = await e.services.quickExpense.record(e.ctx, {
      amount: '3.75', concept: 'Coffee', account: 'wise usd', category: 'educacion', currency: 'usd', date: '2026-09-10', note: 'Curso',
    });
    expect(r.transaction).toMatchObject({ accountId: e.usd.id, currency: 'USD', occurredOn: '2026-09-10', note: 'Curso' });
    expect(r.category?.name).toBe('Educación');
    expect(r.detail).toBe('$3.75 USD · Coffee');
  });

  it('validates input with clear errors and writes nothing', async () => {
    const e = await env();
    expect(await code(e.services.quickExpense.record(e.ctx, { amount: '250', concept: '  ' }))).toBe('VALIDATION_FAILED');
    expect(await code(e.services.quickExpense.record(e.ctx, { amount: 'abc', concept: 'Café' }))).toBe('VALIDATION_FAILED');
    expect(await code(e.services.quickExpense.record(e.ctx, { amount: '250', concept: 'Café', account: 'Nope' }))).toBe('NOT_FOUND');
    expect(await code(e.services.quickExpense.record(e.ctx, { amount: '250', concept: 'Café', category: 'Nope' }))).toBe('NOT_FOUND');
    expect(await code(e.services.quickExpense.record(e.ctx, { amount: '250', concept: 'Café', currency: 'USD' }))).toBe('VALIDATION_FAILED');
    expect(await e.services.transactions.listTransactions(e.ctx)).toHaveLength(0);
  });

  it('works for a Shortcut token limited to transactions:write, and budget alerts fire', async () => {
    const e = await env();
    await e.services.budgets.createBudget(e.ctx, { name: 'General', scope: 'GLOBAL', amount: '400', period: 'MONTHLY', alertThresholds: [50, 100] });
    const principal = principalFromApiToken(
      {
        id: uuidv7Generator.next() as ApiTokenId, userId: e.user.id, workspaceId: e.workspace.id, name: 'Atajo iPhone',
        scopes: ['transactions:write'], tokenHash: 'hash', createdAt: '2026-09-01T00:00:00.000Z', lastUsedAt: null, expiresAt: null, revokedAt: null,
      },
      new Date('2026-09-15T18:00:00.000Z'),
    );
    const shortcut = await authorize(e.identity, principal, e.workspace.id);
    const r = await e.services.quickExpense.record(shortcut, { amount: '250', concept: 'Gasolina', source: 'SHORTCUT' });
    expect(r.transaction.source).toBe('SHORTCUT');
    expect((await e.services.notifications.list(e.ctx)).map((n) => n.title)).toEqual(['Presupuesto de General al 50%']);
    // The token cannot read anything back.
    expect(await code(e.services.transactions.listTransactions(shortcut))).toBe('FORBIDDEN');
  });
});
