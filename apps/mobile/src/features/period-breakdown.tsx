import type { Transaction } from '@siena/domain';
import { View } from 'react-native';
import { formatShortDate } from '../data/format';
import { Sheet } from '../ui/feedback';
import { Amount } from '../ui/money';
import { Divider, Text } from '../ui/primitives';
import type { Lookups } from './lookups';

export type BreakdownKind = 'income' | 'expense';

/** What a movement is called in the list: merchant or note, else its category, else its type. */
function titleOf(tx: Transaction, lookups: Lookups): string {
  if (tx.type === 'TRANSFER') return `Pago a ${tx.destinationAccountId ? lookups.accounts.get(tx.destinationAccountId)?.name ?? 'crédito' : 'crédito'}`;
  return tx.merchantName?.trim() || tx.note?.trim() || (tx.categoryId ? lookups.categories.get(tx.categoryId)?.name : null) || (tx.type === 'INCOME' ? 'Ingreso' : tx.type === 'REFUND' ? 'Reembolso' : 'Gasto');
}

/**
 * «Ingresos» / «Gastos» of the balance card, movement by movement: the list the figure adds up (the same movements),
 * newest first, so it is clear later where each amount came from.
 */
export function PeriodBreakdownSheet({
  kind,
  onClose,
  movements,
  totalMinor,
  currency,
  lookups,
  rangeLabel,
  hideNames,
  title,
}: {
  kind: BreakdownKind | null;
  onClose: () => void;
  movements: readonly Transaction[];
  totalMinor: bigint;
  currency: string;
  lookups: Lookups;
  rangeLabel: string;
  hideNames: boolean;
  /** Overrides the default «Ingresos / Gastos del periodo». */
  title?: string;
}) {
  const income = kind === 'income';
  return (
    <Sheet visible={kind !== null} onClose={onClose} title={title ?? (income ? 'Ingresos del periodo' : 'Gastos del periodo')}>
      <Text variant="caption" tone="muted">{rangeLabel}</Text>
      <Amount minor={income ? totalMinor : -totalMinor} currency={currency} variant="title" signed />
      {movements.length === 0 ? <Text tone="muted">No hay movimientos en este periodo.</Text> : null}
      {movements.map((tx, i) => {
        const account = lookups.accounts.get(tx.accountId);
        const refund = tx.type === 'REFUND';
        const value = tx.baseAmountMinor ?? tx.amountMinor;
        return (
          <View key={tx.id}>
            {i > 0 ? <Divider /> : null}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1}>{titleOf(tx, lookups)}</Text>
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {formatShortDate(tx.occurredOn)}
                  {account && !hideNames ? ` · ${account.name}` : ''}
                  {tx.categoryId && tx.type !== 'TRANSFER' ? ` · ${lookups.categories.get(tx.categoryId)?.name ?? ''}` : ''}
                </Text>
              </View>
              <Amount minor={income || refund ? value : -value} currency={currency} signed />
            </View>
          </View>
        );
      })}
      <Text variant="caption" tone="faint">{title ? 'Son los gastos que cuenta este presupuesto en su periodo; los reembolsos restan.' : `Incluye los movimientos que suman la cifra de la tarjeta${income ? '' : ', los reembolsos y los pagos a créditos'}.`}</Text>
    </Sheet>
  );
}
