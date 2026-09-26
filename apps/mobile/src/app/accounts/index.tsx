import { ACCOUNT_TYPE_LABELS, NET_WORTH_GROUP_LABELS } from '@siena/domain';
import type { NetWorthGroup } from '@siena/domain';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { routeForAccount } from '../../features/obligations';
import { Amount } from '../../ui/money';
import { Button, Card, Divider, EmptyState, ListItem, Loading, Row, Screen, SectionTitle, Text } from '../../ui/primitives';

const ORDER: NetWorthGroup[] = ['LIQUIDITY', 'SAVINGS', 'INVESTMENTS', 'RECEIVABLES', 'OTHER', 'DEBT'];

const PURPOSE_LABEL = { RECEIVABLE: 'Me debe', LOAN: 'Deuda', GOAL: 'Meta' } as const;

/** Accounts grouped as in net worth (spec §9, §25). */
export default function Accounts() {
  const session = useReady();
  const { data } = useData((s) => s.services.finance.overview(s.ctx, today()));
  const hideNames = session.prefs.privacy === 'full';
  if (!data) return <Screen back title="Cuentas"><Loading /></Screen>;
  const base = data.baseCurrency;
  return (
    <Screen back title="Cuentas">
      <Card>
        <Text variant="label" tone="muted">Patrimonio neto</Text>
        <Amount minor={data.netWorth.netWorthMinor} currency={base} variant="title" />
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" tone="muted">Activos <Amount minor={data.netWorth.assetsMinor} currency={base} variant="caption" tone="muted" /></Text>
          <Text variant="caption" tone="muted">Deudas <Amount minor={-data.netWorth.liabilitiesMinor} currency={base} variant="caption" tone="muted" /></Text>
        </Row>
      </Card>
      {data.valuations.length === 0 ? (
        <EmptyState title="Sin cuentas" action={{ label: 'Agregar cuenta', onPress: () => router.push('/accounts/new') }} />
      ) : null}
      {ORDER.map((group) => {
        const rows = data.netWorth.accounts.filter((a) => a.group === group);
        if (rows.length === 0) return null;
        return (
          <View key={group} style={{ gap: 8 }}>
            <SectionTitle title={NET_WORTH_GROUP_LABELS[group]} />
            <Card>
              {rows.map((v, i) => (
                <View key={v.account.id}>
                  {i > 0 ? <Divider /> : null}
                  <ListItem
                    title={hideNames ? ACCOUNT_TYPE_LABELS[v.account.type] : v.account.name}
                    subtitle={`${v.account.purpose ? PURPOSE_LABEL[v.account.purpose] : ACCOUNT_TYPE_LABELS[v.account.type]}${v.account.last4 && !hideNames ? ` ·${v.account.last4}` : ''}${v.holdingsMinor !== 0n ? ' · efectivo + posiciones' : ''}`}
                    onPress={() => router.push(routeForAccount(v.account) as never)}
                    right={<Amount minor={v.totalMinor} currency={v.account.currency} />}
                  />
                </View>
              ))}
            </Card>
          </View>
        );
      })}
      {data.netWorth.unconverted.length > 0 ? (
        <>
          <SectionTitle title="Sin tipo de cambio" />
          <Card>
            {data.netWorth.unconverted.map((v) => (
              <ListItem key={v.account.id} title={v.account.name} subtitle="No se suma al patrimonio hasta registrar un tipo de cambio" onPress={() => router.push(`/accounts/${v.account.id}`)} right={<Amount minor={v.totalMinor} currency={v.account.currency} />} />
            ))}
            <Button kind="ghost" label="Agregar tipo de cambio" onPress={() => router.push('/settings')} />
          </Card>
        </>
      ) : null}
      <Button icon="plus" label="Agregar cuenta" onPress={() => router.push('/accounts/new')} />
    </Screen>
  );
}
