import { createTestEnv, runIntelligenceStoreContract } from '@siena/domain/testing';
import type { AssetId } from '@siena/domain';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, migrate, SqliteStore } from '../src';
import { openNodeSqlite } from '../src/node-driver';
runIntelligenceStoreContract('SqliteStore', async () => { const db = openNodeSqlite(); migrate(db); const s = new SqliteStore(db); return { store: s, identity: s }; });
describe('Foundation migration', () => {
  it('preserves populated legacy assets and IDs on the identity upgrade', async () => {
    const db = openNodeSqlite(); migrate(db, MIGRATIONS.filter((m) => m.version <= 14));
    const store = new SqliteStore(db); const e = await createTestEnv({ harness: { store, identity: store }, baseCurrency: 'USD' });
    const id = 'legacy-asset';
    db.run("INSERT INTO assets (id, workspace_id, created_by, symbol, name, asset_type, currency, created_at, updated_at) VALUES (?, ?, ?, 'AAPL', 'Apple', 'STOCK', 'USD', ?, ?)", [id, e.workspace.id, e.user.id, e.workspace.createdAt, e.workspace.createdAt]);
    expect(migrate(db)).toEqual([15, 16]);
    expect(await store.forWorkspace(e.ctx).assets.get(id as AssetId)).toMatchObject({ id, symbol: 'AAPL', currency: 'USD', identity: null });
    expect(db.all('PRAGMA foreign_key_check')).toEqual([]); db.close();
  });
  it('rolls back a failed identity migration including index replacement', () => {
    const db = openNodeSqlite(); migrate(db, MIGRATIONS.filter((m) => m.version <= 14));
    const migration = MIGRATIONS.find((m) => m.version === 15)!;
    expect(() => migrate(db, [{ ...migration, sql: `${migration.sql}\nTHIS IS INVALID SQL;` }])).toThrow();
    expect(db.all('PRAGMA table_info(assets)').some((r) => r.name === 'identity')).toBe(false);
    expect(db.all("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'assets_symbol'")).toHaveLength(1);
    expect(db.all('SELECT version FROM schema_migrations WHERE version = 15')).toEqual([]);
    expect(migrate(db)).toEqual([15, 16]); db.close();
  });
  it('upgrades v13 without modifying migration history and is repeatable', () => {
    const db = openNodeSqlite(); migrate(db, MIGRATIONS.filter((m) => m.version <= 13));
    const previous = db.all('SELECT version, name FROM schema_migrations');
    expect(migrate(db)).toEqual([14, 15, 16]);
    expect(db.all('SELECT version, name FROM schema_migrations WHERE version <= 13')).toEqual(previous);
    expect(migrate(db)).toEqual([]); expect(db.all('PRAGMA foreign_key_check')).toEqual([]); db.close();
  });
});

describe('Portfolio additive migration', () => {
  it('preserves v15 ledger/schema history, adds policy storage and is repeatable', () => {
    const db = openNodeSqlite(); migrate(db, MIGRATIONS.filter((m) => m.version <= 15));
    const before = db.all('SELECT version, name FROM schema_migrations');
    expect(migrate(db)).toEqual([16]); expect(migrate(db)).toEqual([]);
    expect(db.all('SELECT version, name FROM schema_migrations WHERE version <= 15')).toEqual(before);
    expect(db.all('PRAGMA table_info(investment_strategies)').some((r) => r.name === 'target_allocation_bps')).toBe(true);
    expect(db.all('PRAGMA foreign_key_check')).toEqual([]); db.close();
  });
  it('rolls back policy table and strategy column atomically on migration failure', () => {
    const db = openNodeSqlite(); migrate(db, MIGRATIONS.filter((m) => m.version <= 15));
    const m = MIGRATIONS.find((m) => m.version === 16)!;
    expect(() => migrate(db, [{ ...m, sql: `${m.sql}\nINVALID SQL;` }])).toThrow();
    expect(db.all('PRAGMA table_info(investment_strategies)').some((r) => r.name === 'target_allocation_bps')).toBe(false);
    expect(db.all("SELECT name FROM sqlite_master WHERE name = 'investment_risk_policies'")).toEqual([]);
    expect(db.all('SELECT version FROM schema_migrations WHERE version = 16')).toEqual([]);
    expect(migrate(db)).toEqual([16]); db.close();
  });
});
