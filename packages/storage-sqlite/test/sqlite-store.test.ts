import { createTestEnv, runLedgerStoreContract } from '@siena/domain/testing';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, migrate, migrateAsync, SqliteStore } from '../src';
import { openNodeSqlite } from '../src/node-driver';

runLedgerStoreContract('SqliteStore', async () => {
  const db = openNodeSqlite();
  migrate(db);
  const store = new SqliteStore(db);
  return { identity: store, store };
});

describe('SQLite schema', () => {
  it('applies migrations once', () => {
    const db = openNodeSqlite();
    expect(migrate(db)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]);
    expect(migrate(db)).toEqual([]);
  });

  it('rejects cross-workspace references even for raw SQL writes', () => {
    const db = openNodeSqlite();
    migrate(db);
    const now = '2026-09-15T00:00:00.000Z';
    for (const ws of ['ws-a', 'ws-b']) {
      db.run(
        `INSERT INTO workspaces (id, kind, name, base_currency, created_by, created_at, updated_at) VALUES (?, 'PERSONAL', ?, 'MXN', 'u', ?, ?)`,
        [ws, ws, now, now],
      );
    }
    db.run(
      `INSERT INTO accounts (id, workspace_id, created_by, name, type, currency, opening_balance_minor, created_at, updated_at)
       VALUES ('acct-a', 'ws-a', 'u', 'BBVA', 'DEBIT', 'MXN', 0, ?, ?)`,
      [now, now],
    );
    const insertTx = (ws: string) =>
      db.run(
        `INSERT INTO transactions (id, workspace_id, created_by, type, amount_minor, currency, account_id, occurred_at, occurred_on, source, created_at, updated_at)
         VALUES (?, ?, 'u', 'EXPENSE', 100, 'MXN', 'acct-a', ?, '2026-09-15', 'MANUAL', ?, ?)`,
        [`tx-${ws}`, ws, now, now, now],
      );
    expect(() => insertTx('ws-b')).toThrow(/FOREIGN KEY/);
    expect(() => insertTx('ws-a')).not.toThrow();
  });

  it('upgrades a v1 database keeping its ledger rows', () => {
    const db = openNodeSqlite();
    migrate(db, MIGRATIONS.filter((m) => m.version === 1));
    const now = '2026-09-15T23:30:00.000Z';
    db.run(`INSERT INTO workspaces (id, kind, name, base_currency, created_by, created_at, updated_at) VALUES ('w', 'PERSONAL', 'P', 'MXN', 'u', ?, ?)`, [now, now]);
    for (const [id, type] of [['a1', 'DEBIT'], ['a2', 'SAVINGS']]) {
      db.run(`INSERT INTO accounts (id, workspace_id, created_by, name, type, currency, opening_balance_minor, created_at, updated_at) VALUES (?, 'w', 'u', ?, ?, 'MXN', 1000, ?, ?)`, [id!, id!, type!, now, now]);
    }
    db.run(`INSERT INTO transactions (id, workspace_id, created_by, type, amount_minor, currency, account_id, destination_account_id, occurred_at, source, created_at, updated_at)
            VALUES ('t1', 'w', 'u', 'TRANSFER', 250, 'MXN', 'a1', 'a2', ?, 'MANUAL', ?, ?)`, [now, now, now]);
    expect(migrate(db)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]);
    const tx = db.get('SELECT occurred_on, destination_amount_minor FROM transactions WHERE id = ?', ['t1'])!;
    expect(tx.occurred_on).toBe('2026-09-15');
    expect(Number(tx.destination_amount_minor)).toBe(250);
    const liquidity = db.all('SELECT id, include_in_liquidity FROM accounts ORDER BY id').map((r) => Number(r.include_in_liquidity));
    expect(liquidity).toEqual([1, 0]);
    expect(Number(db.get('PRAGMA foreign_key_check')?.length ?? 0)).toBe(0);
  });

  it('v9 rebuilds accounts without losing a column, a row or a reference', async () => {
    for (const path of ['sync', 'async'] as const) {
      const db = openNodeSqlite();
      migrate(db, MIGRATIONS.filter((m) => m.version <= 8));
      const now = '2026-09-15T23:30:00.000Z';
      db.run(`INSERT INTO workspaces (id, kind, name, base_currency, created_by, created_at, updated_at) VALUES ('w', 'PERSONAL', 'P', 'MXN', 'u', ?, ?)`, [now, now]);
      db.run(
        `INSERT INTO accounts (id, workspace_id, created_by, name, type, currency, opening_balance_minor, created_at, updated_at, version, include_in_liquidity,
           institution, last4, credit_limit_minor, statement_day, payment_due_day, notes, archived_at)
         VALUES ('card', 'w', 'u', 'Tarjeta', 'CREDIT_CARD', 'MXN', -5000, ?, ?, 3, 0, 'BBVA', '1234', 5000000, 5, 25, 'nota', NULL)`,
        [now, now],
      );
      db.run(
        `INSERT INTO accounts (id, workspace_id, created_by, name, type, currency, opening_balance_minor, created_at, updated_at, purpose, target_minor, due_on,
           installment_minor, interest_rate_bps, interest_vat, interest_vat_bps)
         VALUES ('loan', 'w', 'u', 'Auto', 'OTHER', 'MXN', -30000000, ?, ?, 'LOAN', 40000000, '2029-01-15', 900000, 1549, 1, 1044)`,
        [now, now],
      );
      db.run(`INSERT INTO accounts (id, workspace_id, created_by, name, type, currency, opening_balance_minor, created_at, updated_at, include_in_liquidity)
              VALUES ('deb', 'w', 'u', 'Débito', 'DEBIT', 'MXN', 100000, ?, ?, 1)`, [now, now]);
      db.run(`INSERT INTO transactions (id, workspace_id, created_by, type, amount_minor, currency, account_id, destination_account_id, destination_amount_minor, occurred_at, occurred_on, source, created_at, updated_at)
              VALUES ('t1', 'w', 'u', 'TRANSFER', 900000, 'MXN', 'deb', 'loan', 900000, ?, '2026-09-15', 'MANUAL', ?, ?)`, [now, now, now]);
      const before = db.all('SELECT * FROM accounts ORDER BY id');

      if (path === 'sync') expect(migrate(db)).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]);
      else {
        const asyncDb = {
          exec: async (sql: string) => db.exec(sql),
          all: async (sql: string) => db.all(sql),
          run: async (sql: string, params: readonly (string | number)[]) => void db.run(sql, params),
        };
        expect(await migrateAsync(asyncDb)).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]);
      }

      const after = db.all('SELECT * FROM accounts ORDER BY id');
      // Columns added by later migrations (v9 yields, v12 goal accounts) come with their defaults.
      expect(after.map((r) => ({ ...r, yield_tiers: undefined, yield_rates_on: undefined, goal_account_ids: undefined, lend_rate_bps: undefined, lend_period: undefined, lend_start_on: undefined, lend_periods_charged: undefined, lend_interest_minor: undefined }))).toEqual(before.map((r) => ({ ...r, yield_tiers: undefined, yield_rates_on: undefined })));
      expect(after.every((r) => r.yield_tiers === null && r.yield_rates_on === null && r.goal_account_ids === '[]')).toBe(true);
      expect(db.all('PRAGMA foreign_key_check')).toEqual([]);
      // References to accounts still hold, and foreign keys are enforced again.
      expect(Number(db.get('PRAGMA foreign_keys')?.foreign_keys)).toBe(1);
      expect(() =>
        db.run(`INSERT INTO transactions (id, workspace_id, created_by, type, amount_minor, currency, account_id, occurred_at, occurred_on, source, created_at, updated_at)
                VALUES ('t2', 'w', 'u', 'EXPENSE', 100, 'MXN', 'nope', ?, '2026-09-15', 'MANUAL', ?, ?)`, [now, now, now]),
      ).toThrow(/FOREIGN KEY/);
      // The new type is accepted.
      db.run(`INSERT INTO accounts (id, workspace_id, created_by, name, type, currency, opening_balance_minor, created_at, updated_at) VALUES ('nu', 'w', 'u', 'Nu', 'HIGH_YIELD', 'MXN', 0, ?, ?)`, [now, now]);
    }
  });

  it('a rebuild that would break references is not applied', () => {
    const db = openNodeSqlite();
    migrate(db, MIGRATIONS.filter((m) => m.version <= 8));
    const now = '2026-09-15T23:30:00.000Z';
    db.run(`INSERT INTO workspaces (id, kind, name, base_currency, created_by, created_at, updated_at) VALUES ('w', 'PERSONAL', 'P', 'MXN', 'u', ?, ?)`, [now, now]);
    db.run(`INSERT INTO accounts (id, workspace_id, created_by, name, type, currency, opening_balance_minor, created_at, updated_at) VALUES ('a', 'w', 'u', 'A', 'DEBIT', 'MXN', 0, ?, ?)`, [now, now]);
    db.run(`INSERT INTO transactions (id, workspace_id, created_by, type, amount_minor, currency, account_id, occurred_at, occurred_on, source, created_at, updated_at)
            VALUES ('t', 'w', 'u', 'EXPENSE', 100, 'MXN', 'a', ?, '2026-09-15', 'MANUAL', ?, ?)`, [now, now, now]);
    const bad = { version: 99, name: 'drops_rows', foreignKeysOff: true, sql: `DELETE FROM accounts;` };
    expect(() => migrate(db, [...MIGRATIONS, bad])).toThrow(/referencia/);
    expect(db.all('SELECT id FROM accounts').length).toBe(1);
    expect(db.all('SELECT version FROM schema_migrations WHERE version = 99')).toEqual([]);
    expect(Number(db.get('PRAGMA foreign_keys')?.foreign_keys)).toBe(1);
  });

  it('migrates identically through the async path', async () => {
    const db = openNodeSqlite();
    const asyncDb = {
      exec: async (sql: string) => db.exec(sql),
      all: async (sql: string) => db.all(sql),
      run: async (sql: string, params: readonly (string | number)[]) => void db.run(sql, params),
    };
    expect(await migrateAsync(asyncDb)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]);
    expect(await migrateAsync(asyncDb)).toEqual([]);
    expect(migrate(db)).toEqual([]);
  });
});

describe('Apple Pay cards in SQLite (migration 10)', () => {
  it('survive backup and restore into SQLite (cards and the card of each purchase)', async () => {
    const a = await createTestEnv({ now: '2026-09-29T18:00:00.000Z' });
    const card = await a.services.accounts.createAccount(a.ctx, { name: 'Revolut', type: 'DEBIT', currency: 'MXN', openingBalance: '1000' });
    const other = await a.services.accounts.createAccount(a.ctx, { name: 'Efectivo', type: 'CASH', currency: 'MXN', openingBalance: '500' });
    const i = await a.services.shortcutIntegrations.connect(a.ctx, { name: 'Apple Pay', accountId: other.id });
    await a.services.shortcutIntegrations.assignCard(a.ctx, i.id, 'Revolut Mastercard', card.id);
    await a.services.imports.import(a.ctx, i.id, { eventId: 'evt-rev-000001', amount: '50', merchant: 'Starbucks', card: 'Revolut Mastercard' });
    const backup = await a.services.backup.createBackup(a.ctx);

    const db = openNodeSqlite();
    migrate(db);
    const store = new SqliteStore(db);
    const b = await createTestEnv({ now: '2026-09-29T18:00:00.000Z', harness: { store, identity: store } });
    await b.services.backup.restoreBackup(b.ctx, backup);
    const [restored] = await b.services.shortcutIntegrations.list(b.ctx);
    expect(restored!.cardAccounts).toEqual([{ card: 'Revolut Mastercard', accountId: card.id }]);
    expect(await b.services.shortcutIntegrations.detectedCards(b.ctx, i.id)).toEqual([{ card: 'Revolut Mastercard', purchases: 1, accountId: card.id }]);
  });
});
