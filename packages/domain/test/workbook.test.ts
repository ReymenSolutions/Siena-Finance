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
