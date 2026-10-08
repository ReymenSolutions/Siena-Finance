import { monitoringRuleSchema } from '../investments/intelligence/monitoring-schemas';
import { thesisContentSchema } from '../investments/intelligence/thesis-schemas';
import { describe, expect, it } from 'vitest';
import { authorize } from '../access/authorize';
import type { IdentityRepository } from '../identity/model';
import type { LedgerStore } from '../ledger/repositories';
import { backupFromRows, checkAccountRow, rowsFromBackup } from '../sync/account-rows';
import { parseBackup, serializeBackup } from '../backup/format';
import { defaultRiskLimits } from '../investments/intelligence/portfolio-schemas';
import { createTestEnv } from './env';

export function runIntelligenceStoreContract(label: string, harness: () => Promise<{ identity: IdentityRepository; store: LedgerStore }>) {
  describe(`${label} — investment intelligence`, () => {
    const setup = async () => {
      const e = await createTestEnv({ baseCurrency: 'USD', harness: await harness() });
      const broker = await e.services.accounts.createAccount(e.ctx, { name: 'Broker', type: 'BROKERAGE', currency: 'USD', openingBalance: '1000' });
      await e.services.investments.recordBuy(e.ctx, { accountId: broker.id, symbol: 'NBIS', quantity: '1', unitPrice: '100' });
      const asset = (await e.services.finance.snapshot(e.ctx)).assets[0]!;
      const input = { accountId: broker.id, assetId: asset.id, strategy: 'SWING', timeHorizon: { value: 8, unit: 'WEEKS' }, targetReturn: { minBps: 1000, maxBps: 2000 }, maxPositionSizeBps: 800, riskLevel: 'MODERATE' };
      const thesis = (strategyId: string) => ({ strategyId, entryPrice: '100', initialPositionSizeMinor: '90071992547409931234', currency: 'USD', investmentReasons: ['Momentum'], bullCase: 'Growth', baseCase: 'Stable', bearCase: 'Decline', risks: ['Earnings'], invalidationConditions: ['Guidance cuts'], targetPrices: ['120'], reviewEvents: ['Earnings'], notes: null, status: 'THESIS_UNCHANGED' });
      return { e, broker, input, thesis, service: e.services.investmentIntelligence };
    };
    const explicitIdentity = (accountId: string, quoteCurrency = 'USD') => ({ originalMarket: 'NASDAQ', originalTicker: 'NBIS', underlyingCurrency: 'USD', isin: null, providerMappings: [{ provider: 'fmp-basic-development', symbol: 'NBIS', representation: 'ORIGINAL' as const, market: 'NASDAQ', currency: 'USD', verifiedAt: '2026-09-15T18:00:00Z', evidence: 'Explicit test fixture, not live verification' }], holdings: [{ accountId, venue: quoteCurrency === 'MXN' ? 'SIC' as const : 'DIRECT' as const, localSymbol: null, quoteCurrency }] });
    it('Monitoring rules persist/backup/restore with CAS and reject operational fields',async()=>{
      const {e,broker,input,service}=await setup();const at=e.clock.now().toISOString();const rule=monitoringRuleSchema.parse({schemaVersion:1,id:'monitoring-rule',ruleId:'monitoring-rule',workspaceId:e.ctx.workspaceId,selection:{workspaceId:e.ctx.workspaceId,accountIds:[broker.id],baseCurrency:'USD'},assetId:input.assetId,thesisId:null,accountId:broker.id,ruleType:'PRICE_BELOW',config:{threshold:90,currency:'USD',listing:'NASDAQ',referenceId:null,dueAt:null},severity:'WATCH',enabled:true,freshnessRequirements:{maxAgeSeconds:345600},sourceProvenance:'USER_CONFIGURED',createdBy:e.ctx.userId,createdAt:at,updatedAt:at,version:1,deletedAt:null,originDeviceId:null});
      const saved=await service.saveMonitoringRule(e.ctx,rule,0);expect((await service.listMonitoringRules(e.ctx))[0]).toEqual(saved);await expect(service.saveMonitoringRule(e.ctx,{...saved,version:2},0)).rejects.toMatchObject({code:'CONFLICT'});expect(()=>monitoringRuleSchema.parse({...saved,episode:99})).toThrow();
      const backup=await e.services.backup.createBackup(e.ctx),target=await createTestEnv({baseCurrency:'USD',harness:await harness()});await target.services.backup.restoreBackup(target.ctx,parseBackup(serializeBackup(backup)));const restored=(await target.services.investmentIntelligence.listMonitoringRules(target.ctx))[0]!;expect(restored.id).toBe(saved.id);expect(restored.selection.workspaceId).toBe(target.ctx.workspaceId);expect((await target.services.backup.restoreBackup(target.ctx,backup)).totalWritten).toBe(0);
      const wire=rowsFromBackup(backup,null).find(r=>r.table==='monitoringRules')!;expect(checkAccountRow(wire)).toBeNull();expect(backupFromRows([wire],{baseCurrency:'USD',workspaceId:e.ctx.workspaceId,workspaceName:'Test',displayName:'Test',exportedAt:at}).backup.data.monitoringRules).toHaveLength(1);
    });
    it('preserves legacy IDs, separates duplicate tickers and resolves trades by assetId', async () => {
      const { e, broker, input } = await setup();
      const upgraded = await e.services.investments.upsertAsset(e.ctx, { symbol: 'NBIS', currency: 'USD', identity: explicitIdentity(broker.id) });
      expect(upgraded.id).toBe(input.assetId);
      await expect(e.services.investments.upsertAsset(e.ctx, { symbol: 'NBIS', currency: 'USD', identity: { ...explicitIdentity(broker.id), originalTicker: 'OTHER' } })).rejects.toMatchObject({ code: 'CONFLICT' });
      const other = await e.services.investments.upsertAsset(e.ctx, { symbol: 'NBIS', currency: 'USD', identity: { ...explicitIdentity(broker.id), originalMarket: 'NYSE', providerMappings: [] } });
      expect(other.id).not.toBe(upgraded.id);
      await expect(e.services.investments.recordBuy(e.ctx, { accountId: broker.id, symbol: 'NBIS', quantity: '1', unitPrice: '10' })).rejects.toMatchObject({ code: 'CONFLICT' });
      const buy = await e.services.investments.recordBuy(e.ctx, { accountId: broker.id, assetId: other.id, symbol: 'NBIS', quantity: '1', unitPrice: '10' });
      expect(buy.assetId).toBe(other.id);
      const price = await e.services.investments.setPrice(e.ctx, 'NBIS', '12', undefined, other.id); expect(price.assetId).toBe(other.id);
      expect((await e.services.investments.positions(e.ctx)).size).toBe(2);
    });
    it('keeps SIC venue and local currency distinct from the underlying and round trips identity', async () => {
      const { e } = await setup();
      const mxn = await e.services.accounts.createAccount(e.ctx, { name: 'SIC broker', type: 'BROKERAGE', currency: 'MXN', openingBalance: '1000' });
      const local = await e.services.investments.upsertAsset(e.ctx, { symbol: 'NBIS', currency: 'MXN', identity: explicitIdentity(mxn.id, 'MXN') });
      expect(local.exchange).toBe('NASDAQ'); expect(local.identity!.underlyingCurrency).toBe('USD'); expect(local.identity!.holdings[0]!.venue).toBe('SIC');
      expect(await e.services.investmentIntelligence.resolveMarketInstrument(e.ctx, local.id, 'fmp-basic-development')).toMatchObject({ assetId: local.id, originalMarket: 'NASDAQ', currency: 'USD', providerSymbol: 'NBIS' });
      await expect(e.services.investmentIntelligence.resolveMarketInstrument(e.ctx, local.id, 'fmp-basic-development', 'LOCAL')).rejects.toMatchObject({ code: 'NOT_FOUND' });
      const backup = parseBackup(serializeBackup(await e.services.backup.createBackup(e.ctx)));
      const target = await createTestEnv({ harness: await harness(), baseCurrency: 'USD' });
      await target.services.backup.restoreBackup(target.ctx, backup);
      expect((await target.services.investments.listAssets(target.ctx)).find((a) => a.id === local.id)!.identity).toEqual(local.identity);
      expect((await target.services.backup.restoreBackup(target.ctx, backup)).totalWritten).toBe(0);
    });
    it('rejects forged account identity, viewer/shared writes and invalid SIC original market', async () => {
      const { e, broker } = await setup();
      const other = await createTestEnv({ harness: { store: e.store, identity: e.identity }, baseCurrency: 'USD' });
      const input = { symbol: 'NBIS', currency: 'USD', identity: explicitIdentity(broker.id) };
      await expect(other.services.investments.upsertAsset(other.ctx, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      const viewer = await authorize(e.identity, { kind: 'local-device', userId: e.user.id }, e.workspace.id, { maxRole: 'VIEWER' });
      await expect(e.services.investments.upsertAsset(viewer, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(e.services.investments.upsertAsset(e.ctx, { ...input, identity: { ...input.identity, originalMarket: 'SIC' } })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
      await e.identity.saveWorkspace({ ...e.workspace, kind: 'SHARED' });
      await expect(e.services.investments.upsertAsset(e.ctx, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });
    it('defaults legacy identity and rejects backup venues with missing references atomically', async () => {
      const { e, broker } = await setup();
      await e.services.investments.upsertAsset(e.ctx, { symbol: 'NBIS', currency: 'USD', identity: explicitIdentity(broker.id) });
      const backup = await e.services.backup.createBackup(e.ctx);
      const old = JSON.parse(serializeBackup(backup)) as { data: { assets: { identity?: unknown }[] } }; for (const a of old.data.assets) delete a.identity;
      expect(parseBackup(JSON.stringify(old)).data.assets[0]!.identity).toBeNull();
      const target = await createTestEnv({ harness: await harness(), baseCurrency: 'USD' });
      await expect(target.services.backup.restoreBackup(target.ctx, { ...backup, data: { ...backup.data, accounts: [] } })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
      expect(await target.services.investments.listAssets(target.ctx)).toEqual([]);
    });
    it('upserts a position strategy, audits and preserves exact thesis money', async () => {
      const { e, input, thesis, service } = await setup();
      const first = await service.saveStrategy(e.ctx, input);
      e.clock.set('2026-09-16T18:00:00Z');
      const changed = await service.saveStrategy(e.ctx, { ...input, riskLevel: 'HIGH', targetReturn: null });
      expect(changed.id).toBe(first.id); expect(changed.version).toBe(2);
      expect((await service.listStrategies(e.ctx))[0]!.targetReturn).toBeNull();
      await service.saveThesis(e.ctx, thesis(first.id));
      expect((await service.listTheses(e.ctx))[0]!.initialPositionSizeMinor).toBe('90071992547409931234');
      expect((await e.store.forWorkspace(e.ctx).audit.list(20)).filter((a) => a.entityType === 'investmentStrategy')).toHaveLength(2);
      await expect(service.saveThesis(e.ctx, { ...thesis(first.id), currency: 'MXN' })).rejects.toMatchObject({ code: 'CURRENCY_MISMATCH' });
    });
    it('enforces personal-only scope, authorization and explicit broker selection', async () => {
      const { e, input, service } = await setup();
      await expect(service.listStrategies({ ...e.ctx })).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(service.selectPortfolio(e.ctx, { workspaceId: e.ctx.workspaceId, accountIds: [], baseCurrency: 'USD' })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
      const other = await createTestEnv({ baseCurrency: 'USD', harness: { store: e.store, identity: e.identity } });
      await expect(service.saveStrategy(other.ctx, input)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      const debit = await e.services.accounts.createAccount(e.ctx, { name: 'Bank', type: 'DEBIT', currency: 'USD', openingBalance: '1000' });
      await expect(service.saveStrategy(e.ctx, { ...input, accountId: debit.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
      const viewer = await authorize(e.identity, { kind: 'local-device', userId: e.user.id }, e.workspace.id, { maxRole: 'VIEWER' });
      await expect(service.saveStrategy(viewer, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await e.identity.saveWorkspace({ ...e.workspace, kind: 'SHARED' });
      await expect(service.saveStrategy(e.ctx, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(service.listStrategies(e.ctx)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });
    it('round trips backup/account sync and defaults old backups without duplicates', async () => {
      const { e, input, thesis, service } = await setup();
      const strategy = await service.saveStrategy(e.ctx, input);
      const t = await service.saveThesis(e.ctx, thesis(strategy.id));
      const backup = parseBackup(serializeBackup(await e.services.backup.createBackup(e.ctx)));
      const rows = rowsFromBackup(backup, null);
      expect(rows.filter((r) => r.table === 'investmentStrategies' || r.table === 'investmentTheses').map((r) => checkAccountRow(r))).toEqual([null, null]);
      const target = await createTestEnv({ baseCurrency: 'USD', harness: await harness() });
      const rebuilt = backupFromRows(rows, { baseCurrency: 'USD', workspaceId: target.workspace.id, workspaceName: 'Personal', displayName: 'Test', exportedAt: '2026-09-16T00:00:00Z' });
      await target.services.backup.restoreBackup(target.ctx, rebuilt.backup);
      expect((await target.services.investmentIntelligence.listTheses(target.ctx))[0]!.id).toBe(t.id);
      expect((await target.services.backup.restoreBackup(target.ctx, rebuilt.backup)).totalWritten).toBe(0);
      const old = JSON.parse(serializeBackup(backup)) as { data: Record<string, unknown> };
      delete old.data.investmentStrategies; delete old.data.investmentTheses;
      expect(parseBackup(JSON.stringify(old)).data.investmentStrategies).toEqual([]);
    });
    it('persists configurable policy with backup/sync compatibility and defaults old backups', async () => {
      const { e, broker, service } = await setup();
      const raw = { accountIds: [broker.id], baseCurrency: 'USD', ...defaultRiskLimits };
      const policy = await service.saveRiskPolicy(e.ctx, raw);
      expect(policy.origin).toBe('USER_CONFIGURED');
      const backup = parseBackup(serializeBackup(await e.services.backup.createBackup(e.ctx)));
      expect(backup.data.investmentRiskPolicies[0]!.id).toBe(policy.id);
      const rows = rowsFromBackup(backup, null);
      expect(checkAccountRow(rows.find((r) => r.table === 'investmentRiskPolicies')!)).toBeNull();
      const target = await createTestEnv({ baseCurrency: 'USD', harness: await harness() });
      await target.services.backup.restoreBackup(target.ctx, backup);
      expect((await target.services.investmentIntelligence.listRiskPolicies(target.ctx))[0]!.maxSinglePositionBps).toBe(2500);
      expect((await target.services.backup.restoreBackup(target.ctx, backup)).totalWritten).toBe(0);
      const old = JSON.parse(serializeBackup(backup)) as { data: Record<string, unknown> }; delete old.data.investmentRiskPolicies;
      expect(parseBackup(JSON.stringify(old)).data.investmentRiskPolicies).toEqual([]);
    });
    it('isolates policy, enforces personal scope and rolls back edits', async () => {
      const { e, broker, service } = await setup();
      const p = await service.saveRiskPolicy(e.ctx, { accountIds: [broker.id], baseCurrency: 'USD', ...defaultRiskLimits });
      const other = await createTestEnv({ harness: { store: e.store, identity: e.identity } });
      await expect(e.store.forWorkspace(other.ctx).investmentRiskPolicies.save(p)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(e.store.atomically(async () => { await e.store.forWorkspace(e.ctx).investmentRiskPolicies.save({ ...p, maxSinglePositionBps: 5000 }); throw new Error('rollback'); })).rejects.toThrow('rollback');
      expect((await service.listRiskPolicies(e.ctx))[0]!.maxSinglePositionBps).toBe(2500);
      const viewer = await authorize(e.identity, { kind: 'local-device', userId: e.user.id }, e.workspace.id, { maxRole: 'VIEWER' });
      await expect(service.saveRiskPolicy(viewer, { accountIds: [broker.id], baseCurrency: 'USD', ...defaultRiskLimits })).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await e.identity.saveWorkspace({ ...e.workspace, kind: 'SHARED' });
      await expect(service.listRiskPolicies(e.ctx)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });
    it('rejects incomplete restored references atomically', async () => {
      const { e, input, thesis, service } = await setup();
      const strategy = await service.saveStrategy(e.ctx, input);
      await service.saveThesis(e.ctx, thesis(strategy.id));
      const backup = await e.services.backup.createBackup(e.ctx);
      const target = await createTestEnv({ baseCurrency: 'USD', harness: await harness() });
      await expect(target.services.backup.restoreBackup(target.ctx, { ...backup, data: { ...backup.data, investmentStrategies: [] } })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
      expect((await target.services.finance.snapshot(target.ctx)).accounts).toHaveLength(0);
    });

    it('imports legacy baseline without inventing history and commits immutable revisions',async()=>{
      const {e,input,thesis,service}=await setup();const strategy=await service.saveStrategy(e.ctx,input);const legacy=await service.saveThesis(e.ctx,thesis(strategy.id));
      const fabricated=thesisContentSchema.parse({summary:'Invented prior thesis',strategy:strategy.strategy,timeHorizon:strategy.timeHorizon,bullCase:legacy.bullCase,baseCase:legacy.baseCase,bearCase:legacy.bearCase,risks:[],catalysts:[],conditions:[],targets:[],lifecycleStatus:'ACTIVE',lastAcceptedAssessment:null,nextReviewAt:null});
      await expect(service.commitThesis(e.ctx,{thesisId:legacy.id,expectedHeadRevisionId:null,content:fabricated,reason:'Fake baseline'})).rejects.toMatchObject({code:'CONFLICT'});
      const first=await service.importLegacyThesis(e.ctx,legacy.id);expect(first.thesisDetails!.originalKind).toBe('LEGACY_IMPORT');expect(first.thesisDetails!.contentVersion).toBe(1);expect(first.version).not.toBe(1);
      const head=first.thesisDetails!.headRevisionId;const next=await service.commitThesis(e.ctx,{thesisId:first.id,expectedHeadRevisionId:head,content:{...first.thesisDetails!.content,summary:'Changed'},reason:'User edit'});
      const history=await service.thesisHistory(e.ctx,first.id);expect(history.map((r)=>r.revisionNumber)).toEqual([1,2]);expect(history[0]!.newContent.summary).toBe('Momentum');expect(next.thesisDetails!.originalThesis.summary).toBe('Momentum');
      await expect(service.commitThesis(e.ctx,{thesisId:first.id,expectedHeadRevisionId:head,content:next.thesisDetails!.content,reason:'Stale'})).rejects.toMatchObject({code:'CONFLICT'});
      await expect(e.store.forWorkspace(e.ctx).investmentThesisRevisions.save({...history[0]!,reason:'Overwrite'})).rejects.toMatchObject({code:'CONFLICT'});
    });
    it('allows only one concurrent edit of the same head',async()=>{
      const {e,input,thesis,service}=await setup();const strategy=await service.saveStrategy(e.ctx,input);const row=await service.importLegacyThesis(e.ctx,(await service.saveThesis(e.ctx,thesis(strategy.id))).id);
      const request={thesisId:row.id,expectedHeadRevisionId:row.thesisDetails!.headRevisionId,content:{...row.thesisDetails!.content,summary:'Concurrent'},reason:'Edit'};
      const outcomes=await Promise.allSettled([service.commitThesis(e.ctx,request),service.commitThesis(e.ctx,request)]);expect(outcomes.filter((r)=>r.status==='fulfilled')).toHaveLength(1);expect((await service.thesisHistory(e.ctx,row.id))).toHaveLength(2);
    });
    it('requires special explicit reactivation and preserves history through backup/sync',async()=>{
      const {e,input,thesis,service}=await setup();const strategy=await service.saveStrategy(e.ctx,input);const first=await service.importLegacyThesis(e.ctx,(await service.saveThesis(e.ctx,thesis(strategy.id))).id);
      const closed=await service.commitThesis(e.ctx,{thesisId:first.id,expectedHeadRevisionId:first.thesisDetails!.headRevisionId,content:{...first.thesisDetails!.content,lifecycleStatus:'CLOSED'},reason:'Close'});
      const raw={thesisId:first.id,expectedHeadRevisionId:closed.thesisDetails!.headRevisionId,content:{...closed.thesisDetails!.content,lifecycleStatus:'ACTIVE'},reason:'Reopen'};
      await expect(service.commitThesis(e.ctx,raw)).rejects.toMatchObject({code:'CONFLICT'});await expect(service.associateThesis(e.ctx,strategy.id,closed.id)).rejects.toMatchObject({code:'VALIDATION_FAILED'});
      const active=await service.commitThesis(e.ctx,{...raw,reactivate:true});await service.associateThesis(e.ctx,strategy.id,active.id);
      const backup=parseBackup(serializeBackup(await e.services.backup.createBackup(e.ctx)));expect(backup.data.investmentThesisRevisions).toHaveLength(3);expect(rowsFromBackup(backup,null).filter((r)=>r.table==='investmentThesisRevisions').map(checkAccountRow)).toEqual([null,null,null]);
      const target=await createTestEnv({baseCurrency:'USD',harness:await harness()});await target.services.backup.restoreBackup(target.ctx,backup);expect(await target.services.investmentIntelligence.thesisHistory(target.ctx,active.id)).toHaveLength(3);expect((await target.services.backup.restoreBackup(target.ctx,backup)).totalWritten).toBe(0);
    });
    it('creates a manual active thesis with independent content version',async()=>{
      const {e,input,thesis,service}=await setup();const strategy=await service.saveStrategy(e.ctx,input);const content=thesisContentSchema.parse({summary:'Manual',strategy:'SWING',timeHorizon:{value:8,unit:'WEEKS'},bullCase:'',baseCase:'',bearCase:'',catalysts:[],risks:[],conditions:[],targets:[],lifecycleStatus:'ACTIVE',lastAcceptedAssessment:null,nextReviewAt:null});
      const row=await service.createThesis(e.ctx,thesis(strategy.id),content,'Explicit creation reason');expect((await service.thesisHistory(e.ctx,row.id))[0]!.reason).toBe('Explicit creation reason');expect(row.thesisDetails!.originalKind).toBe('USER_CREATED');expect(row.thesisDetails!.contentVersion).toBe(1);expect(row.thesisDetails!.content.lastAcceptedAssessment).toBeNull();expect((await service.listStrategies(e.ctx))[0]!.effectiveThesisId).toBeNull();
    });

    it('restores head ancestry rather than timestamps and rejects incomplete immutable history',async()=>{
      const {e,input,thesis,service}=await setup();const strategy=await service.saveStrategy(e.ctx,input),first=await service.importLegacyThesis(e.ctx,(await service.saveThesis(e.ctx,thesis(strategy.id))).id);
      const initial=await e.services.backup.createBackup(e.ctx),target=await createTestEnv({baseCurrency:'USD',harness:await harness()});await target.services.backup.restoreBackup(target.ctx,initial);
      await service.commitThesis(e.ctx,{thesisId:first.id,expectedHeadRevisionId:first.thesisDetails!.headRevisionId,content:{...first.thesisDetails!.content,summary:'Same timestamp next head'},reason:'Evidence updated'});
      const next=await e.services.backup.createBackup(e.ctx);await target.services.backup.restoreBackup(target.ctx,next);expect((await target.services.investmentIntelligence.listTheses(target.ctx))[0]!.thesisDetails!.contentVersion).toBe(2);
      await target.services.backup.restoreBackup(target.ctx,initial);expect((await target.services.investmentIntelligence.listTheses(target.ctx))[0]!.thesisDetails!.contentVersion).toBe(2);
      const blank=await createTestEnv({baseCurrency:'USD',harness:await harness()});await expect(blank.services.backup.restoreBackup(blank.ctx,{...next,data:{...next.data,investmentThesisRevisions:next.data.investmentThesisRevisions.slice(1)}})).rejects.toMatchObject({code:'CONFLICT'});expect((await blank.services.finance.snapshot(blank.ctx)).accounts).toHaveLength(0);
    });
    it('recovers SavedOpportunity through backup/sync without financial side effects',async()=>{
      const {e,input,service}=await setup();
      const before=await e.services.investments.listTransactions(e.ctx);
      const row=await service.saveOpportunity(e.ctx,{assetId:input.assetId,category:'GROWTH',state:'WATCHING',snoozedUntil:null,sourceRunId:null,sourceOpportunityId:null,note:'Manual research'});
      for(const state of ['DISMISSED','SNOOZED','IRRELEVANT','SAVED','WATCHING'] as const)await service.saveOpportunity(e.ctx,{assetId:input.assetId,category:'GROWTH',state,snoozedUntil:state==='SNOOZED'?'2026-11-01T00:00:00Z':null,sourceRunId:null,sourceOpportunityId:null,note:'Manual research'});
      const backup=parseBackup(serializeBackup(await e.services.backup.createBackup(e.ctx))),rows=rowsFromBackup(backup,null);
      expect(rows.filter(r=>r.table==='savedOpportunities').map(checkAccountRow)).toEqual([null]);
      expect(backupFromRows(rows,{baseCurrency:'USD',workspaceId:e.workspace.id,workspaceName:'Personal',displayName:'Test',exportedAt:'2026-10-08T12:00:00Z'}).backup.data.savedOpportunities).toHaveLength(1);
      const target=await createTestEnv({baseCurrency:'USD',harness:await harness()});await target.services.backup.restoreBackup(target.ctx,backup);
      expect((await target.services.investmentIntelligence.listSavedOpportunities(target.ctx))[0]).toMatchObject({id:row.id,state:'WATCHING',note:'Manual research'});
      expect((await target.services.backup.restoreBackup(target.ctx,backup)).totalWritten).toBe(0);
      const legacy=JSON.parse(serializeBackup(backup));delete legacy.data.savedOpportunities;expect(parseBackup(JSON.stringify(legacy)).data.savedOpportunities).toEqual([]);
      const blank=await createTestEnv({baseCurrency:'USD',harness:await harness()});
      await expect(blank.services.backup.restoreBackup(blank.ctx,{...backup,data:{...backup.data,assets:[]}})).rejects.toMatchObject({code:'VALIDATION_FAILED'});
      expect((await blank.services.finance.snapshot(blank.ctx)).accounts).toHaveLength(0);
      expect(await e.services.investments.listTransactions(e.ctx)).toEqual(before);expect(await service.listStrategies(e.ctx)).toEqual([]);expect(await service.listTheses(e.ctx)).toEqual([]);
    });
    it('isolates SavedOpportunity and rolls back state updates atomically',async()=>{
      const {e,input,service}=await setup();const row=await service.saveOpportunity(e.ctx,{assetId:input.assetId,category:'VALUE',state:'SAVED',snoozedUntil:null,sourceRunId:null,sourceOpportunityId:null,note:''});
      const other=await createTestEnv({baseCurrency:'USD',harness:{store:e.store,identity:e.identity}});
      expect(await other.services.investmentIntelligence.listSavedOpportunities(other.ctx)).toEqual([]);
      await expect(service.saveOpportunity(other.ctx,{assetId:row.assetId,category:row.category,state:'WATCHING',snoozedUntil:null,sourceRunId:null,sourceOpportunityId:null,note:''})).rejects.toMatchObject({code:'NOT_FOUND'});
      await expect(e.store.forWorkspace(other.ctx).savedOpportunities.save(row)).rejects.toMatchObject({code:'FORBIDDEN'});
      await expect(e.store.forWorkspace(e.ctx).savedOpportunities.save({...row,category:'THEMATIC'})).rejects.toMatchObject({code:'CONFLICT'});
      const viewer=await authorize(e.identity,{kind:'local-device',userId:e.user.id},e.workspace.id,{maxRole:'VIEWER'});
      const {assetId,category,snoozedUntil,sourceRunId,sourceOpportunityId,note}=row;
      await expect(service.saveOpportunity(viewer,{assetId,category,snoozedUntil,sourceRunId,sourceOpportunityId,note,state:'WATCHING'})).rejects.toMatchObject({code:'FORBIDDEN'});
      await expect(e.store.atomically(async()=>{await e.store.forWorkspace(e.ctx).savedOpportunities.save({...row,state:'DISMISSED'});throw new Error('rollback');})).rejects.toThrow('rollback');
      expect((await service.listSavedOpportunities(e.ctx))[0]!.state).toBe('SAVED');
      await e.identity.saveWorkspace({...e.workspace,kind:'SHARED'});await expect(service.listSavedOpportunities(e.ctx)).rejects.toMatchObject({code:'FORBIDDEN'});
    });
    it('rejects cross-workspace writes and rolls back new tables', async () => {
      const { e, input, service } = await setup();
      const row = await service.saveStrategy(e.ctx, input);
      const other = await createTestEnv({ baseCurrency: 'USD', harness: { store: e.store, identity: e.identity } });
      await expect(e.store.forWorkspace(other.ctx).investmentStrategies.save(row)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(e.store.atomically(async () => {
        await e.store.forWorkspace(e.ctx).investmentStrategies.save({ ...row, riskLevel: 'HIGH' });
        throw new Error('rollback');
      })).rejects.toThrow('rollback');
      expect((await service.listStrategies(e.ctx))[0]!.riskLevel).toBe('MODERATE');
    });
  });
}
