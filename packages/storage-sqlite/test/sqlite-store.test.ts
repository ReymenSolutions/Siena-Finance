import { runLedgerStoreContract } from '@siena/domain/testing';
import { describe, expect, it } from 'vitest';
import { migrate, openNodeSqlite, SqliteStore } from '../src';

runLedgerStoreContract('SqliteStore', async () => {
  const db = openNodeSqlite();
  migrate(db);
  const store = new SqliteStore(db);
  return { identity: store, store };
});

describe('SQLite schema', () => {
  it('applies migrations once', () => {
    const db = openNodeSqlite();
    expect(migrate(db)).toEqual([1]);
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
        `INSERT INTO transactions (id, workspace_id, created_by, type, amount_minor, currency, account_id, occurred_at, source, created_at, updated_at)
         VALUES (?, ?, 'u', 'EXPENSE', 100, 'MXN', 'acct-a', ?, 'MANUAL', ?, ?)`,
        [`tx-${ws}`, ws, now, now, now],
      );
    expect(() => insertTx('ws-b')).toThrow(/FOREIGN KEY/);
    expect(() => insertTx('ws-a')).not.toThrow();
  });
});
