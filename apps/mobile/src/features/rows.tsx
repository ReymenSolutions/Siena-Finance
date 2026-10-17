import type { BudgetUsage, InvestmentTransaction, Transaction } from '@siena/domain';
import { BUDGET_PERIOD_LABELS } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { formatDay, formatPercent, formatPrice, formatQuantity, formatShortDate } from '../data/format';
import { useAuthorName } from './authors';
import { useSession } from '../data/session';
import type { Session } from '../data/session';
import { Sheet, useToast } from '../ui/feedback';
import { Swipeable } from '../ui/Swipeable';
import { canDuplicate, canEdit, canMakeRecurring, deleteWithUndo, openDuplicate, openEdit, openMakeRecurring } from './transaction-actions';
import { Amount } from '../ui/money';
import { Button, Card, ListItem, ProgressBar, Row, Text } from '../ui/primitives';
import { radius, usePalette } from '../ui/theme';
import type { Lookups } from './lookups';

function Glyph({ text, color }: { text: string; color?: string }) {
  const p = usePalette();
  return (
    <View style={{ width: 40, height: 40, borderRadius: radius.md, backgroundColor: color ? `${color}22` : p.surface2, alignItems: 'center', justifyContent: 'center' }}>
      <Text variant="heading">{text}</Text>
    </View>
  );
}

/**
 * Movement in a list (spec §110). Swipe left deletes (with Undo), swipe right
 * edits, long press opens quick actions (spec §112). The same actions are
 * exposed to screen readers.
 */
export function TransactionRow({ tx, lookups, today }: { tx: Transaction; lookups: Lookups; today: string }) {
  const session = useSession();
  const toast = useToast();
  const [menu, setMenu] = useState(false);
  const { prefs } = session;
  const ready = session as Session & { ctx: NonNullable<Session['ctx']> };
  const category = tx.categoryId ? lookups.categories.get(tx.categoryId) : undefined;
  const account = lookups.accounts.get(tx.accountId);
  const dest = tx.destinationAccountId ? lookups.accounts.get(tx.destinationAccountId) : undefined;
  const hideNames = prefs.privacy === 'full';
  const author = useAuthorName(tx.createdBy);
  let title: string;
  let subtitle: string;
  let glyph = category?.icon ?? '•';
  let sign: 1 | -1 | 0 = -1;
  switch (tx.type) {
    case 'TRANSFER':
      title = hideNames ? 'Transferencia' : `${account?.name ?? '?'} → ${dest?.name ?? '?'}`;
      subtitle = `Transferencia · ${formatDay(tx.occurredOn, today)}`;
      glyph = '⇄';
      sign = 0;
      break;
    case 'ADJUSTMENT':
      title = tx.note && tx.note !== 'Ajuste de saldo' ? tx.note : 'Ajuste de saldo';
      subtitle = `${hideNames ? '' : `${account?.name ?? ''} · `}${formatDay(tx.occurredOn, today)}`;
      glyph = '≈';
      sign = tx.adjustmentDirection === 'DECREASE' ? -1 : 1;
      break;
    default:
      title = tx.merchantName ?? category?.name ?? (tx.type === 'INCOME' ? 'Ingreso' : 'Gasto');
      subtitle = [
        tx.type === 'REFUND' ? 'Reembolso' : null,
        tx.merchantName ? category?.name ?? 'Sin categoría' : tx.type === 'INCOME' ? 'Ingreso' : tx.type === 'EXPENSE' ? 'Gasto' : null,
        formatDay(tx.occurredOn, today),
        tx.source === 'SHORTCUT' ? 'Auto-detectada' : null,
      ]
        .filter(Boolean)
        .join(' · ');
      sign = tx.type === 'EXPENSE' ? -1 : 1;
  }
  // Shared spaces: say who registered it when it was someone else.
  if (author && !hideNames) subtitle = `${subtitle} · ${author}`;
  const actions = [
    ...(canEdit(tx) ? [{ name: 'edit', label: 'Editar' }] : []),
    ...(canDuplicate(tx) ? [{ name: 'duplicate', label: 'Duplicar' }] : []),
    ...(canMakeRecurring(tx) ? [{ name: 'recurring', label: 'Convertir en recurrente' }] : []),
    { name: 'delete', label: 'Eliminar' },
  ];
  const run = (name: string) => {
    setMenu(false);
    if (name === 'edit') openEdit(tx);
    else if (name === 'duplicate') openDuplicate(tx);
    else if (name === 'recurring') openMakeRecurring(tx);
    else if (name === 'delete') void deleteWithUndo(ready, toast, tx);
  };
  return (
    <>
      <Swipeable onSwipeLeft={() => run('delete')} onSwipeRight={() => run('edit')} rightLabel={canEdit(tx) ? 'Editar' : 'Ver'}>
        <ListItem
          title={title}
          subtitle={subtitle}
          leading={<Glyph text={glyph} color={category?.color} />}
          onPress={() => router.push(`/transaction/${tx.id}`)}
          onLongPress={() => setMenu(true)}
          accessibilityActions={actions}
          onAccessibilityAction={run}
          right={
            <Amount
              minor={sign === -1 ? -tx.amountMinor : tx.amountMinor}
              currency={tx.currency}
              signed={sign !== 0}
              tone={sign === 1 ? 'positive' : 'default'}
              variant="body"
            />
          }
        />
      </Swipeable>
      {menu ? (
        <Sheet visible onClose={() => setMenu(false)} title={title}>
          {actions.map((a) => (
            <Button key={a.name} kind={a.name === 'delete' ? 'danger' : 'secondary'} label={a.label} onPress={() => run(a.name)} />
          ))}
        </Sheet>
      ) : null}
    </>
  );
}

const INV_LABELS: Record<InvestmentTransaction['type'], string> = {
  BUY: 'Compra',
  SELL: 'Venta',
  DIVIDEND: 'Dividendo',
  FEE: 'Comisión',
  STOCK_SPLIT: 'Split',
  REVERSE_SPLIT: 'Split inverso',
};

/** Investment operation in a list: "NBIS · 1 × $239" (spec §103, §110). */
export function InvestmentRow({ tx, lookups, today, onPress }: { tx: InvestmentTransaction; lookups: Lookups; today: string; onPress?: () => void }) {
  const asset = tx.assetId ? lookups.assets.get(tx.assetId) : undefined;
  const detail =
    tx.type === 'BUY' || tx.type === 'SELL'
      ? `${formatQuantity(tx.quantity!)} × ${formatPrice(tx.unitPrice!)}`
      : tx.splitNumerator
        ? `${tx.splitNumerator}:${tx.splitDenominator}`
        : '';
  const cash =
    tx.type === 'BUY' ? -(tx.grossAmountMinor + tx.feesMinor) : tx.type === 'FEE' ? -tx.feesMinor : tx.type === 'SELL' || tx.type === 'DIVIDEND' ? tx.grossAmountMinor - tx.feesMinor : 0n;
  return (
    <ListItem
      title={`${INV_LABELS[tx.type]} · ${asset?.symbol ?? 'Cuenta'}`}
      subtitle={`${detail ? `${detail} · ` : ''}${formatDay(tx.occurredOn, today)}`}
      leading={<Glyph text={tx.type === 'SELL' ? '↗' : tx.type === 'DIVIDEND' ? '✦' : '▲'} />}
      onPress={onPress ?? (asset ? () => router.push(`/asset/${asset.symbol}`) : undefined)}
      right={cash !== 0n ? <Amount minor={cash} currency={tx.currency} signed tone={cash > 0n ? 'positive' : 'default'} /> : null}
    />
  );
}

export function BudgetCard({ usage, baseCurrency, compact, onBreakdown }: { usage: BudgetUsage; baseCurrency: string; compact?: boolean; onBreakdown?: () => void }) {
  const over = usage.remainingMinor < 0n;
  const tone = over ? 'negative' : usage.usedRatio >= 0.9 ? 'warning' : 'accent';
  return (
    <Card onPress={() => router.push(`/budget/${usage.budget.id}`)} accessibilityLabel={`Presupuesto ${usage.budget.name}`}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="heading" numberOfLines={1} style={{ flex: 1 }}>{usage.budget.name}</Text>
        <Text variant="label" tone={over ? 'negative' : 'muted'}>{over ? `Excedido · ${formatPercent(usage.usedRatio, false)}` : formatPercent(usage.usedRatio, false)}</Text>
      </Row>
      <ProgressBar value={usage.usedRatio} tone={tone} />
      {compact ? null : (
        <>
          {usage.budget.period !== 'CUSTOM' || usage.budget.closedOn ? (
            <Text variant="caption" tone="faint">
              {`Del ${formatShortDate(usage.range.start)} al ${formatShortDate(usage.range.end)}${usage.budget.closedOn ? ' · Finalizado' : ''}`}
            </Text>
          ) : null}
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="caption" tone="muted">
              Gastado <Amount minor={usage.spentMinor} currency={baseCurrency} variant="caption" /> de{' '}
              <Amount minor={usage.budget.amountMinor} currency={baseCurrency} variant="caption" />
            </Text>
            <Text variant="caption" tone="muted">{BUDGET_PERIOD_LABELS[usage.budget.period]}</Text>
          </Row>
          <Text variant="caption" tone={over ? 'negative' : 'muted'}>
            {over ? 'Excedido por ' : 'Disponible '}
            <Amount minor={over ? -usage.remainingMinor : usage.remainingMinor} currency={baseCurrency} variant="caption" tone={over ? 'negative' : 'muted'} />
          </Text>
          {onBreakdown ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Ver el desglose de ${usage.budget.name}`} onPress={onBreakdown} hitSlop={8}>
              <Text variant="caption" tone="accent">Ver desglose ›</Text>
            </Pressable>
          ) : null}
          {usage.projectedOverrunOn ? (
            <Text variant="caption" tone="warning">
              Manteniendo tu ritmo actual, podrías superar este presupuesto aproximadamente el {formatShortDate(usage.projectedOverrunOn)}.
            </Text>
          ) : null}
        </>
      )}
    </Card>
  );
}
