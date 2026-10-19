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
    expect(migrate(db)).toEqual([15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]);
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
    expect(migrate(db)).toEqual([15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]); db.close();
  });
  it('upgrades v13 without modifying migration history and is repeatable', () => {
    const db = openNodeSqlite(); migrate(db, MIGRATIONS.filter((m) => m.version <= 13));
    const previous = db.all('SELECT version, name FROM schema_migrations');
    expect(migrate(db)).toEqual([14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]);
    expect(db.all('SELECT version, name FROM schema_migrations WHERE version <= 13')).toEqual(previous);
    expect(migrate(db)).toEqual([]); expect(db.all('PRAGMA foreign_key_check')).toEqual([]); db.close();
  });
});

describe('Portfolio additive migration', () => {
  it('preserves v15 ledger/schema history, adds policy storage and is repeatable', () => {
    const db = openNodeSqlite(); migrate(db, MIGRATIONS.filter((m) => m.version <= 15));
    const before = db.all('SELECT version, name FROM schema_migrations');
    expect(migrate(db)).toEqual([16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]); expect(migrate(db)).toEqual([]);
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
    expect(migrate(db)).toEqual([16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]); db.close();
  });
});

describe('Thesis additive migration 17',()=>{
 it('upgrades populated v16 without rewriting schema history and repeats safely',()=>{const db=openNodeSqlite();migrate(db,MIGRATIONS.filter((m)=>m.version<=16));const previous=db.all('SELECT version,name FROM schema_migrations');expect(migrate(db)).toEqual([17,18,19,20,21, 22, 23, 24, 25, 26, 27]);expect(migrate(db)).toEqual([]);expect(db.all('SELECT version,name FROM schema_migrations WHERE version<=16')).toEqual(previous);expect(db.all('PRAGMA table_info(investment_theses)').some((r)=>r.name==='thesis_details')).toBe(true);expect(db.all('PRAGMA foreign_key_check')).toEqual([]);db.close();});

 it('preserves real populated legacy thesis rows during v16 upgrade',async()=>{
 const db=openNodeSqlite();migrate(db,MIGRATIONS.filter((m)=>m.version<=16));const store=new SqliteStore(db),e=await createTestEnv({baseCurrency:'USD',harness:{store,identity:store}});const broker=await e.services.accounts.createAccount(e.ctx,{name:'Legacy',type:'BROKERAGE',currency:'USD',openingBalance:'100'});await e.services.investments.recordBuy(e.ctx,{accountId:broker.id,symbol:'AAPL',quantity:'1',unitPrice:'10'});const asset=(await e.services.investments.listAssets(e.ctx))[0]!,at=e.workspace.createdAt;
 db.run("INSERT INTO investment_strategies (id,workspace_id,created_by,account_id,asset_id,strategy,time_horizon,max_position_size_bps,risk_level,created_at,updated_at) VALUES ('strategy',?,?,?,?, 'LONG_TERM',?,2500,'MODERATE',?,?)",[e.workspace.id,e.user.id,broker.id,asset.id,JSON.stringify({value:3,unit:'YEARS'}),at,at]);
 db.run("INSERT INTO investment_theses (id,workspace_id,created_by,strategy_id,account_id,asset_id,currency,investment_reasons,bull_case,base_case,bear_case,risks,invalidation_conditions,target_prices,review_events,status,created_at,updated_at) VALUES ('thesis',?,?,'strategy',?,?,'USD','[\"Legacy reason\"]','Bull','Base','Bear','[]','[]','[]','[]','THESIS_UNCHANGED',?,?)",[e.workspace.id,e.user.id,broker.id,asset.id,at,at]);
 const previous=db.all('SELECT * FROM investment_theses');expect(migrate(db)).toEqual([17,18,19,20,21, 22, 23, 24, 25, 26, 27]);const rows=db.all('SELECT * FROM investment_theses');expect(rows.map(({thesis_details,...row})=>{expect(thesis_details).toBeNull();return row;})).toEqual(previous);expect(db.all('SELECT * FROM investment_thesis_revisions')).toEqual([]);expect(db.all('PRAGMA foreign_key_check')).toEqual([]);db.close();
 });
 it('rolls back revision table columns and triggers after failed migration',()=>{const db=openNodeSqlite();migrate(db,MIGRATIONS.filter((m)=>m.version<=16));const m=MIGRATIONS.find((m)=>m.version===17)!;expect(()=>migrate(db,[{...m,sql:`${m.sql}\nINVALID SQL;`}])).toThrow();expect(db.all("SELECT name FROM sqlite_master WHERE name='investment_thesis_revisions'")).toEqual([]);expect(db.all('PRAGMA table_info(investment_theses)').some((r)=>r.name==='thesis_details')).toBe(false);expect(migrate(db)).toEqual([17,18,19,20,21, 22, 23, 24, 25, 26, 27]);db.close();});
});


describe('Scout additive migration18 and saved opportunity recovery',()=>{
 it('preserves populated v17 and supports rollback then retry',async()=>{
  const db=openNodeSqlite();migrate(db,MIGRATIONS.filter(m=>m.version<=17));const store=new SqliteStore(db);const e=await createTestEnv({harness:{store,identity:store},baseCurrency:'USD'});const asset=await e.services.investments.upsertAsset(e.ctx,{symbol:'AAPL',currency:'USD'});const before=db.all('SELECT * FROM assets');const history=db.all('SELECT * FROM schema_migrations');const m=MIGRATIONS.find(m=>m.version===18)!;
  expect(()=>migrate(db,[{...m,sql:m.sql+'\nINVALID SQL;'}])).toThrow();expect(db.all("SELECT name FROM sqlite_master WHERE name='saved_opportunities'")).toEqual([]);expect(db.all('SELECT * FROM schema_migrations')).toEqual(history);expect(migrate(db)).toEqual([18,19,20,21, 22, 23, 24, 25, 26, 27]);expect(db.all('SELECT * FROM assets')).toEqual(before);expect(migrate(db)).toEqual([]);
  const saved=await e.services.investmentIntelligence.saveOpportunity(e.ctx,{assetId:asset.id,category:'THEMATIC',state:'WATCHING',snoozedUntil:null,sourceRunId:null,sourceOpportunityId:null,note:'Manual'});const backup=await e.services.backup.createBackup(e.ctx);expect(backup.data.savedOpportunities[0]!.id).toBe(saved.id);await e.services.backup.restoreBackup(e.ctx,backup);expect(await e.services.investmentIntelligence.listSavedOpportunities(e.ctx)).toHaveLength(1);
  expect(db.all('PRAGMA foreign_key_check')).toEqual([]);db.close();
 });
});

describe('Monitoring additive migration19',()=>{
 it('preserves v18 rows/history and rolls back failed DDL before retry',async()=>{const db=openNodeSqlite();migrate(db,MIGRATIONS.filter(m=>m.version<=18));const store=new SqliteStore(db),e=await createTestEnv({harness:{store,identity:store},baseCurrency:'USD'});await e.services.accounts.createAccount(e.ctx,{name:'Legacy Broker',type:'BROKERAGE',currency:'USD',openingBalance:'100'});const rows=db.all('SELECT * FROM accounts'),history=db.all('SELECT * FROM schema_migrations'),m=MIGRATIONS.find(m=>m.version===19)!;expect(()=>migrate(db,[{...m,sql:m.sql+'\nINVALID SQL;'}])).toThrow();expect(db.all("SELECT name FROM sqlite_master WHERE name='monitoring_rules'")).toEqual([]);expect(db.all('SELECT * FROM schema_migrations')).toEqual(history);expect(migrate(db)).toEqual([19, 20, 21, 22, 23, 24, 25, 26, 27]);expect(migrate(db)).toEqual([]);expect(db.all('SELECT * FROM accounts')).toEqual(rows);expect(db.all('PRAGMA foreign_key_check')).toEqual([]);db.close();});
});
