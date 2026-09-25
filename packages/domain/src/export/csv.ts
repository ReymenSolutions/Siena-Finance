import type { Asset, InvestmentTransaction } from '../investments/model';
import type { Account, Category, Tag, Transaction } from '../ledger/model';
import { TRANSACTION_SOURCE_LABELS } from '../ledger/model';
import { formatFixed8 } from '../shared/decimal';
import { formatMinor } from '../shared/money';

const TYPE_LABELS: Record<Transaction['type'], string> = {
  EXPENSE: 'Gasto',
  INCOME: 'Ingreso',
  TRANSFER: 'Transferencia',
  REFUND: 'Reembolso',
  ADJUSTMENT: 'Ajuste',
};

/** RFC 4180 field quoting; also neutralises spreadsheet formula injection. */
export function csvField(value: string | null | undefined): string {
  let v = value ?? '';
  if (/^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v)) v = `'${v}`;
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function row(fields: (string | null | undefined)[]): string {
  return fields.map(csvField).join(',');
}

/** Movements CSV (spec §57). Amounts are signed from the source account's perspective. */
export function transactionsToCsv(
  transactions: readonly Transaction[],
  lookups: { accounts: readonly Account[]; categories: readonly Category[]; tags: readonly Tag[] },
  baseCurrency: string,
): string {
  const accounts = new Map(lookups.accounts.map((a) => [a.id, a.name]));
  const categories = new Map(lookups.categories.map((c) => [c.id, c]));
  const tags = new Map(lookups.tags.map((t) => [t.id, t.name]));
  const header = row([
    'fecha', 'hora_utc', 'tipo', 'monto', 'moneda', 'monto_base', 'tipo_cambio', 'cuenta', 'cuenta_destino',
    'categoria', 'subcategoria', 'comercio', 'etiquetas', 'notas', 'origen', 'id',
  ]);
  const lines = transactions
    .filter((t) => t.deletedAt === null)
    .map((t) => {
      const sign = t.type === 'EXPENSE' || t.type === 'TRANSFER' || (t.type === 'ADJUSTMENT' && t.adjustmentDirection === 'DECREASE') ? '-' : '';
      const cat = t.categoryId ? categories.get(t.categoryId) : undefined;
      const parent = cat?.parentId ? categories.get(cat.parentId) : undefined;
      return row([
        t.occurredOn,
        t.occurredAt.slice(11, 19),
        TYPE_LABELS[t.type],
        `${sign}${formatMinor(t.amountMinor, t.currency)}`,
        t.currency,
        t.baseAmountMinor === null ? '' : `${sign}${formatMinor(t.baseAmountMinor, baseCurrency)}`,
        t.exchangeRate,
        accounts.get(t.accountId) ?? '',
        t.destinationAccountId ? accounts.get(t.destinationAccountId) ?? '' : '',
        parent ? parent.name : cat?.name,
        parent ? cat?.name : '',
        t.merchantName,
        t.tagIds.map((id) => `#${tags.get(id) ?? ''}`).join(' '),
        t.note,
        TRANSACTION_SOURCE_LABELS[t.source],
        t.id,
      ]);
    });
  return [header, ...lines].join('\n') + '\n';
}

export function investmentsToCsv(
  transactions: readonly InvestmentTransaction[],
  lookups: { accounts: readonly Account[]; assets: readonly Asset[] },
): string {
  const accounts = new Map(lookups.accounts.map((a) => [a.id, a.name]));
  const assets = new Map(lookups.assets.map((a) => [a.id, a.symbol]));
  const header = row(['fecha', 'tipo', 'activo', 'cantidad', 'precio', 'bruto', 'comisiones_o_retencion', 'moneda', 'cuenta', 'split', 'notas', 'id']);
  const lines = transactions
    .filter((t) => t.deletedAt === null)
    .map((t) =>
      row([
        t.occurredOn,
        t.type,
        t.assetId ? assets.get(t.assetId) ?? '' : '',
        t.quantity === null ? '' : formatFixed8(t.quantity),
        t.unitPrice === null ? '' : formatFixed8(t.unitPrice),
        formatMinor(t.grossAmountMinor, t.currency),
        formatMinor(t.feesMinor, t.currency),
        t.currency,
        accounts.get(t.accountId) ?? '',
        t.splitNumerator ? `${t.splitNumerator}:${t.splitDenominator}` : '',
        t.note,
        t.id,
      ]),
    );
  return [header, ...lines].join('\n') + '\n';
}
