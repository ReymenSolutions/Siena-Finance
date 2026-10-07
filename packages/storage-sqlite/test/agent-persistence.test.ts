import { runIntelligenceStoreContract } from '@siena/domain/testing';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, migrate, SqliteStore } from '../src';
import { openNodeSqlite } from '../src/node-driver';
runIntelligenceStoreContract('SqliteStore', async () => { const db = openNodeSqlite(); migrate(db); const s = new SqliteStore(db); return { store: s, identity: s }; });
describe('Foundation migration', () => {
  it('upgrades v13 without modifying migration history and is repeatable', () => {
    const db = openNodeSqlite(); migrate(db, MIGRATIONS.filter((m) => m.version <= 13));
    const previous = db.all('SELECT version, name FROM schema_migrations');
    expect(migrate(db)).toEqual([14]);
    expect(db.all('SELECT version, name FROM schema_migrations WHERE version <= 13')).toEqual(previous);
    expect(migrate(db)).toEqual([]); expect(db.all('PRAGMA foreign_key_check')).toEqual([]); db.close();
  });
});
