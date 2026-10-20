import { summarizeGoals } from '@siena/domain';
import { router } from 'expo-router';
import { formatDay } from '../../data/format';
import { useData } from '../../data/session';
import { today } from '../../features/lookups';
import { Amount } from '../../ui/money';
import { Button, Card, EmptyState, LoadFailed, Loading, ProgressBar, Row, Screen, SectionTitle, Text } from '../../ui/primitives';

/** «Metas»: money set aside toward a target, each in its own goal account. */
export default function Goals() {
  const day = today();
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snap = await s.services.finance.snapshot(s.ctx);
    return summarizeGoals(snap.accounts, snap.transactions, day);
  }, [day]);
  if (!data) return <Screen back title="Metas">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const open = data.filter((g) => !g.reached && g.account.archivedAt === null);
  const reached = data.filter((g) => g.reached && g.account.archivedAt === null);
  return (
    <Screen back title="Metas">
      <Button icon="plus" label="Nueva meta" onPress={() => router.push('/goals/new')} />
      {data.length === 0 ? (
        <EmptyState title="Sin metas" message="Un viaje, un fondo de emergencia, un enganche… Aparta dinero para cada meta y ve cuánto te falta y cuánto ahorrar al mes." />
      ) : null}
      {open.map((g) => (
        <Card key={g.account.id} onPress={() => router.push(`/goals/${g.account.id}`)} accessibilityLabel={`Meta ${g.account.name}. Ver detalle`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="heading" style={{ flex: 1 }} numberOfLines={1}>{g.account.name}</Text>
            {g.progress !== null ? <Text variant="label" tone="accent">{Math.round(g.progress * 100)}%</Text> : null}
          </Row>
          <Text>
            <Amount minor={g.savedMinor} currency={g.account.currency} variant="heading" />
            {g.targetMinor !== null ? (
              <Text tone="muted"> de <Amount minor={g.targetMinor} currency={g.account.currency} tone="muted" /></Text>
            ) : null}
          </Text>
          {g.progress !== null ? <ProgressBar value={g.progress} /> : null}
          <Text variant="caption" tone={g.late ? 'warning' : 'muted'}>
            {g.late
              ? `La fecha (${formatDay(g.dueOn!, day)}) ya pasó`
              : g.monthlyNeededMinor !== null
                ? null
                : g.dueOn
                  ? `Para ${formatDay(g.dueOn, day)}`
                  : 'Sin fecha límite'}
            {!g.late && g.monthlyNeededMinor !== null ? (
              <Text variant="caption" tone="muted">
                Aparta <Amount minor={g.monthlyNeededMinor} currency={g.account.currency} variant="caption" tone="muted" /> al mes para llegar el {formatDay(g.dueOn!, day)}
              </Text>
            ) : null}
          </Text>
        </Card>
      ))}
      {reached.length > 0 ? (
        <>
          <SectionTitle title="Logradas" />
          {reached.map((g) => (
            <Card key={g.account.id} onPress={() => router.push(`/goals/${g.account.id}`)} accessibilityLabel={`Meta lograda ${g.account.name}`}>
              <Text variant="heading">{g.account.name} ✓</Text>
              <Amount minor={g.savedMinor} currency={g.account.currency} tone="positive" />
            </Card>
          ))}
        </>
      ) : null}
      <Text variant="caption" tone="faint">El dinero de tus metas cuenta en tu patrimonio, pero no en «Seguro para gastar».</Text>
    </Screen>
  );
}
