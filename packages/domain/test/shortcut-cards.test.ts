import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing/env';

describe('Apple Pay: la tarjeta de Wallet elige la cuenta', () => {
  it('unassigned cards go to the default account; assigning one moves its purchases and routes the next ones', async () => {
    const e = await createTestEnv({ now: '2026-09-29T18:00:00.000Z' });
    const banorte = await e.services.accounts.createAccount(e.ctx, { name: 'Tarjeta de Crédito Banorte', type: 'CREDIT_CARD', currency: 'MXN' });
    const nu = await e.services.accounts.createAccount(e.ctx, { name: 'Nu', type: 'CREDIT_CARD', currency: 'MXN' });
    const integration = await e.services.shortcutIntegrations.connect(e.ctx, { name: 'Apple Pay', accountId: banorte.id });
    const buy = (eventId: string, card: string | undefined, amount = '100') => e.services.imports.import(e.ctx, integration.id, { eventId, amount, merchant: 'OXXO', paymentMethod: 'APPLE_PAY', ...(card ? { card } : {}) });

    const first = await buy('evt-nu-000001', 'Nu Mastercard Gold', '120');
    const plain = await buy('evt-plain-0001', undefined, '80');
    expect(first.status === 'CREATED' && first.transaction.accountId).toBe(banorte.id);
    expect(plain.status === 'CREATED' && plain.transaction.accountId).toBe(banorte.id);
    expect(first.status === 'CREATED' && first.record.cardName).toBe('Nu Mastercard Gold');

    expect(await e.services.shortcutIntegrations.detectedCards(e.ctx, integration.id)).toEqual([{ card: 'Nu Mastercard Gold', purchases: 1, accountId: banorte.id }]);

    const { moved, integration: updated } = await e.services.shortcutIntegrations.assignCard(e.ctx, integration.id, 'Nu Mastercard Gold', nu.id);
    expect(moved).toBe(1);
    expect(updated.cardAccounts).toEqual([{ card: 'Nu Mastercard Gold', accountId: nu.id }]);
    const txs = await e.services.transactions.listTransactions(e.ctx);
    expect(txs.find((t) => first.status === 'CREATED' && t.id === first.transaction.id)!.accountId).toBe(nu.id);
    expect(txs.find((t) => plain.status === 'CREATED' && t.id === plain.transaction.id)!.accountId).toBe(banorte.id);

    // Same card, other spelling (case, accents, spaces): still Nu.
    const next = await buy('evt-nu-000002', '  nu  MASTERCARD gold ', '45');
    expect(next.status === 'CREATED' && next.transaction.accountId).toBe(nu.id);
    expect((await e.services.shortcutIntegrations.detectedCards(e.ctx, integration.id))[0]).toEqual({ card: 'Nu Mastercard Gold', purchases: 2, accountId: nu.id });

    // Back to the default account: the assignment is removed.
    await e.services.shortcutIntegrations.assignCard(e.ctx, integration.id, 'Nu Mastercard Gold', banorte.id);
    expect((await e.services.shortcutIntegrations.list(e.ctx))[0]!.cardAccounts).toEqual([]);
  });
});
