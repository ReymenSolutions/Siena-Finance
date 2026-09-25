import { ASSET_TYPE_LABELS } from '@siena/domain';
import { router } from 'expo-router';
import { View } from 'react-native';
import { formatPercent, formatQuantity } from '../data/format';
import { useData, useReady } from '../data/session';
import { buildLookups, today } from '../features/lookups';
import { InvestmentRow } from '../features/rows';
import { Amount } from '../ui/money';
import { Button, Card, Divider, EmptyState, ListItem, Loading, ProgressBar, Row, Screen, SectionTitle, Text } from '../ui/primitives';
import { space } from '../ui/theme';

/** Portfolio (spec §79–§91, §103). Figures come from the investment engine. */
export default function Investments() {
  const session = useReady();
  const day = today();
  const { data } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    const valuations = s.services.finance.valuations(snapshot);
    return { overview: s.services.finance.investments(snapshot, valuations), snapshot, lookups: buildLookups(snapshot) };
  });
  const hidden = session.prefs.privacy !== 'normal';

  if (!data) return <Screen back title="Inversiones"><Loading /></Screen>;
  const activity = [...data.snapshot.investmentTransactions].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.occurredAt.localeCompare(a.occurredAt)).slice(0, 15);

  return (
    <Screen back title="Inversiones">
      <Row gap={space.sm}>
        <Button label="Comprar" icon="plus" onPress={() => router.push('/investment/buy')} style={{ flex: 1 }} />
        <Button kind="secondary" label="Vender" onPress={() => router.push('/investment/sell')} style={{ flex: 1 }} />
        <Button kind="secondary" label="Dividendo" onPress={() => router.push('/investment/dividend')} style={{ flex: 1 }} />
      </Row>
      {data.overview.portfolios.length === 0 ? (
        <EmptyState
          title="Todavía no tienes inversiones registradas."
          message="Registra una compra de acciones o ETFs. Siena calcula tu posición, costo promedio y rendimiento."
          action={{ label: 'Registrar primera compra', onPress: () => router.push('/investment/buy') }}
        />
      ) : null}
      {data.overview.portfolios.map((pf) => (
        <View key={pf.currency} style={{ gap: space.lg }}>
          <Card>
            <Text variant="label" tone="muted">Valor del portafolio · {pf.currency}</Text>
            <Amount minor={pf.marketValueMinor + pf.cashMinor} currency={pf.currency} variant="display" />
            <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }} gap={space.md}>
              <Metric label="Capital invertido" minor={pf.costBasisMinor} currency={pf.currency} />
              <Metric label="No realizado" minor={pf.unrealizedGainMinor} currency={pf.currency} signed extra={hidden ? undefined : formatPercent(pf.unrealizedRatio)} />
            </Row>
            <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }} gap={space.md}>
              <Metric label="Realizado" minor={pf.realizedGainMinor} currency={pf.currency} signed />
              <Metric label="Dividendos" minor={pf.dividendsMinor} currency={pf.currency} signed />
              <Metric label="Efectivo en broker" minor={pf.cashMinor} currency={pf.currency} />
            </Row>
            {pf.unpricedCount > 0 ? <Text variant="caption" tone="warning">{pf.unpricedCount} posición(es) sin precio.</Text> : null}
            {pf.cashMinor !== 0n ? (
              <Text variant="caption" tone="muted">
                El valor incluye <Amount minor={pf.cashMinor} currency={pf.currency} variant="caption" tone="muted" /> en efectivo dentro del broker (dinero no invertido). Si lo retiraste, regístralo con «Retirar».
              </Text>
            ) : null}
            <BrokerCashActions currency={pf.currency} accounts={data.snapshot.accounts} />
          </Card>

          <SectionTitle title="Posiciones" />
          <Card>
            {pf.holdings.map((h, i) => (
              <View key={h.asset.id}>
                {i > 0 ? <Divider /> : null}
                <ListItem
                  title={h.asset.symbol}
                  subtitle={`${formatQuantity(h.position.quantity)} ${h.position.quantity === 100000000n ? 'acción' : 'acciones'} · ${h.asset.name !== h.asset.symbol ? h.asset.name : ASSET_TYPE_LABELS[h.asset.assetType]}`}
                  onPress={() => router.push(`/asset/${h.asset.symbol}`)}
                  right={
                    <View style={{ alignItems: 'flex-end' }}>
                      {h.valuation.marketValueMinor !== null ? <Amount minor={h.valuation.marketValueMinor} currency={pf.currency} /> : <Text tone="muted">Sin precio</Text>}
                      <Text variant="caption" tone={(h.valuation.unrealizedGainMinor ?? 0n) < 0n ? 'negative' : 'positive'}>
                        {hidden ? '****' : formatPercent(h.valuation.unrealizedRatio)}
                      </Text>
                    </View>
                  }
                />
              </View>
            ))}
          </Card>

          {pf.allocationByAsset.length > 1 ? (
            <>
              <SectionTitle title="Distribución" />
              <Card>
                {pf.allocationByAsset.map((a) => (
                  <View key={a.label} style={{ gap: 4 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Text variant="label">{a.label}</Text>
                      <Text variant="label" tone="muted">{formatPercent(a.ratio, false)}</Text>
                    </Row>
                    <ProgressBar value={a.ratio ?? 0} />
                  </View>
                ))}
                <Text variant="caption" tone="muted">
                  Por tipo: {pf.allocationByType.map((t) => `${t.type === 'CASH' ? 'Efectivo' : ASSET_TYPE_LABELS[t.type]} ${formatPercent(t.ratio, false)}`).join(' · ')}
                </Text>
              </Card>
            </>
          ) : null}
        </View>
      ))}

      {activity.length > 0 ? (
        <>
          <SectionTitle title="Actividad" />
          <Card>
            {activity.map((tx, i) => (
              <View key={tx.id}>
                {i > 0 ? <Divider /> : null}
                <InvestmentRow tx={tx} lookups={data.lookups} today={day} />
              </View>
            ))}
          </Card>
        </>
      ) : null}
      <Text variant="caption" tone="faint">
        Precios manuales o del último registro; Siena no consulta mercados todavía (Alpha 0.4). Ganancias calculadas con FIFO; no constituyen asesoría fiscal.
      </Text>
    </Screen>
  );
}

function Metric({ label, minor, currency, signed, extra }: { label: string; minor: bigint; currency: string; signed?: boolean; extra?: string }) {
  return (
    <View style={{ gap: 2, minWidth: 100 }}>
      <Text variant="caption" tone="muted">{label}</Text>
      <Amount minor={minor} currency={currency} signed={signed} tone={signed ? (minor < 0n ? 'negative' : minor > 0n ? 'positive' : 'default') : 'default'} variant="heading" />
      {extra ? <Text variant="caption" tone={minor < 0n ? 'negative' : 'positive'}>{extra}</Text> : null}
    </View>
  );
}

/**
 * Money in and out of the broker. A withdrawal is a transfer from the broker
 * to your bank (with the amount received in MXN when currencies differ), so
 * cash, net worth and liquidity stay consistent. «Ajustar saldo» covers money
 * that went somewhere Siena does not track.
 */
function BrokerCashActions({ currency, accounts }: { currency: string; accounts: readonly { id: string; type: string; currency: string; archivedAt: string | null }[] }) {
  const broker = accounts.find((a) => (a.type === 'BROKERAGE' || a.type === 'INVESTMENT') && a.currency === currency && a.archivedAt === null);
  if (!broker) return null;
  return (
    <View style={{ gap: space.sm }}>
      <Row gap={space.sm}>
        <Button kind="secondary" label="Depositar" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/transfer/new', params: { to: broker.id } } as never)} />
        <Button kind="secondary" label="Retirar" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/transfer/new', params: { from: broker.id } } as never)} />
      </Row>
      <Button kind="ghost" label="Ajustar efectivo del broker" onPress={() => router.push(`/accounts/${broker.id}`)} />
    </View>
  );
}
