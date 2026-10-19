import { openSienaAgent } from '../features/siena-agent';
import type { HoldingRow as Holding, InvestmentTransaction, PortfolioSummary } from '@siena/domain';
import { ASSET_TYPE_LABELS, formatMinor } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatDay, formatPercent, formatPrice, formatQuantity, formatTimeAgo } from '../data/format';
import { useData, useReady } from '../data/session';
import { buildLookups, today } from '../features/lookups';
import type { Lookups } from '../features/lookups';
import { lastMarketRefresh, useMarketAutoRefresh, useMarketRefresh } from '../features/market';
import { isPaired } from '../features/shortcuts-relay';
import { InvestmentRow } from '../features/rows';
import type { DonutSegment } from '../ui/charts';
import { categoricalColors, DonutChart } from '../ui/charts';
import { ConfirmSheet, Sheet, useToast } from '../ui/feedback';
import { Icon } from '../ui/Icon';
import { Amount } from '../ui/money';
import { Banner, Button, Card, Divider, EmptyState, Loading, Row, Screen, SectionTitle, Text } from '../ui/primitives';
import type { Palette } from '../ui/theme';
import { space, usePalette } from '../ui/theme';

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
  const p = usePalette();
  useMarketAutoRefresh();
  const market = useMarketRefresh();
  const { data: paired } = useData(() => isPaired(), [market.result?.at]);
  const last = market.result?.at ?? lastMarketRefresh();
  const [openTx, setOpenTx] = useState<InvestmentTransaction | null>(null);

  if (!data) return <Screen back title="Inversiones">{session.workspace.kind === "PERSONAL" ? <Button label="Preguntar a Siena" onPress={()=>openSienaAgent({source:"INVESTMENTS",workspaceId:session.workspace.id})}/> : null}<Loading /></Screen>;
  // Stable colour per asset (order it was added), shared by the donut and the rows.
  const order = [...data.snapshot.assets].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((a) => a.id as string);
  const palette = categoricalColors(p);
  const colorOf = (assetId: string) => palette[Math.max(0, order.indexOf(assetId)) % palette.length]!;
  const activity = [...data.snapshot.investmentTransactions].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.occurredAt.localeCompare(a.occurredAt)).slice(0, 15);

  return (
    <Screen back title="Inversiones">{session.workspace.kind === "PERSONAL" ? <Button label="Preguntar a Siena" onPress={()=>openSienaAgent({source:"INVESTMENTS",workspaceId:session.workspace.id})}/> : null}
      <Button kind="secondary" icon="spark" label="Acciones a monitorear" onPress={() => router.push('/watchlist' as never)} />
      {session.workspace.kind === 'PERSONAL' ? <Button kind="secondary" label="Herramientas de inversión" onPress={() => router.push('/investment/intelligence')} /> : null}
      <Row gap={space.sm}>
        <Button label="Comprar" icon="plus" onPress={() => router.push('/investment/buy')} style={{ flex: 1 }} />
        <Button kind="secondary" label="Vender" onPress={() => router.push('/investment/sell')} style={{ flex: 1 }} />
        <Button kind="secondary" label="Dividendo" onPress={() => router.push('/investment/dividend')} style={{ flex: 1 }} />
      </Row>
      {data.snapshot.conflictedInvestmentTransactions.length > 0 ? (
        <Card>
          <Text variant="label" tone="warning">
            {data.snapshot.conflictedInvestmentTransactions.length === 1 ? '1 venta en conflicto' : `${data.snapshot.conflictedInvestmentTransactions.length} ventas en conflicto`}
          </Text>
          <Text variant="caption" tone="muted">
            Se registró en otro dispositivo y, junto con otra venta, vendería más acciones de las que tienes. No cuenta en tu posición ni en tu efectivo hasta que la resuelvas: elimínala si es la misma venta repetida, o corrige su cantidad.
          </Text>
          {data.snapshot.conflictedInvestmentTransactions.map((tx) => (
            <InvestmentRow key={tx.id} tx={tx} lookups={data.lookups} today={day} onPress={() => setOpenTx(tx)} />
          ))}
        </Card>
      ) : null}
      {data.overview.portfolios.length > 0 ? (
        paired ? (
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="caption" tone="muted" style={{ flex: 1 }}>
              {last ? `Precios de mercado · ${formatTimeAgo(last).toLowerCase()}` : 'Precios de mercado'}
            </Text>
            <Button kind="ghost" label="Actualizar" busy={market.busy} onPress={() => void market.run()} style={{ minHeight: 32, paddingVertical: 4 }} />
          </Row>
        ) : paired === false ? (
          <Card onPress={() => router.push('/server')} accessibilityLabel="Conectar servidor para precios automáticos">
            <Text variant="label">Precios automáticos</Text>
            <Text variant="caption" tone="muted">Conecta tu servidor Siena para actualizar los precios de tus acciones y el tipo de cambio sin capturarlos.</Text>
          </Card>
        ) : null
      ) : null}
      {market.result?.problems.length ? <Banner tone="warning">{market.result.problems.join(' · ')}</Banner> : null}
      {(() => {
        // Holdings without a market price are valued at the price you entered: say so, with the symbols.
        const noMarket = data.overview.portfolios.flatMap((pf) => pf.holdings).filter((h) => h.position.quantity > 0n && h.valuation.price?.source !== 'PROVIDER' && h.valuation.price?.source !== 'MANUAL');
        return noMarket.length > 0 && paired ? (
          <Banner tone="warning">
            Sin precio de mercado para {noMarket.map((h) => h.asset.symbol).join(', ')}: se valúan con el precio que registraste, por eso marcan 0%. Toca «Actualizar»; si sigue igual, el servidor no está obteniendo precios.
          </Banner>
        ) : null;
      })()}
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

          {pf.holdings.length > 0 || pf.cashMinor > 0n ? (
            <>
              <SectionTitle title="Distribución" />
              <Card>
                <DonutChart segments={segmentsFor(pf, colorOf, p)} currency={pf.currency} totalLabel="Portafolio" />
                <Text variant="caption" tone="muted">
                  Por tipo: {pf.allocationByType.map((t) => `${t.type === 'CASH' ? 'Efectivo' : ASSET_TYPE_LABELS[t.type]} ${formatPercent(t.ratio, false)}`).join(' · ')}
                </Text>
              </Card>
            </>
          ) : null}

          <SectionTitle title="Mis posiciones" />
          <Card style={{ gap: 0, paddingVertical: space.xs }}>
            {pf.holdings.length === 0 ? (
              <Text tone="muted" style={{ paddingVertical: space.md }}>No tienes posiciones abiertas en {pf.currency}. Lo que vendiste aparece en «Actividad».</Text>
            ) : null}
            {pf.holdings.map((h, i) => (
              <View key={h.asset.id}>
                {i > 0 ? <Divider /> : null}
                <HoldingRow holding={h} currency={pf.currency} color={colorOf(h.asset.id)} hidden={hidden} />
              </View>
            ))}
          </Card>
        </View>
      ))}

      {activity.length > 0 ? (
        <>
          <SectionTitle title="Actividad" />
          <Card>
            {activity.map((tx, i) => (
              <View key={tx.id}>
                {i > 0 ? <Divider /> : null}
                <InvestmentRow tx={tx} lookups={data.lookups} today={day} onPress={() => setOpenTx(tx)} />
              </View>
            ))}
          </Card>
        </>
      ) : null}
      <OperationSheet tx={openTx} lookups={data.lookups} onClose={() => setOpenTx(null)} />
      <Text variant="caption" tone="faint">
        Precios de mercado con tu servidor Siena conectado (con retraso según el proveedor); si no, manuales o de tu última operación. Ganancias calculadas con FIFO; no constituyen asesoría fiscal.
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

/** Donut segments: holdings by value (≤ 7, the rest folded into «Otras») plus broker cash. */
function segmentsFor(pf: PortfolioSummary, colorOf: (assetId: string) => string, p: Palette): DonutSegment[] {
  const priced = pf.holdings.filter((h) => h.valuation.marketValueMinor !== null && h.valuation.marketValueMinor > 0n);
  const top = priced.slice(0, 7);
  const rest = priced.slice(7);
  const segments: DonutSegment[] = top.map((h) => ({
    key: h.asset.id,
    label: h.asset.symbol,
    sublabel: h.asset.name !== h.asset.symbol ? h.asset.name : undefined,
    valueMinor: h.valuation.marketValueMinor!,
    color: colorOf(h.asset.id),
  }));
  if (rest.length > 0) {
    segments.push({ key: 'other', label: `Otras (${rest.length})`, valueMinor: rest.reduce((s, h) => s + h.valuation.marketValueMinor!, 0n), color: p.textMuted });
  }
  if (pf.cashMinor > 0n) segments.push({ key: 'cash', label: 'Efectivo', sublabel: 'Dinero no invertido en el broker', valueMinor: pf.cashMinor, color: p.textFaint });
  return segments;
}

/** One position, GBM-style: ticker and name on the left; shares · value and gain on the right. */
function HoldingRow({ holding, currency, color, hidden }: { holding: Holding; currency: string; color: string; hidden: boolean }) {
  const p = usePalette();
  const { asset, position, valuation } = holding;
  const gain = valuation.unrealizedGainMinor;
  const down = gain !== null && gain < 0n;
  const tone = gain === null ? 'muted' : down ? 'negative' : 'positive';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${asset.symbol}, ${formatQuantity(position.quantity)} acciones. Ver detalle`}
      onPress={() => router.push(`/asset/${asset.symbol}`)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, opacity: pressed ? 0.7 : 1 })}
    >
      <View
        style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: p.surface2, borderWidth: 2, borderColor: color, alignItems: 'center', justifyContent: 'center' }}
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        <Text variant="caption" style={{ fontWeight: '800', letterSpacing: 0.3 }}>{asset.symbol.slice(0, 4)}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="label" numberOfLines={1}>
          {asset.symbol}{asset.isFavorite ? ' ★' : ''}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>{asset.name !== asset.symbol ? asset.name : ASSET_TYPE_LABELS[asset.assetType]}</Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text variant="caption" numberOfLines={1}>
          <Text variant="caption" tone="muted">{formatQuantity(position.quantity)} • </Text>
          {valuation.marketValueMinor !== null ? <Amount minor={valuation.marketValueMinor} currency={currency} variant="label" /> : <Text variant="caption" tone="muted">Sin precio</Text>}
        </Text>
        {gain !== null ? (
          <Text variant="caption" tone={tone}>
            {down ? '↘ ' : '↗ '}
            {hidden ? '**%' : formatPercent(valuation.unrealizedRatio, false)} • <Amount minor={gain < 0n ? -gain : gain} currency={currency} variant="caption" tone={tone} />
          </Text>
        ) : null}
      </View>
      <Icon name="chevron" size={16} color={p.textFaint} />
    </Pressable>
  );
}

/** Details of a recorded operation, with «Corregir» and «Eliminar». */
function OperationSheet({ tx, lookups, onClose }: { tx: InvestmentTransaction | null; lookups: Lookups; onClose: () => void }) {
  const session = useReady();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!tx) return null;
  const asset = tx.assetId ? lookups.assets.get(tx.assetId) : undefined;
  const trade = tx.type === 'BUY' || tx.type === 'SELL';
  const close = () => (setError(null), setConfirm(false), onClose());
  const correct = () => {
    close();
    router.push({
      pathname: tx.type === 'BUY' ? '/investment/buy' : '/investment/sell',
      params: {
        symbol: asset?.symbol ?? '',
        quantity: formatQuantity(tx.quantity!).replace(/,/g, ''),
        price: formatPrice(tx.unitPrice!).replace(/[$,]/g, ''),
        fees: tx.feesMinor > 0n ? formatMinor(tx.feesMinor, tx.currency) : '',
        accountId: tx.accountId,
        date: tx.occurredOn,
        replaces: tx.id,
      },
    } as never);
  };
  const remove = async () => {
    try {
      await session.services.investments.deleteTransaction(session.ctx, tx.id);
      session.refresh();
      toast({ message: 'Operación eliminada' });
      close();
    } catch (e) {
      setConfirm(false);
      setError(errorMessage(e));
    }
  };
  const label = { BUY: 'Compra', SELL: 'Venta', DIVIDEND: 'Dividendo', FEE: 'Comisión', STOCK_SPLIT: 'Split', REVERSE_SPLIT: 'Split inverso' }[tx.type];
  return (
    <>
      <Sheet visible={!confirm} onClose={close} title={`${label} · ${asset?.symbol ?? 'Cuenta'}`}>
        {trade ? (
          <Text>
            {formatQuantity(tx.quantity!)} × {formatPrice(tx.unitPrice!)} = <Amount minor={tx.grossAmountMinor} currency={tx.currency} />
          </Text>
        ) : (
          <Amount minor={tx.grossAmountMinor} currency={tx.currency} />
        )}
        {tx.feesMinor > 0n ? <Text tone="muted">Comisión: <Amount minor={tx.feesMinor} currency={tx.currency} tone="muted" /></Text> : null}
        <Text tone="muted">{formatDay(tx.occurredOn, tx.occurredOn)} · {tx.occurredOn}</Text>
        {error ? <Banner tone="negative">{error}</Banner> : null}
        {trade ? <Button label="Corregir operación" onPress={correct} /> : null}
        <Button kind="danger" label="Eliminar operación" onPress={() => setConfirm(true)} />
      </Sheet>
      <ConfirmSheet
        visible={confirm}
        title="¿Eliminar operación?"
        message="Se recalculan tu posición, costo y efectivo del broker. Si una venta posterior depende de esta compra, no se podrá eliminar."
        confirmLabel="Eliminar"
        onClose={() => setConfirm(false)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
