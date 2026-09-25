import { formatMinor, frequentTemplates } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatMoney } from '../data/format';
import { useData, useReady } from '../data/session';
import { buildLookups, categoryLabel, today } from '../features/lookups';
import { hapticSuccess, useToast } from '../ui/feedback';
import { Amount } from '../ui/money';
import { Banner, Card, Divider, EmptyState, ListItem, Loading, Screen, Text } from '../ui/primitives';

/** "Frecuentes" (spec §38): one tap registers the movement for today. */
export default function Frequent() {
  const session = useReady();
  const toast = useToast();
  const day = today();
  const [error, setError] = useState<string | null>(null);
  const { data } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    return { templates: frequentTemplates(snapshot.transactions, day), lookups: buildLookups(snapshot) };
  }, [day]);

  if (!data) return <Screen back title="Frecuentes"><Loading /></Screen>;
  return (
    <Screen back title="Frecuentes">
      <Text tone="muted">Movimientos que repites. Toca uno para registrarlo hoy con su último monto; mantén presionado para cambiar el monto antes.</Text>
      {data.templates.length === 0 ? (
        <EmptyState title="Aún no hay frecuentes" message="Cuando registres dos veces un gasto en el mismo comercio (o categoría) y cuenta, aparecerá aquí." action={{ label: 'Registrar gasto', onPress: () => router.replace('/expense/new') }} />
      ) : (
        <Card>
          {data.templates.map((t, i) => (
            <View key={t.key}>
              {i > 0 ? <Divider /> : null}
              <ListItem
                title={t.merchantName ?? categoryLabel(t.categoryId, data.lookups)}
                subtitle={`${categoryLabel(t.categoryId, data.lookups)} · ${data.lookups.accounts.get(t.accountId)?.name ?? ''} · ${t.count} veces`}
                accessibilityLabel={`Registrar ${t.merchantName ?? ''} por ${formatMoney(t.amountMinor, t.currency)}`}
                right={<Amount minor={t.type === 'EXPENSE' ? -t.amountMinor : t.amountMinor} currency={t.currency} signed />}
                onLongPress={() =>
                  router.push({
                    pathname: t.type === 'INCOME' ? '/income/new' : '/expense/new',
                    params: {
                      amount: formatMinor(t.amountMinor, t.currency),
                      accountId: t.accountId,
                      ...(t.merchantName ? { merchant: t.merchantName } : {}),
                      ...(t.categoryId ? { categoryId: t.categoryId } : {}),
                    },
                  } as never)
                }
                onPress={async () => {
                  try {
                    const input = { accountId: t.accountId, amount: formatMinor(t.amountMinor, t.currency), categoryId: t.categoryId, merchantName: t.merchantName };
                    const tx = t.type === 'INCOME' ? await session.services.transactions.recordIncome(session.ctx, input) : await session.services.transactions.recordExpense(session.ctx, input);
                    hapticSuccess();
                    toast({ message: 'Registrado', action: { label: 'Deshacer', onPress: () => void session.services.transactions.deleteTransaction(session.ctx, tx.id).then(session.refresh) } });
                    session.refresh();
                  } catch (e) {
                    setError(errorMessage(e));
                  }
                }}
              />
            </View>
          ))}
        </Card>
      )}
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
