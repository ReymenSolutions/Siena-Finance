import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-09-15T18:00:00.000Z' });
  await e.services.categories.seedDefaults(e.ctx);
  const bank = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '10000' });
  await e.services.budgets.createBudget(e.ctx, { name: 'Mes', scope: 'GLOBAL', amount: '1000', period: 'MONTHLY' });
  // 50%, 75%, 90%, 100% and exceeded.
  for (const amount of ['500', '250', '150', '200']) await e.services.transactions.recordExpense(e.ctx, { accountId: bank.id, amount });
  return e;
}

describe('administrar notificaciones', () => {
  it('marks selected ones read or unread', async () => {
    const e = await env();
    const all = await e.services.notifications.list(e.ctx);
    expect(all.length).toBeGreaterThanOrEqual(4);
    expect(await e.services.notifications.setReadMany(e.ctx, [all[0]!.id, all[1]!.id], true)).toBe(2);
    expect(await e.services.notifications.unreadCount(e.ctx)).toBe(all.length - 2);
    // Already read: nothing changes.
    expect(await e.services.notifications.setReadMany(e.ctx, [all[0]!.id], true)).toBe(0);
    expect(await e.services.notifications.setReadMany(e.ctx, [all[0]!.id], false)).toBe(1);
    expect(await e.services.notifications.unreadCount(e.ctx)).toBe(all.length - 1);
  });

  it('deletes selected, read or all of them; an alert already sent is not sent again', async () => {
    const e = await env();
    const all = await e.services.notifications.list(e.ctx);
    expect(await e.services.notifications.remove(e.ctx, { ids: [all[0]!.id] })).toBe(1);
    expect(await e.services.notifications.list(e.ctx)).toHaveLength(all.length - 1);
    await e.services.notifications.setReadMany(e.ctx, [all[1]!.id], true);
    expect(await e.services.notifications.remove(e.ctx, { readOnly: true })).toBe(1);
    expect((await e.services.notifications.list(e.ctx)).map((n) => n.id)).toEqual(all.slice(2).map((n) => n.id));
    expect(await e.services.notifications.remove(e.ctx)).toBe(all.length - 2);
    expect(await e.services.notifications.list(e.ctx)).toHaveLength(0);
    expect(await e.services.notifications.unreadCount(e.ctx)).toBe(0);
    // Deleted is not forgotten: the same thresholds do not notify again this period.
    const bank = (await e.services.accounts.listAccounts(e.ctx))[0]!;
    await e.services.transactions.recordExpense(e.ctx, { accountId: bank.id, amount: '10' });
    expect(await e.services.notifications.list(e.ctx)).toHaveLength(0);
  });
});
