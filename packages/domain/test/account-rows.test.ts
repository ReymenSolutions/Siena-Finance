import { describe, expect, it } from 'vitest';
import type { AccountRow } from '../src';
import { backupFromRows, checkAccountRow, rowsFromBackup } from '../src';
import { createTestEnv } from '../src/testing';

/** What travels: the rows as JSON (no bigint, no shared objects). */
const overTheWire = (rows: AccountRow[]): AccountRow[] => JSON.parse(JSON.stringify(rows)) as AccountRow[];

async function device(now = '2026-09-28T18:00:00.000Z') {
  const e = await createTestEnv({ now });
  await e.services.categories.seedDefaults(e.ctx);
  return e;
}

/** Applies rows the way the app does: one backup made of them, merged into the device. */
async function apply(e: Awaited<ReturnType<typeof device>>, rows: AccountRow[]) {
  const { backup } = backupFromRows(rows, {
    baseCurrency: e.workspace.baseCurrency,
    workspaceId: e.workspace.id,
    workspaceName: e.workspace.name,
    displayName: e.user.displayName,
    exportedAt: e.clock.now().toISOString(),
  });
  return e.services.backup.restoreBackup(e.ctx, backup);
}

describe('account sync rows', () => {
  it('another device gets everything once; pushing again duplicates nothing', async () => {
    const a = await device();
    const bank = await a.services.accounts.createAccount(a.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '20000' });
    await a.services.transactions.recordExpense(a.ctx, { accountId: bank.id, amount: '95.50', occurredOn: '2026-09-27', merchantName: 'Starbucks' });
    const rows = overTheWire(rowsFromBackup(await a.services.backup.createBackup(a.ctx), null));
    // Every row passes the server's checks.
    expect(rows.map(checkAccountRow).filter(Boolean)).toEqual([]);
    expect(rows.find((r) => r.table === 'profile')?.row).toMatchObject({ baseCurrency: 'MXN' });

    const b = await createTestEnv({ now: '2026-09-28T19:00:00.000Z' });
    await apply(b, rows);
    await apply(b, rows); // an interrupted migration run twice
    const accounts = await b.services.accounts.listAccounts(b.ctx);
    expect(accounts.filter((x) => x.name === 'BBVA')).toHaveLength(1);
    const txs = await b.services.transactions.listTransactions(b.ctx);
    expect(txs.filter((t) => t.merchantName === 'Starbucks')).toHaveLength(1);
    expect(txs[0]!.amountMinor).toBe(9550n);
  });

  it('an Apple Pay connection made on one device reaches the others, with the account it records to', async () => {
    const a = await device();
    const card = await a.services.accounts.createAccount(a.ctx, { name: 'Banorte', type: 'CREDIT_CARD', currency: 'MXN' });
    await a.services.shortcutIntegrations.connect(a.ctx, {
      name: 'Apple Pay', accountId: card.id, relayUrl: 'https://siena.example', remoteIntegrationId: '0b8f5c4e-1d2a-4f1e-9a6b-3c2d1e0f9a8b', tokenPreview: 'x9Qz',
    });
    const rows = overTheWire(rowsFromBackup(await a.services.backup.createBackup(a.ctx), null));
    expect(rows.filter((r) => r.table === 'shortcutIntegrations')).toHaveLength(1);
    expect(rows.map(checkAccountRow).filter(Boolean)).toEqual([]);

    const b = await createTestEnv({ now: '2026-09-28T19:00:00.000Z' });
    await apply(b, rows);
    const [integration] = await b.services.shortcutIntegrations.list(b.ctx);
    expect(integration).toMatchObject({ remoteIntegrationId: '0b8f5c4e-1d2a-4f1e-9a6b-3c2d1e0f9a8b', accountId: card.id, tokenPreview: 'x9Qz' });
  });

  it('only rows changed since the last push travel; the latest change wins', async () => {
    const a = await device();
    const bank = await a.services.accounts.createAccount(a.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '1000' });
    const first = rowsFromBackup(await a.services.backup.createBackup(a.ctx), null);
    const watermark = first.reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), '');

    a.clock.set('2026-09-28T18:05:00.000Z');
    await a.services.accounts.updateAccount(a.ctx, bank.id, { name: 'BBVA Nómina' });
    const changed = rowsFromBackup(await a.services.backup.createBackup(a.ctx), watermark);
    expect(changed.filter((r) => r.table === 'accounts').map((r) => r.id)).toEqual([bank.id]);

    // Device B got the first version and renamed it later: its newer name is kept.
    const b = await createTestEnv({ now: '2026-09-28T18:10:00.000Z' });
    await apply(b, overTheWire(first));
    await b.services.accounts.updateAccount(b.ctx, bank.id, { name: 'BBVA personal' });
    await apply(b, overTheWire(changed));
    expect((await b.services.accounts.listAccounts(b.ctx)).find((x) => x.id === bank.id)!.name).toBe('BBVA personal');
  });

  it('deletions travel as changes', async () => {
    const a = await device();
    const bank = await a.services.accounts.createAccount(a.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '1000' });
    const tx = await a.services.transactions.recordExpense(a.ctx, { accountId: bank.id, amount: '10', occurredOn: '2026-09-27' });
    const b = await createTestEnv({ now: '2026-09-28T18:00:00.000Z' });
    await apply(b, overTheWire(rowsFromBackup(await a.services.backup.createBackup(a.ctx), null)));
    a.clock.set('2026-09-28T18:30:00.000Z');
    await a.services.transactions.deleteTransaction(a.ctx, tx.id);
    const del = rowsFromBackup(await a.services.backup.createBackup(a.ctx), '2026-09-28T18:10:00.000Z');
    expect(del.find((r) => r.id === tx.id)).toMatchObject({ deleted: true });
    await apply(b, overTheWire(del));
    expect((await b.services.transactions.listTransactions(b.ctx)).some((t) => t.id === tx.id)).toBe(false);
  });

  it('the server check rejects tampered or mislabelled rows', async () => {
    const a = await device();
    await a.services.accounts.createAccount(a.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '1000' });
    const acc = overTheWire(rowsFromBackup(await a.services.backup.createBackup(a.ctx), null)).find((r) => r.table === 'accounts')!;
    expect(checkAccountRow(acc)).toBeNull();
    expect(checkAccountRow({ ...acc, id: 'otro-id' })).toMatch(/id/);
    expect(checkAccountRow({ ...acc, table: 'budgets' as AccountRow['table'] })).toMatch(/inválida/);
    expect(checkAccountRow({ ...acc, table: 'users' as AccountRow['table'] })).toMatch(/desconocida/);
    expect(checkAccountRow({ ...acc, updatedAt: '2030-01-01T00:00:00.000Z' })).toMatch(/fecha/);
    expect(checkAccountRow({ ...acc, row: { ...(acc.row as object), type: 'HACK' } })).toMatch(/inválida/);
  });
});
