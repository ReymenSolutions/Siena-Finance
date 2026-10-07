import { describe, expect, it } from 'vitest';
import { authorize } from '../access/authorize';
import type { IdentityRepository } from '../identity/model';
import type { LedgerStore } from '../ledger/repositories';
import { backupFromRows, checkAccountRow, rowsFromBackup } from '../sync/account-rows';
import { parseBackup, serializeBackup } from '../backup/format';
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
    it('upserts a position strategy, audits and preserves exact thesis money', async () => {
      const { e, input, thesis, service } = await setup();
      const first = await service.saveStrategy(e.ctx, input);
      e.clock.set('2026-09-16T18:00:00Z');
      const changed = await service.saveStrategy(e.ctx, { ...input, riskLevel: 'HIGH' });
      expect(changed.id).toBe(first.id); expect(changed.version).toBe(2);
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
    it('rejects incomplete restored references atomically', async () => {
      const { e, input, thesis, service } = await setup();
      const strategy = await service.saveStrategy(e.ctx, input);
      await service.saveThesis(e.ctx, thesis(strategy.id));
      const backup = await e.services.backup.createBackup(e.ctx);
      const target = await createTestEnv({ baseCurrency: 'USD', harness: await harness() });
      await expect(target.services.backup.restoreBackup(target.ctx, { ...backup, data: { ...backup.data, investmentStrategies: [] } })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
      expect((await target.services.finance.snapshot(target.ctx)).accounts).toHaveLength(0);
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
