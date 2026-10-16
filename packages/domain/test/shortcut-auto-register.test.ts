import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-10-16T18:00:00.000Z' });
  const card = await e.services.accounts.createAccount(e.ctx, { name: 'Tarjeta BBVA', type: 'CREDIT_CARD', currency: 'MXN' });
  const integration = await e.services.shortcutIntegrations.connect(e.ctx, { name: 'Apple Pay', accountId: card.id });
  const buy = (eventId: string, merchant: string) => e.services.imports.import(e.ctx, integration.id, { eventId, amount: '349.90', merchant, paymentMethod: 'APPLE_PAY' });
  return { ...e, card, integration, buy };
}

describe('Apple Pay: registro automático', () => {
  it('off by default: a merchant Siena does not know waits for review, but the expense is already recorded', async () => {
    const e = await env();
    expect(e.integration.autoRegister).toBe(false);
    const r = await e.buy('evt-unknown-0001', 'Zzqx Qwv 8841');
    expect(r.status === 'CREATED' && r.record.importStatus).toBe('NEEDS_REVIEW');
    expect(await e.services.imports.pendingReviews(e.ctx)).toHaveLength(1);
  });

  it('on: the same purchase is registered by itself and never asks to review it', async () => {
    const e = await env();
    const on = await e.services.shortcutIntegrations.update(e.ctx, e.integration.id, { autoRegister: true });
    expect(on.autoRegister).toBe(true);
    const r = await e.buy('evt-unknown-0002', 'Zzqx Qwv 8841');
    expect(r.status === 'CREATED' && r.record.importStatus).toBe('AUTO_CONFIRMED');
    expect(r.status === 'CREATED' && r.transaction.amountMinor).toBe(34_990n);
    expect(await e.services.imports.pendingReviews(e.ctx)).toHaveLength(0);
    // Turning it off again restores the review.
    await e.services.shortcutIntegrations.update(e.ctx, e.integration.id, { autoRegister: false });
    await e.buy('evt-unknown-0003', 'Yyxq Plm 1190');
    expect(await e.services.imports.pendingReviews(e.ctx)).toHaveLength(1);
  });
});
