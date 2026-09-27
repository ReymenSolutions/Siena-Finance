import { runLedgerStoreContract } from '@siena/domain/testing';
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
    expect(migrate(db)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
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
    expect(migrate(db)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    const tx = db.get('SELECT occurred_on, destination_amount_minor FROM transactions WHERE id = ?', ['t1'])!;
    expect(tx.occurred_on).toBe('2026-09-15');
    expect(Number(tx.destination_amount_minor)).toBe(250);
    const liquidity = db.all('SELECT id, include_in_liquidity FROM accounts ORDER BY id').map((r) => Number(r.include_in_liquidity));
    expect(liquidity).toEqual([1, 0]);
    expect(Number(db.get('PRAGMA foreign_key_check')?.length ?? 0)).toBe(0);
  });

  it('migrates identically through the async path', async () => {
    const db = openNodeSqlite();
    const asyncDb = {
      exec: async (sql: string) => db.exec(sql),
      all: async (sql: string) => db.all(sql),
      run: async (sql: string, params: readonly (string | number)[]) => void db.run(sql, params),
    };
    expect(await migrateAsync(asyncDb)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(await migrateAsync(asyncDb)).toEqual([]);
    expect(migrate(db)).toEqual([]);
  });
});
