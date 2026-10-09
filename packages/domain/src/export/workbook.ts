import type { WorkspaceSnapshot } from '../engine/finance-service';
import { balanceDelta, calculateAccountBalance } from '../engine/balances';
import { currentPrice, valuePosition } from '../investments/engine';
import type { Transaction } from '../ledger/model';
import { ACCOUNT_TYPE_LABELS, TRANSACTION_SOURCE_LABELS } from '../ledger/model';
import { formatFixed8 } from '../shared/decimal';
import { formatMinor } from '../shared/money';
import type { XlsxCell, XlsxSheet } from './xlsx';
import { buildXlsx } from './xlsx';

const TYPE_LABELS: Record<Transaction['type'], string> = { EXPENSE: 'Gasto', INCOME: 'Ingreso', TRANSFER: 'Transferencia', REFUND: 'Reembolso', ADJUSTMENT: 'Ajuste' };
const INVEST_LABELS: Record<string, string> = {
  BUY: 'Compra', SELL: 'Venta', DIVIDEND: 'Dividendo', FEE: 'Comisión', DEPOSIT: 'Depósito', WITHDRAWAL: 'Retiro', INTEREST: 'Interés',
  STOCK_SPLIT: 'Split', REVERSE_SPLIT: 'Split inverso',
};
const LIME = 'FFB8F23A';
const GREEN = 'FF2E7D32';
const BLUE = 'FF2A78D6';
const ORANGE = 'FFEB6834';
const GRAY = 'FF6B7378';

const money = (minor: bigint | null, currency: string): number | null => (minor === null ? null : Number(formatMinor(minor, currency)));
/** Excel's day number for a `YYYY-MM-DD` date, so the column sorts and filters as dates. */
const serial = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000) + 25569;
const cell = (v: XlsxCell['v'], s: XlsxCell['s'] = 'text'): XlsxCell => ({ v, s });
const header = (...labels: string[]): XlsxCell[] => labels.map((l) => cell(l, 'header'));

export interface WorkbookOptions {
  readonly snapshot: WorkspaceSnapshot;
  readonly baseCurrency: string;
  readonly today: string;
  /** Movements/operations on or after this day; undefined = everything. */
  readonly from?: string;
  /** Empty = all accounts. */
  readonly accountIds?: readonly string[];
  readonly workspaceName: string;
  readonly displayName: string;
  readonly periodLabel: string;
}

/** The Excel export: Resumen, Movimientos, Cuentas, Posiciones and Operaciones, styled with Siena's colours. */
export function workspaceToXlsx(o: WorkbookOptions): Uint8Array {
  const s = o.snapshot;
  const accountIds = new Set(o.accountIds ?? []);
  const inScope = (id: string) => accountIds.size === 0 || accountIds.has(id);
  const accounts = new Map(s.accounts.map((a) => [a.id as string, a]));
  const categories = new Map(s.categories.map((c) => [c.id as string, c]));
  const tags = new Map(s.tags.map((t) => [t.id as string, t.name]));
  const assets = new Map(s.assets.map((a) => [a.id as string, a]));
  const txs = s.transactions
    .filter((t) => t.deletedAt === null && (!o.from || t.occurredOn >= o.from) && (inScope(t.accountId) || (t.destinationAccountId !== null && inScope(t.destinationAccountId))))
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const ops = s.investmentTransactions.filter((t) => t.deletedAt === null && (!o.from || t.occurredOn >= o.from) && inScope(t.accountId)).sort((a, b) => b.occurredOn.localeCompare(a.occurredOn));

  // ── Resumen ──
  let income = 0n;
  let expense = 0n;
  const byCategory = new Map<string, bigint>();
  let unconverted = 0;
  for (const t of txs) {
    // Same-currency movements count at face value even when no base amount was stored; foreign ones need their rate.
    const amount = t.baseAmountMinor ?? (t.currency === o.baseCurrency ? t.amountMinor : null);
    if (t.type !== 'INCOME' && t.type !== 'EXPENSE') continue;
    if (amount === null) {
      unconverted++;
      continue;
    }
    if (t.type === 'INCOME') income += amount;
    else {
      expense += amount;
      const cat = t.categoryId ? categories.get(t.categoryId) : undefined;
      const top = cat?.parentId ? categories.get(cat.parentId) ?? cat : cat;
      const name = top?.name ?? 'Sin categoría';
      byCategory.set(name, (byCategory.get(name) ?? 0n) + amount);
    }
  }
  const base = o.baseCurrency;
  // Per account, in the account's own currency: what came in, what went out and what it holds now.
  const flow = new Map<string, { income: bigint; otherIn: bigint; expense: bigint; otherOut: bigint }>();
  for (const t of txs) {
    for (const id of new Set([t.accountId as string, ...(t.destinationAccountId ? [t.destinationAccountId as string] : [])])) {
      if (!accounts.has(id)) continue;
      const delta = balanceDelta(t, id as never);
      if (delta === 0n) continue;
      const f = flow.get(id) ?? { income: 0n, otherIn: 0n, expense: 0n, otherOut: 0n };
      if (t.type === 'INCOME') f.income += delta;
      else if (t.type === 'EXPENSE') f.expense -= delta;
      else if (delta > 0n) f.otherIn += delta;
      else f.otherOut -= delta;
      flow.set(id, f);
    }
  }
  const liveAccounts = s.accounts.filter((a) => a.deletedAt === null && a.archivedAt === null && inScope(a.id));
  const balances = liveAccounts.map((a) => ({ a, balance: calculateAccountBalance(a, s.transactions.filter((t) => t.deletedAt === null), s.investmentTransactions.filter((t) => t.deletedAt === null)) }));
  const totalsByCurrency = new Map<string, bigint>();
  for (const { a, balance } of balances) totalsByCurrency.set(a.currency, (totalsByCurrency.get(a.currency) ?? 0n) + balance);

  const summary: XlsxSheet = {
    name: 'Resumen',
    widths: [34, 18, 18, 18, 18, 10, 18],
    grid: false,
    tab: LIME,
    landscape: false,
    merges: ['A1:G1', 'A2:G2'],
    rows: [
      [cell('Siena Finance', 'title')],
      [cell(`${o.workspaceName}${o.displayName ? ` · ${o.displayName}` : ''} · Generado el ${o.today} · Periodo: ${o.periodLabel}`, 'subtitle')],
      [],
      [cell('Flujo del periodo', 'section'), cell(null, 'section'), cell(null, 'section')],
      [cell(`Ingresos (${base})`, 'label'), cell(money(income, base), 'money')],
      [cell(`Gastos (${base})`, 'label'), cell(money(expense, base), 'money')],
      [cell('Flujo neto', 'totalLabel'), cell(money(income - expense, base), 'total')],
      [cell(`${txs.length} movimientos · ${ops.length} operaciones de inversión`, 'note')],
      ...(unconverted > 0 ? [[cell(`${unconverted} movimientos en otra moneda sin tipo de cambio no están sumados arriba (sí aparecen en Movimientos).`, 'note')]] : []),
      [],
      [cell('Por cuenta', 'section'), ...Array.from({ length: 6 }, () => cell(null, 'section'))],
      [cell('Cuenta', 'header'), cell('Ingresos', 'header'), cell('Otras entradas', 'header'), cell('Gastos', 'header'), cell('Otras salidas', 'header'), cell('Moneda', 'header'), cell('Saldo actual', 'header')],
      ...balances.map(({ a, balance }) => {
        const f = flow.get(a.id);
        return [cell(a.name), cell(money(f?.income ?? 0n, a.currency), 'money'), cell(money(f?.otherIn ?? 0n, a.currency), 'money'), cell(money(f?.expense ?? 0n, a.currency), 'money'), cell(money(f?.otherOut ?? 0n, a.currency), 'money'), cell(a.currency), cell(money(balance, a.currency), 'money')];
      }),
      [cell('«Otras entradas/salidas»: transferencias, ajustes de saldo y reembolsos. Solo se cuentan movimientos dentro del periodo elegido.', 'note')],
      [],
      [cell('Saldos por moneda', 'section'), cell(null, 'section'), cell(null, 'section')],
      ...[...totalsByCurrency].map(([c, v]) => [cell(`Total en ${c}`, 'label'), cell(money(v, c), 'money'), cell(c, 'text')]),
      [],
      [cell('Gasto por categoría', 'section'), cell(null, 'section'), cell(null, 'section')],
      [cell('Categoría', 'header'), cell(`Monto (${base})`, 'header'), cell('% del gasto', 'header')],
      ...[...byCategory].sort((a, b) => (a[1] < b[1] ? 1 : -1)).map(([name, v]) => [cell(name), cell(money(v, base), 'money'), cell(expense > 0n ? Number(v) / Number(expense) : 0, 'percent')]),
      [],
      [cell('Hojas: Movimientos · Cuentas · Posiciones · Operaciones. Los gastos y saldos negativos aparecen en rojo.', 'note')],
    ],
  };

  // ── Movimientos ──
  const movements: XlsxSheet = {
    name: 'Movimientos',
    widths: [12, 8, 14, 14, 8, 14, 20, 20, 20, 20, 22, 22, 36, 14],
    freeze: { rows: 4, cols: 0 },
    filterRow: 3,
    tab: BLUE,
    merges: ['A1:N1'],
    rows: [
      [cell('Movimientos', 'title')],
      [cell(`${o.periodLabel} · ${txs.length} registros · montos con signo desde la cuenta de origen`, 'subtitle')],
      [],
      header('Fecha', 'Hora', 'Tipo', 'Monto', 'Moneda', `Monto (${base})`, 'Cuenta', 'Cuenta destino', 'Categoría', 'Subcategoría', 'Comercio', 'Etiquetas', 'Notas', 'Origen'),
      ...txs.map((t) => {
        const sign = t.type === 'EXPENSE' || t.type === 'TRANSFER' || (t.type === 'ADJUSTMENT' && t.adjustmentDirection === 'DECREASE') ? -1 : 1;
        const cat = t.categoryId ? categories.get(t.categoryId) : undefined;
        const parent = cat?.parentId ? categories.get(cat.parentId) : undefined;
        const amount = money(t.amountMinor, t.currency);
        const baseAmount = money(t.baseAmountMinor, base);
        return [
          cell(serial(t.occurredOn), 'date'),
          cell(t.occurredAt.slice(11, 16), 'text'),
          cell(TYPE_LABELS[t.type]),
          cell(amount === null ? null : sign * amount, 'money'),
          cell(t.currency),
          cell(baseAmount === null ? null : sign * baseAmount, 'money'),
          cell(accounts.get(t.accountId)?.name ?? ''),
          cell(t.destinationAccountId ? accounts.get(t.destinationAccountId)?.name ?? '' : ''),
          cell(parent ? parent.name : cat?.name ?? ''),
          cell(parent ? cat?.name ?? '' : ''),
          cell(t.merchantName ?? ''),
          cell(t.tagIds.map((id) => `#${tags.get(id) ?? ''}`).join(' ')),
          cell(t.note ?? '', 'wrap'),
          cell(TRANSACTION_SOURCE_LABELS[t.source]),
        ];
      }),
    ],
  };

  // ── Cuentas ──
  const accountsSheet: XlsxSheet = {
    name: 'Cuentas',
    widths: [26, 22, 22, 9, 16, 16, 14, 12, 12],
    freeze: { rows: 4 },
    filterRow: 3,
    tab: GREEN,
    merges: ['A1:I1'],
    rows: [
      [cell('Cuentas', 'title')],
      [cell(`Saldos al ${o.today}. Las tarjetas de crédito muestran lo que debes en negativo.`, 'subtitle')],
      [],
      header('Cuenta', 'Tipo', 'Institución', 'Moneda', 'Saldo', 'Límite de crédito', 'En Balance disponible', 'Día de corte', 'Día límite de pago'),
      ...balances.map(({ a, balance }) => [
        cell(a.name),
        cell(ACCOUNT_TYPE_LABELS[a.type]),
        cell(a.institution ?? ''),
        cell(a.currency),
        cell(money(balance, a.currency), 'money'),
        cell(money(a.creditLimitMinor, a.currency), 'money'),
        cell(a.includeInLiquidity ? 'Sí' : 'No'),
        cell(a.statementDay),
        cell(a.paymentDueDay),
      ]),
    ],
  };

  // ── Posiciones ──
  const positions = [...s.positions.values()].filter((p) => inScope(p.accountId) && p.quantity !== 0n);
  const positionRows = positions.map((p) => {
    const asset = assets.get(p.assetId);
    const v = valuePosition(p, currentPrice(p, s.snapshots));
    return [
      cell(asset?.symbol ?? ''),
      cell(asset?.name ?? ''),
      cell(accounts.get(p.accountId)?.name ?? ''),
      cell(Number(formatFixed8(p.quantity)), 'qty'),
      cell(Number(formatFixed8(v.averageCost)), 'qty'),
      cell(v.price ? Number(formatFixed8(v.price.unitPrice)) : null, 'qty'),
      cell(p.currency),
      cell(money(p.costBasisMinor, p.currency), 'money'),
      cell(money(v.marketValueMinor, p.currency), 'money'),
      cell(money(v.unrealizedGainMinor, p.currency), 'money'),
      cell(v.unrealizedRatio, 'percent'),
      cell(money(p.realizedGainMinor, p.currency), 'money'),
      cell(money(p.dividendsMinor, p.currency), 'money'),
    ];
  });
  const positionsSheet: XlsxSheet = {
    name: 'Posiciones',
    widths: [10, 28, 22, 14, 14, 14, 8, 16, 16, 16, 12, 16, 14],
    freeze: { rows: 4 },
    filterRow: 3,
    tab: ORANGE,
    merges: ['A1:M1'],
    rows: [
      [cell('Posiciones de inversión', 'title')],
      [cell(`Valuadas al último precio conocido (${o.today}). Rendimiento no realizado = valor − capital.`, 'subtitle')],
      [],
      header('Símbolo', 'Activo', 'Cuenta', 'Cantidad', 'Costo promedio', 'Precio actual', 'Moneda', 'Capital', 'Valor de mercado', 'No realizado', '% no realizado', 'Realizado', 'Dividendos'),
      ...positionRows,
    ],
  };

  // ── Operaciones ──
  const operations: XlsxSheet = {
    name: 'Operaciones',
    widths: [12, 14, 10, 14, 14, 16, 16, 8, 22, 10, 30],
    freeze: { rows: 4 },
    filterRow: 3,
    tab: GRAY,
    merges: ['A1:K1'],
    rows: [
      [cell('Operaciones de inversión', 'title')],
      [cell(`${o.periodLabel} · ${ops.length} registros`, 'subtitle')],
      [],
      header('Fecha', 'Tipo', 'Activo', 'Cantidad', 'Precio', 'Monto bruto', 'Comisiones', 'Moneda', 'Cuenta', 'Split', 'Notas'),
      ...ops.map((t) => [
        cell(serial(t.occurredOn), 'date'),
        cell(INVEST_LABELS[t.type] ?? t.type),
        cell(t.assetId ? assets.get(t.assetId)?.symbol ?? '' : ''),
        cell(t.quantity === null ? null : Number(formatFixed8(t.quantity)), 'qty'),
        cell(t.unitPrice === null ? null : Number(formatFixed8(t.unitPrice)), 'qty'),
        cell(money(t.grossAmountMinor, t.currency), 'money'),
        cell(money(t.feesMinor, t.currency), 'money'),
        cell(t.currency),
        cell(accounts.get(t.accountId)?.name ?? ''),
        cell(t.splitNumerator ? `${t.splitNumerator}:${t.splitDenominator}` : ''),
        cell(t.note ?? '', 'wrap'),
      ]),
    ],
  };

  return buildXlsx([summary, movements, accountsSheet, ...(positionRows.length ? [positionsSheet] : []), operations], {
    title: `Siena Finance · ${o.periodLabel}`,
    author: o.displayName || 'Siena Finance',
    createdAt: `${o.today}T00:00:00Z`,
  });
}
