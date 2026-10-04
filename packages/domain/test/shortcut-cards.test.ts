import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing/env';

describe('Apple Pay: la tarjeta de Wallet elige la cuenta', () => {
  it('unassigned cards go to the default account; assigning one moves its purchases and routes the next ones', async () => {
    const e = await createTestEnv({ now: '2026-09-29T18:00:00.000Z' });
    const banorte = await e.services.accounts.createAccount(e.ctx, { name: 'Tarjeta de Crédito Banorte', type: 'CREDIT_CARD', currency: 'MXN' });
    const nu = await e.services.accounts.createAccount(e.ctx, { name: 'Nu', type: 'CREDIT_CARD', currency: 'MXN' });
    const integration = await e.services.shortcutIntegrations.connect(e.ctx, { name: 'Apple Pay', accountId: banorte.id });
    const buy = (eventId: string, card: string | undefined, amount = '100') => e.services.imports.import(e.ctx, integration.id, { eventId, amount, merchant: 'OXXO', paymentMethod: 'APPLE_PAY', ...(card ? { card } : {}) });

    const first = await buy('evt-mo-000001', 'Tarjeta Morada', '120');
    const plain = await buy('evt-plain-0001', undefined, '80');
    expect(first.status === 'CREATED' && first.transaction.accountId).toBe(banorte.id);
    expect(plain.status === 'CREATED' && plain.transaction.accountId).toBe(banorte.id);
    expect(first.status === 'CREATED' && first.record.cardName).toBe('Tarjeta Morada');

    expect(await e.services.shortcutIntegrations.detectedCards(e.ctx, integration.id)).toEqual([{ card: 'Tarjeta Morada', purchases: 1, accountId: banorte.id }]);

    const { moved, integration: updated } = await e.services.shortcutIntegrations.assignCard(e.ctx, integration.id, 'Tarjeta Morada', nu.id);
    expect(moved).toBe(1);
    expect(updated.cardAccounts).toEqual([{ card: 'Tarjeta Morada', accountId: nu.id }]);
    const txs = await e.services.transactions.listTransactions(e.ctx);
    expect(txs.find((t) => first.status === 'CREATED' && t.id === first.transaction.id)!.accountId).toBe(nu.id);
    expect(txs.find((t) => plain.status === 'CREATED' && t.id === plain.transaction.id)!.accountId).toBe(banorte.id);

    // Same card, other spelling (case, accents, spaces): still Nu.
    const next = await buy('evt-mo-000002', '  tarjeta  MORADA ', '45');
    expect(next.status === 'CREATED' && next.transaction.accountId).toBe(nu.id);
    expect((await e.services.shortcutIntegrations.detectedCards(e.ctx, integration.id))[0]).toEqual({ card: 'Tarjeta Morada', purchases: 2, accountId: nu.id });

    // Back to the default account: the assignment is removed.
    await e.services.shortcutIntegrations.assignCard(e.ctx, integration.id, 'Tarjeta Morada', banorte.id);
    expect((await e.services.shortcutIntegrations.list(e.ctx))[0]!.cardAccounts).toEqual([]);
  });

  it('a new card goes by itself to the one account its name or last four digits point to', async () => {
    const e = await createTestEnv({ now: '2026-09-29T18:00:00.000Z' });
    const cash = await e.services.accounts.createAccount(e.ctx, { name: 'Efectivo', type: 'CASH', currency: 'MXN' });
    const banorteCredit = await e.services.accounts.createAccount(e.ctx, { name: 'Tarjeta de Crédito Banorte', type: 'CREDIT_CARD', currency: 'MXN' });
    const banorteDebit = await e.services.accounts.createAccount(e.ctx, { name: 'Banorte nómina', type: 'DEBIT', currency: 'MXN' });
    const nu = await e.services.accounts.createAccount(e.ctx, { name: 'Nu', type: 'CREDIT_CARD', currency: 'MXN', last4: '1681' });
    const integration = await e.services.shortcutIntegrations.connect(e.ctx, { name: 'Apple Pay', accountId: cash.id });
    let n = 0;
    const buy = async (card: string) => {
      const r = await e.services.imports.import(e.ctx, integration.id, { eventId: `evt-auto-${String(++n).padStart(4, '0')}`, amount: '100', merchant: `Comercio ${n}`, paymentMethod: 'APPLE_PAY', card });
      return r.status === 'CREATED' ? r.transaction.accountId : null;
    };
    expect(await buy('Nu Mastercard Gold')).toBe(nu.id);
    expect(await buy('Banorte Crédito Oro')).toBe(banorteCredit.id);
    expect(await buy('Banorte Débito')).toBe(banorteDebit.id);
    // Two Banorte accounts and nothing to tell them apart: no guess, the default account.
    expect(await buy('Banorte')).toBe(cash.id);
    // Last four digits win.
    expect(await buy('Mastercard •••• 1681')).toBe(nu.id);
    // Remembered: shown under «Tarjetas de Wallet» and used next time.
    const cards = (await e.services.shortcutIntegrations.list(e.ctx))[0]!.cardAccounts;
    expect(cards.map((c) => c.card)).toEqual(['Nu Mastercard Gold', 'Banorte Crédito Oro', 'Banorte Débito', 'Mastercard •••• 1681']);
  });
});
