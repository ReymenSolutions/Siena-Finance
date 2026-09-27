import { describe, expect, it } from 'vitest';
import { detectMapping, parseCsv, parseStatementAmount, parseStatementDate, readStatement } from '../src';
import { createTestEnv } from '../src/testing/env';
import { authorize } from '../src';

const BBVA = [
  'Cuenta: ****1234',
  'Periodo: 01/09/2026 - 30/09/2026',
  '',
  'Fecha,Descripción,Cargo,Abono,Saldo',
  '01/09/2026,"COMPRA OXXO INSURGENTES 1234",85.50,,19914.50',
  '02/09/2026,SPEI RECIBIDO NOMINA,,"16,000.00","35,914.50"',
  '03/09/2026,UBER *TRIP HELP.UBER.COM,120.00,,35794.50',
  '03/09/2026,UBER *TRIP HELP.UBER.COM,120.00,,35674.50',
  '15/09/2026,STARBUCKS STORE 12451,95.00,,35579.50',
  'Total,,420.50,16000.00,',
].join('\r\n');

describe('lectura de estados de cuenta CSV', () => {
  it('parses quoted fields, detects the header and debit/credit columns', () => {
    const rows = parseCsv(BBVA);
    const m = detectMapping(rows)!;
    expect(m).toMatchObject({ headerRow: 2, date: 0, description: 1, amount: null, debit: 2, credit: 3, dateOrder: 'DMY', decimalComma: false });
    const r = readStatement(rows, m, 'MXN');
    expect(r.problems).toEqual([]);
    expect(r.rows.map((x) => [x.date, x.amountMinor])).toEqual([
      ['2026-09-01', -8550n],
      ['2026-09-02', 1_600_000n],
      ['2026-09-03', -12_000n],
      ['2026-09-03', -12_000n],
      ['2026-09-15', -9500n],
    ]);
    expect(r.rows[0]!.description).toBe('COMPRA OXXO INSURGENTES 1234');
  });

  it('semicolons, decimal comma and a single signed amount column', () => {
    const rows = parseCsv('Fecha operación;Concepto;Importe\n2026-09-05;Amazon;-1.299,00\n2026-09-06;Devolución;250,00\n');
    const m = detectMapping(rows)!;
    expect(m).toMatchObject({ amount: 2, dateOrder: 'YMD', decimalComma: true });
    expect(readStatement(rows, m, 'MXN').rows.map((x) => x.amountMinor)).toEqual([-129_900n, 25_000n]);
    // A credit card export where purchases are positive.
    expect(readStatement(rows, { ...m, positiveIsExpense: true }, 'MXN').rows.map((x) => x.amountMinor)).toEqual([129_900n, -25_000n]);
  });

  it('dates and amounts in the usual bank formats', () => {
    expect(parseStatementDate('15/09/2026', 'DMY')).toBe('2026-09-15');
    expect(parseStatementDate('09/15/2026', 'MDY')).toBe('2026-09-15');
    expect(parseStatementDate('15-09-26', 'DMY')).toBe('2026-09-15');
    expect(parseStatementDate('15/SEP/2026', 'DMY')).toBe('2026-09-15');
    expect(parseStatementDate('15 ene 2026', 'DMY')).toBe('2026-01-15');
    expect(parseStatementDate('2026-09-15 14:30:00', 'YMD')).toBe('2026-09-15');
    expect(parseStatementDate('31/02/2026', 'DMY')).toBeNull();
    expect(parseStatementDate('Total', 'DMY')).toBeNull();
    expect(parseStatementAmount('$1,234.56', 'MXN', false)).toBe(123_456n);
    expect(parseStatementAmount('(1,234.56)', 'MXN', false)).toBe(-123_456n);
    expect(parseStatementAmount('500.00-', 'MXN', false)).toBe(-50_000n);
    expect(parseStatementAmount('1.234,5', 'MXN', true)).toBe(123_450n);
    expect(parseStatementAmount('10.005', 'MXN', false)).toBe(1001n);
    expect(parseStatementAmount('', 'MXN', false)).toBeNull();
    expect(parseStatementAmount('abc', 'MXN', false)).toBeNull();
  });

  it('reports unreadable dates instead of dropping them silently', () => {
    const rows = parseCsv('Fecha,Concepto,Monto\n2026/13/45,X,-10\n01/09/2026,Y,-20\n');
    const r = readStatement(rows, detectMapping(rows)!, 'MXN');
    expect(r.rows).toHaveLength(1);
    expect(r.problems).toEqual([{ line: 2, message: 'Fecha no reconocida: «2026/13/45»' }]);
  });
});

describe('importar estado de cuenta', () => {
  async function env() {
    const e = await createTestEnv({ now: '2026-10-01T18:00:00.000Z' });
    await e.services.categories.seedDefaults(e.ctx);
    const bank = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '20000' });
    const rows = parseCsv(BBVA);
    const statement = readStatement(rows, detectMapping(rows)!, 'MXN').rows;
    return { ...e, bank, statement };
  }

  it('previews categories and duplicates, imports once, and a second import finds everything', async () => {
    const e = await env();
    const cats = await e.services.categories.listCategories(e.ctx);
    const groceries = cats.find((c) => c.kind === 'EXPENSE' && c.name === 'Supermercado')!;
    await e.services.imports.saveMerchantRule(e.ctx, { merchant: 'OXXO', categoryId: groceries.id });
    // The Starbucks coffee was already registered by hand the day before.
    await e.services.transactions.recordExpense(e.ctx, { accountId: e.bank.id, amount: '95', occurredOn: '2026-09-14', merchantName: 'Starbucks' });

    const preview = await e.services.statements.preview(e.ctx, e.bank.id, e.statement);
    expect(preview.map((p) => p.status)).toEqual(['NEW', 'NEW', 'NEW', 'NEW', 'DUPLICATE']);
    expect(preview[0]!.categoryId).toBe(groceries.id);
    expect(preview[0]!.categorySource).toBe('USER_RULE');
    expect(preview[2]!.id).not.toBe(preview[3]!.id); // two identical Uber rides are two movements
    expect(preview[4]!.duplicateOf?.merchantName).toBe('Starbucks');

    const keep = preview.filter((p) => p.status === 'NEW');
    expect(await e.services.statements.commit(e.ctx, e.bank.id, keep)).toEqual({ created: 4, skipped: 0 });
    const txs = await e.services.transactions.listTransactions(e.ctx);
    const oxxo = txs.find((t) => t.id === preview[0]!.id)!;
    expect(oxxo).toMatchObject({ type: 'EXPENSE', amountMinor: 8550n, source: 'IMPORT', categoryId: groceries.id, occurredOn: '2026-09-01' });
    expect(oxxo.note).toContain('COMPRA OXXO INSURGENTES 1234');
    expect(txs.find((t) => t.id === preview[1]!.id)).toMatchObject({ type: 'INCOME', amountMinor: 1_600_000n });

    // Same file again: every row is recognised.
    const again = await e.services.statements.preview(e.ctx, e.bank.id, e.statement);
    expect(again.map((p) => p.status)).toEqual(['IMPORTED', 'IMPORTED', 'IMPORTED', 'IMPORTED', 'DUPLICATE']);
    expect(await e.services.statements.commit(e.ctx, e.bank.id, again.slice(0, 4))).toEqual({ created: 0, skipped: 4 });
    // Balance: 20,000 − 85.50 + 16,000 − 240 − 95 (by hand) = 35,579.50, like the bank says.
    const snap = await e.services.finance.snapshot(e.ctx);
    expect(e.services.finance.valuations(snap).find((v) => v.account.id === e.bank.id)!.cashMinor).toBe(3_557_950n);
  });

  it('a deleted imported movement is not brought back', async () => {
    const e = await env();
    const preview = await e.services.statements.preview(e.ctx, e.bank.id, e.statement);
    await e.services.statements.commit(e.ctx, e.bank.id, preview);
    await e.services.transactions.deleteTransaction(e.ctx, preview[0]!.id);
    const again = await e.services.statements.preview(e.ctx, e.bank.id, e.statement);
    expect(again[0]!.status).toBe('IMPORTED');
  });

  it('viewers can preview but not import', async () => {
    const e = await env();
    const viewer = await authorize(e.identity, { kind: 'local-device', userId: e.user.id }, e.workspace.id, { maxRole: 'VIEWER' });
    const preview = await e.services.statements.preview(viewer, e.bank.id, e.statement);
    await expect(e.services.statements.commit(viewer, e.bank.id, preview)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
