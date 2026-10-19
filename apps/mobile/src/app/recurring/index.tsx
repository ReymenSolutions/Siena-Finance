import { FREQUENCY_LABELS, addDays, pendingOccurrences } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { errorMessage } from '../../data/errors';
import { formatDay, formatRelative } from '../../data/format';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { hapticSuccess, useToast } from '../../ui/feedback';
import { Amount } from '../../ui/money';
import { Banner, Button, Card, Divider, EmptyState, ListItem, LoadFailed, Loading, Row, Screen, SectionTitle, Text } from '../../ui/primitives';

/** Recurring payments, upcoming occurrences and subscriptions (spec §35, §37, §39). */
export default function Recurring() {
  const session = useReady();
  const toast = useToast();
  const day = today();
  const [error, setError] = useState<string | null>(null);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    return {
      snapshot,
      pending: pendingOccurrences(snapshot.rules, snapshot.transactions, day, addDays(day, 30)),
      subscriptions: s.services.finance.subscriptions(snapshot),
    };
  }, [day]);
  if (!data) return <Screen back title="Recurrentes">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const base = session.workspace.baseCurrency;

  const register = async (ruleId: string, date: string) => {
    setError(null);
    try {
      const rule = data.snapshot.rules.find((r) => r.id === ruleId)!;
      const tx = await session.services.transactions.recordOccurrence(session.ctx, rule, date);
      hapticSuccess();
      toast({ message: `${rule.name} registrado`, action: { label: 'Deshacer', onPress: () => void session.services.transactions.deleteTransaction(session.ctx, tx.id).then(session.refresh) } });
      session.refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen back title="Recurrentes" right={<Button kind="ghost" label="Nuevo" icon="plus" onPress={() => router.push('/recurring/new')} />}>
      {data.snapshot.rules.length === 0 ? (
        <EmptyState title="Sin recurrentes" message="Renta, internet, Netflix, nómina… Siena te recordará cada pago y lo descontará de tu Seguro para gastar." action={{ label: 'Crear recurrente', onPress: () => router.push('/recurring/new') }} />
      ) : null}
      {error ? <Banner tone="negative">{error}</Banner> : null}
      {data.pending.length > 0 ? (
        <>
          <SectionTitle title="Próximos 30 días" />
          <Card>
            {data.pending.map((o, i) => (
              <View key={`${o.rule.id}${o.date}`}>
                {i > 0 ? <Divider /> : null}
                <ListItem
                  title={o.rule.name}
                  subtitle={o.overdue ? `Pendiente desde ${formatDay(o.date, day)}` : `${formatDay(o.date, day)} · ${formatRelative(o.date, day)}${o.rule.autoPost ? ' · se registra solo' : ''}`}
                  right={
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Amount minor={o.rule.type === 'INCOME' ? o.rule.amountMinor : -o.rule.amountMinor} currency={o.rule.currency} signed={o.rule.type !== 'TRANSFER'} />
                      {o.date <= day ? (
                        <Pressable accessibilityRole="button" accessibilityLabel={`Registrar ${o.rule.name}`} hitSlop={8} onPress={() => void register(o.rule.id, o.date)}>
                          <Text variant="label" tone="accent">Registrar</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  }
                />
              </View>
            ))}
          </Card>
          <Text variant="caption" tone="faint">Nada se registra automáticamente: confirma cada pago cuando ocurra.</Text>
        </>
      ) : null}

      {data.subscriptions.items.length > 0 ? (
        <>
          <SectionTitle title="Suscripciones" />
          <Card>
            {data.subscriptions.items.map((s, i) => (
              <View key={s.rule.id}>
                {i > 0 ? <Divider /> : null}
                <ListItem title={s.rule.name} subtitle={FREQUENCY_LABELS[s.rule.frequency]} right={<Text><Amount minor={s.monthlyMinor} currency={s.rule.currency} /> / mes</Text>} onPress={() => router.push(`/recurring/${s.rule.id}`)} />
              </View>
            ))}
            <Divider />
            <Row style={{ justifyContent: 'space-between' }}>
              <Text variant="heading">Total mensual</Text>
              <Amount minor={data.subscriptions.monthlyTotalMinor} currency={base} variant="heading" />
            </Row>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text tone="muted">Proyección anual</Text>
              <Amount minor={data.subscriptions.yearlyTotalMinor} currency={base} tone="muted" />
            </Row>
          </Card>
        </>
      ) : null}

      {data.snapshot.rules.length > 0 ? (
        <>
          <SectionTitle title="Todos" />
          <Card>
            {data.snapshot.rules.map((r, i) => (
              <View key={r.id}>
                {i > 0 ? <Divider /> : null}
                <ListItem
                  title={r.name}
                  subtitle={`${FREQUENCY_LABELS[r.frequency]}${r.interval > 1 ? ` · cada ${r.interval}` : ''}${r.isActive ? (r.autoPost ? ' · automático' : '') : ' · pausado'}`}
                  onPress={() => router.push(`/recurring/${r.id}`)}
                  right={<Amount minor={r.type === 'INCOME' ? r.amountMinor : -r.amountMinor} currency={r.currency} signed={r.type !== 'TRANSFER'} />}
                />
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
