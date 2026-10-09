import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { workspaceToXlsx } from '../src/export/workbook';

describe('workspaceToXlsx', () => {
  it('builds Resumen, Movimientos, Cuentas and Operaciones for an empty workspace', () => {
    const snapshot = { fx: {}, accounts: [], categories: [], tags: [], transactions: [], investmentTransactions: [], assets: [], snapshots: [], rules: [], merchantRules: [], budgets: [], settings: null, positions: new Map() };
    const files = unzipSync(workspaceToXlsx({ snapshot: snapshot as never, baseCurrency: 'MXN', today: '2026-10-09', workspaceName: 'Personal', displayName: 'Ana', periodLabel: 'Todo el historial' }));
    const book = strFromU8(files['xl/workbook.xml']!);
    for (const name of ['Resumen', 'Movimientos', 'Cuentas', 'Operaciones']) expect(book).toContain(`name="${name}"`);
    expect(book).not.toContain('Posiciones');
    expect(strFromU8(files['xl/worksheets/sheet1.xml']!)).toContain('Siena Finance');
  });
});

describe('workspaceToXlsx with data', () => {
  it('counts a same-currency paycheck without a stored base amount and lists it per account', async () => {
    const { createTestEnv } = await import('../src/testing/env');
    const e = await createTestEnv({ now: '2026-10-05T18:00:00.000Z' });
    const payroll = await e.services.accounts.createAccount(e.ctx, { name: 'Nómina Banorte', type: 'DEBIT', currency: 'MXN', openingBalance: '0' });
    await e.services.transactions.recordIncome(e.ctx, { accountId: payroll.id, amount: '15000', occurredOn: '2026-10-01' });
    const snapshot = await e.services.finance.snapshot(e.ctx);
    // Simulate an older row saved without its base amount.
    const txs = snapshot.transactions.map((t) => ({ ...t, baseAmountMinor: null }));
    const files = unzipSync(workspaceToXlsx({ snapshot: { ...snapshot, transactions: txs }, baseCurrency: 'MXN', today: '2026-10-09', workspaceName: 'P', displayName: 'A', periodLabel: 'Todo' }));
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('Nómina Banorte');
    expect(txs.length).toBeGreaterThan(0);
    expect(sheet).toContain('<v>15000</v>');
  });
});

describe('Por cuenta', () => {
  it('separates income from transfers and adjustments', async () => {
    const { createTestEnv } = await import('../src/testing/env');
    const e = await createTestEnv({ now: '2026-10-05T18:00:00.000Z' });
    const a = await e.services.accounts.createAccount(e.ctx, { name: 'Nómina X', type: 'DEBIT', currency: 'MXN', openingBalance: '0' });
    const b = await e.services.accounts.createAccount(e.ctx, { name: 'Ahorro Y', type: 'SAVINGS', currency: 'MXN', openingBalance: '1000' });
    await e.services.transactions.recordIncome(e.ctx, { accountId: a.id, amount: '16000', occurredOn: '2026-10-01' });
    await e.services.transactions.recordTransfer(e.ctx, { fromAccountId: b.id, toAccountId: a.id, amount: '500', occurredOn: '2026-10-02' });
    const files = unzipSync(workspaceToXlsx({ snapshot: await e.services.finance.snapshot(e.ctx), baseCurrency: 'MXN', today: '2026-10-09', workspaceName: 'P', displayName: 'A', periodLabel: 'Todo' }));
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('<v>16000</v>');
    expect(sheet).toContain('<v>500</v>');
    expect(sheet).toContain('Otras entradas');
  });
});
