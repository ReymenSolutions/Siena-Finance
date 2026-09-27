import { createServices, serializeCalls } from '@siena/domain';
import { createTestEnv } from '@siena/domain/testing';
import { describe, expect, it } from 'vitest';
import { migrate, SqliteStore } from '../src';
import { openNodeSqlite } from '../src/node-driver';

async function env() {
  const db = openNodeSqlite();
  migrate(db);
  const store = new SqliteStore(db);
  const e = await createTestEnv({ harness: { store, identity: store } });
  const account = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '1000' });
  /** An operation that writes, waits (like a long sync) and then fails. */
  const slowFailure = { run: () => store.atomically(async () => {
    await e.services.accounts.createAccount(e.ctx, { name: 'Temporal', type: 'CASH', currency: 'MXN' });
    await new Promise((r) => setTimeout(r, 30));
    throw new Error('falló a la mitad');
  }) };
  return { ...e, store, account, slowFailure };
}

describe('concurrent operations on the device database', () => {
  it('without serialization, a failing operation can silently undo another one’s saved write (the hazard)', async () => {
    const e = await env();
    const a = e.slowFailure.run().catch(() => 'rolled back');
    await new Promise((r) => setTimeout(r, 5));
    const saved = await e.services.transactions.recordExpense(e.ctx, { accountId: e.account.id, amount: '50', merchantName: 'Oxxo' });
    expect(saved.id).toBeTruthy(); // the caller was told it was saved…
    await a;
    const list = await e.services.transactions.listTransactions(e.ctx);
    expect(list.find((t) => t.id === saved.id)).toBeUndefined(); // …but it is gone
  });

  it('with serializeCalls every operation waits its turn: nothing saved is lost', async () => {
    const e = await env();
    const services = serializeCalls({ ...createServices({ store: e.store, identity: e.store, ids: { next: () => crypto.randomUUID() }, clock: { now: () => new Date('2026-09-15T18:00:00.000Z') } }), slow: e.slowFailure });
    const a = services.slow.run().catch(() => 'rolled back');
    await new Promise((r) => setTimeout(r, 5));
    const saved = await services.transactions.recordExpense(e.ctx, { accountId: e.account.id, amount: '50', merchantName: 'Oxxo' });
    expect(await a).toBe('rolled back');
    const list = await services.transactions.listTransactions(e.ctx);
    expect(list.find((t) => t.id === saved.id)).toBeDefined();
    expect((await services.accounts.listAccounts(e.ctx)).map((x) => x.name)).toEqual(['BBVA']); // the failed one left nothing
  });
});

describe('erasing all data on the device', () => {
  it('leaves no financial rows behind and the schema ready to start over', async () => {
    const e = await env();
    await e.services.transactions.recordExpense(e.ctx, { accountId: e.account.id, amount: '50', merchantName: 'Oxxo' });
    e.store.eraseAllData();
    expect(await e.store.getUser(e.user.id)).toBeNull();
    const fresh = await createTestEnv({ harness: { store: e.store, identity: e.store } });
    expect(await fresh.services.accounts.listAccounts(fresh.ctx)).toEqual([]);
    expect(await fresh.services.transactions.listTransactions(fresh.ctx)).toEqual([]);
  });
});
