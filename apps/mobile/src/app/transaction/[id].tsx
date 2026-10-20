import { formatMinor, TRANSACTION_SOURCE_LABELS } from '@siena/domain';
import type { TransactionId } from '@siena/domain';
import { router, useLocalSearchParams } from 'expo-router';
import { goBack } from '../../features/navigation';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../../data/errors';
import { formatLongDate } from '../../data/format';
import { useData, useReady } from '../../data/session';
import { buildLookups, categoryLabel } from '../../features/lookups';
import { canMakeRecurring, openMakeRecurring } from '../../features/transaction-actions';
import { TransactionForm } from '../../features/transaction-form';
import { ConfirmSheet, useToast } from '../../ui/feedback';
import { Amount } from '../../ui/money';
import { Banner, Button, Card, Divider, ListItem, LoadFailed, Loading, Screen, Text } from '../../ui/primitives';

const TYPE_LABEL = { EXPENSE: 'Gasto', INCOME: 'Ingreso', TRANSFER: 'Transferencia', REFUND: 'Reembolso', ADJUSTMENT: 'Ajuste de saldo' } as const;

/** Movement detail (spec §111): edit, duplicate, delete with undo. */
export default function TransactionDetail() {
  const { id, edit } = useLocalSearchParams<{ id: string; edit?: string }>();
  const session = useReady();
  const toast = useToast();
  const [editing, setEditing] = useState(edit === '1');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    const tx = snapshot.transactions.find((t) => t.id === id && t.deletedAt === null) ?? null;
    // Shared spaces: who registered it (when it was someone else).
    const author = tx && s.workspace.kind === 'SHARED' && tx.createdBy !== s.ctx.userId ? await s.authorName(tx.createdBy) : null;
    const imported = tx?.source === 'SHORTCUT' ? await s.services.imports.forTransaction(s.ctx, tx.id) : null;
    return { tx, author, imported, lookups: buildLookups(snapshot) };
  }, [id]);

  if (!data) return <Screen back title="Movimiento">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const tx = data.tx;
  if (!tx) return <Screen back title="Movimiento"><Text tone="muted">Este movimiento ya no existe.</Text></Screen>;
  if (editing && tx.type !== 'TRANSFER') return <TransactionForm kind={tx.type === 'INCOME' ? 'INCOME' : 'EXPENSE'} existing={tx} />;

  const l = data.lookups;
  const account = l.accounts.get(tx.accountId);
  const dest = tx.destinationAccountId ? l.accounts.get(tx.destinationAccountId) : undefined;
  const negative = tx.type === 'EXPENSE' || (tx.type === 'ADJUSTMENT' && tx.adjustmentDirection === 'DECREASE');
  const tags = tx.tagIds.map((t) => l.tags.get(t)?.name).filter(Boolean).map((n) => `#${n}`).join(' ');

  const remove = async () => {
    setConfirm(false);
    try {
      await session.services.transactions.deleteTransaction(session.ctx, tx.id as TransactionId);
      toast({ message: 'Movimiento eliminado', action: { label: 'Deshacer', onPress: () => void session.services.transactions.restoreTransaction(session.ctx, tx.id).then(session.refresh) } });
      session.refresh();
      goBack();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const rows: [string, string | null][] = [
    ['Tipo', TYPE_LABEL[tx.type]],
    ['Fecha', `${formatLongDate(tx.occurredOn)} · ${new Date(tx.occurredAt).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}`],
    ['Cuenta', dest ? `${account?.name} → ${dest.name}` : account?.name ?? null],
    ['Categoría', tx.type === 'TRANSFER' ? null : categoryLabel(tx.categoryId, l)],
    ['Comercio', tx.merchantName],
    ['Tarjeta', data.imported?.cardName ?? null],
    ['Etiquetas', tags || null],
    ['Notas', tx.note],
    ['Origen', data.imported?.paymentMethod === 'APPLE_PAY' ? 'Compra auto-detectada · Apple Pay' : data.imported?.paymentMethod === 'MANUAL' ? 'Enviada desde Atajos' : TRANSACTION_SOURCE_LABELS[tx.source]],
    ['Registrado por', data.author],
    ['Tipo de cambio', tx.exchangeRate ? `${tx.exchangeRate} ${session.workspace.baseCurrency}/${tx.currency}` : null],
  ];

  return (
    <Screen back title="Movimiento">
      <Card>
        <Text variant="label" tone="muted">{tx.merchantName ?? TYPE_LABEL[tx.type]}</Text>
        <Amount minor={negative ? -tx.amountMinor : tx.amountMinor} currency={tx.currency} signed={tx.type !== 'TRANSFER'} variant="display" />
        {tx.destinationAmountMinor !== null && dest && dest.currency !== tx.currency ? (
          <Text tone="muted">Recibido: <Amount minor={tx.destinationAmountMinor} currency={dest.currency} /></Text>
        ) : null}
        {tx.baseAmountMinor !== null && tx.currency !== session.workspace.baseCurrency ? (
          <Text tone="muted">≈ <Amount minor={tx.baseAmountMinor} currency={session.workspace.baseCurrency} /> al registrarse</Text>
        ) : null}
        {tx.source === 'SHORTCUT' && data.imported?.paymentMethod !== 'MANUAL' ? (
          <Text variant="caption" tone="accent">✓ Compra auto-detectada{data.imported?.paymentMethod === 'APPLE_PAY' ? ' con Apple Pay' : ''}</Text>
        ) : null}
      </Card>
      <Card>
        {rows
          .filter(([, v]) => v)
          .map(([label, value], i) => (
            <View key={label}>
              {i > 0 ? <Divider /> : null}
              <ListItem title={value!} subtitle={label} />
            </View>
          ))}
      </Card>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      {tx.type === 'EXPENSE' || tx.type === 'INCOME' || tx.type === 'REFUND' ? <Button kind="secondary" icon="gear" label="Editar" onPress={() => setEditing(true)} /> : null}
      {tx.type === 'EXPENSE' || tx.type === 'INCOME' ? (
        <Button
          kind="secondary"
          label="Duplicar"
          onPress={() =>
            router.push({
              pathname: tx.type === 'INCOME' ? '/income/new' : '/expense/new',
              params: { amount: formatMinor(tx.amountMinor, tx.currency), merchant: tx.merchantName ?? '', categoryId: tx.categoryId ?? '', accountId: tx.accountId },
            } as never)
          }
        />
      ) : null}
      {canMakeRecurring(tx) ? <Button kind="secondary" icon="repeat" label="Convertir en recurrente" onPress={() => openMakeRecurring(tx)} /> : null}
      {tx.recurringRuleId ? <Button kind="ghost" icon="repeat" label="Ver recurrente" onPress={() => router.push(`/recurring/${tx.recurringRuleId}`)} /> : null}
      {tx.type === 'TRANSFER' ? <Text variant="caption" tone="muted">Para corregir una transferencia, elimínala y regístrala de nuevo.</Text> : null}
      <Button kind="danger" icon="trash" label="Eliminar" onPress={() => setConfirm(true)} />
      <ConfirmSheet
        visible={confirm}
        title="¿Eliminar movimiento?"
        message="Se recalcularán saldos, presupuestos y patrimonio. Podrás deshacerlo durante unos segundos."
        confirmLabel="Eliminar"
        onConfirm={remove}
        onClose={() => setConfirm(false)}
      />
    </Screen>
  );
}
