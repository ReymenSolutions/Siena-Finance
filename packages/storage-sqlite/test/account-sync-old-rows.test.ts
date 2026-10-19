import { backupFromRows, rowsFromBackup, toWire } from '@siena/domain';
import { createTestEnv } from '@siena/domain/testing';
import { describe, expect, it } from 'vitest';
import { migrate, SqliteStore } from '../src';
import { openNodeSqlite } from '../src/node-driver';

async function env() {
  const db = openNodeSqlite();
  migrate(db);
  const store = new SqliteStore(db);
  return createTestEnv({ harness: { store, identity: store }, baseCurrency: 'MXN' });
}

describe('descarga de la cuenta con filas guardadas por versiones anteriores', () => {
  it('fills the fields added later instead of failing with «NOT NULL constraint failed: accounts.lend_periods_charged»', async () => {
    const source = await env();
    const payroll = await source.services.accounts.createAccount(source.ctx, { name: 'Nómina', type: 'DEBIT', currency: 'MXN', openingBalance: '1000' });
    await source.services.shortcutIntegrations.connect(source.ctx, { name: 'Apple Pay', accountId: payroll.id });
    await source.services.recurring.createRule(source.ctx, { name: 'Netflix', type: 'EXPENSE', amount: '299', accountId: payroll.id, frequency: 'MONTHLY', startOn: '2026-10-20' });
    await source.services.budgets.createBudget(source.ctx, { name: 'Global', scope: 'GLOBAL', amount: '5000', period: 'MONTHLY', startsOn: '2026-10-16' });
    const backup = await source.services.backup.createBackup(source.ctx);
    // What an older device had sent: no loan-interest, goal, quick-account, contingency or watchlist fields.
    const old = rowsFromBackup(backup, null).map((r) => {
      const row = { ...(toWire(r.row) as Record<string, unknown>) };
      if (r.table === 'accounts') for (const k of ['lendRateBps', 'lendPeriod', 'lendStartOn', 'lendPeriodsCharged', 'lendInterestMinor', 'goalAccountIds', 'interestVat']) delete row[k];
      if (r.table === 'settings') for (const k of ['quickAccounts', 'contingencyPlans', 'watchlist', 'budgetPlan']) delete row[k];
      if (r.table === 'recurringRules') delete row.autoPost;
      if (r.table === 'shortcutIntegrations') delete row.autoRegister;
      if (r.table === 'recurringRules') for (const k of ['installmentMonths', 'installmentTotalMinor']) delete row[k];
      if (r.table === 'budgets') for (const k of ['startsOn', 'closedOn', 'recurring']) delete row[k];
      return { ...r, row };
    });
    const target = await env();
    const { backup: rebuilt } = backupFromRows(old, { baseCurrency: 'MXN', workspaceId: target.ctx.workspaceId, workspaceName: 'Personal', displayName: 'Yo', exportedAt: new Date().toISOString() });
    await expect(target.services.backup.restoreBackup(target.ctx, rebuilt)).resolves.toBeDefined();
    const accounts = await target.services.accounts.listAccounts(target.ctx);
    expect(accounts.find((a) => a.name === 'Nómina')).toMatchObject({ lendPeriodsCharged: 0, goalAccountIds: [], interestVat: false });
    expect((await target.services.shortcutIntegrations.list(target.ctx))[0]).toMatchObject({ autoRegister: false });
    expect((await target.services.recurring.listRules(target.ctx))[0]).toMatchObject({ installmentMonths: null, installmentTotalMinor: null });
    expect((await target.services.budgets.listBudgets(target.ctx))[0]).toMatchObject({ startsOn: null, closedOn: null, recurring: null });
    expect((await target.services.settings.getSettings(target.ctx)).watchlist).toEqual([]);
  });
});
