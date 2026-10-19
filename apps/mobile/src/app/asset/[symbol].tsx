import { openSienaAgent } from '../../features/siena-agent';
import { currentPrice, positionKey, valuePosition } from '@siena/domain';
import type { InvestmentTransactionId } from '@siena/domain';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../../data/errors';
import { formatDay, formatPercent, formatPrice, formatQuantity, formatTimeAgo } from '../../data/format';
import { useData, useReady } from '../../data/session';
import { buildLookups, today } from '../../features/lookups';
import { marketSourceOf } from '../../features/market';
import { StockChart } from '../../features/stock-chart';
import { InvestmentRow } from '../../features/rows';
import { ConfirmSheet, useToast } from '../../ui/feedback';
import { Amount, QuantityInput } from '../../ui/money';
import { Banner, Button, Card, Divider, Field, IconButton, Input, LoadFailed, Loading, Row, Screen, SectionTitle, Text } from '../../ui/primitives';
import { space } from '../../ui/theme';

/** Position detail (spec §81): lots, cost, gains, history, manual price (spec §95). */
export default function AssetDetail() {
  const { symbol } = useLocalSearchParams<{ symbol: string }>();
  const session = useReady();
  const toast = useToast();
  const day = today();
  const [price, setPrice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<string | null>(null);
  const [splitNew, setSplitNew] = useState('');
  const [splitOld, setSplitOld] = useState('');
  const [confirmSplit, setConfirmSplit] = useState(false);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    const asset = snapshot.assets.find((a) => a.symbol === String(symbol).toUpperCase()) ?? null;
    return { snapshot, asset, lookups: buildLookups(snapshot) };
  }, [symbol]);

  if (!data) return <Screen back title={String(symbol)}>{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const { asset, snapshot } = data;
  if (!asset) return <Screen back title={String(symbol)}><Text tone="muted">No tienes operaciones de este activo.</Text></Screen>;
  const positions = [...snapshot.positions.values()].filter((p) => p.assetId === asset.id);
  const ops = snapshot.investmentTransactions.filter((t) => t.assetId === asset.id).sort((a, b) => b.occurredOn.localeCompare(a.occurredOn));

  const savePrice = async () => {
    setError(null);
    try {
      await session.services.investments.setPrice(session.ctx, asset.symbol, price);
      setPrice('');
      toast({ message: `Precio de ${asset.symbol} actualizado` });
      session.refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen
      back
      title={asset.symbol}
      right={<IconButton icon="spark" label={asset.isFavorite ? 'Quitar de favoritos' : 'Agregar a favoritos'} color={asset.isFavorite ? '#E2A300' : undefined} onPress={() => void session.services.investments.setFavorite(session.ctx, asset.id, !asset.isFavorite).then(session.refresh)} />}
    >
      {session.workspace.kind === "PERSONAL" ? <Button label="Preguntar a Siena" onPress={()=>openSienaAgent({source:"ASSET",mode:"ASSET_RESEARCH",workspaceId:session.workspace.id,assetId:asset.id})}/> : null}
      {asset.name !== asset.symbol ? <Text tone="muted">{asset.name}</Text> : null}
      {asset.assetType === 'STOCK' || asset.assetType === 'ETF' ? <StockChart symbol={asset.symbol} /> : null}
      {positions.map((position) => {
        const quote = currentPrice(position, snapshot.snapshots);
        const v = valuePosition(position, quote);
        const account = data.lookups.accounts.get(position.accountId);
        return (
          <Card key={positionKey(position.accountId, position.assetId)}>
            {position.residualCostMinor > 0n ? (
              <Banner tone="warning">
                Una acción corporativa dejó <Amount minor={position.residualCostMinor} currency={position.currency} variant="caption" /> de costo sin acciones (fracción sin representar). Se conserva aparte: no se suma a ventas ni compras posteriores. Para conciliarla, elimina ese split, registra la venta de la fracción (cash-in-lieu) de tu broker y vuelve a registrar el split.
              </Banner>
            ) : null}
            <Text variant="label" tone="muted">{account?.name}</Text>
            <Row style={{ justifyContent: 'space-between' }}>
              <View>
                <Text variant="caption" tone="muted">Cantidad</Text>
                <Text variant="title">{formatQuantity(position.quantity)}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text variant="caption" tone="muted">Valor</Text>
                {v.marketValueMinor !== null ? <Amount minor={v.marketValueMinor} currency={position.currency} variant="title" /> : <Text>—</Text>}
              </View>
            </Row>
            <Divider />
            {[
              ['Costo promedio', <Text key="a">{session.prefs.privacy === 'normal' ? formatPrice(v.averageCost) : '****'}</Text>],
              ['Capital', <Amount key="c" minor={position.costBasisMinor} currency={position.currency} />],
              ['Precio actual', <Text key="p">{quote ? `${formatPrice(quote.unitPrice)} · ${quote.source === 'LAST_TRADE' ? 'última operación' : quote.source === 'PROVIDER' ? `mercado${marketSourceOf(symbol) ? ` (${marketSourceOf(symbol)})` : ''}, ${formatTimeAgo(quote.asOf).toLowerCase()}` : 'manual'}` : '—'}</Text>],
              ['No realizado', <Text key="u" tone={(v.unrealizedGainMinor ?? 0n) < 0n ? 'negative' : 'positive'}><Amount minor={v.unrealizedGainMinor ?? 0n} currency={position.currency} signed tone={(v.unrealizedGainMinor ?? 0n) < 0n ? 'negative' : 'positive'} /> {session.prefs.privacy === 'normal' ? formatPercent(v.unrealizedRatio) : ''}</Text>],
              ['Realizado', <Amount key="r" minor={position.realizedGainMinor} currency={position.currency} signed />],
              ['Dividendos', <Amount key="d" minor={position.dividendsMinor} currency={position.currency} signed />],
              ['Rendimiento total', v.totalReturnMinor !== null ? <Amount key="t" minor={v.totalReturnMinor} currency={position.currency} signed /> : <Text key="t">—</Text>],
            ].map(([label, node]) => (
              <Row key={label as string} style={{ justifyContent: 'space-between' }}>
                <Text tone="muted">{label as string}</Text>
                {node}
              </Row>
            ))}
            {position.lots.length > 0 ? (
              <>
                <Divider />
                <Text variant="label" tone="muted">Lotes (FIFO)</Text>
                {position.lots.map((lot) => (
                  <Row key={lot.transactionId} style={{ justifyContent: 'space-between' }}>
                    <Text variant="caption">{formatDay(lot.openedOn, day)} · {formatQuantity(lot.quantity)}{lot.quantity !== lot.originalQuantity ? ` de ${formatQuantity(lot.originalQuantity)}` : ''}</Text>
                    <Amount minor={lot.costMinor} currency={position.currency} variant="caption" />
                  </Row>
                ))}
              </>
            ) : null}
          </Card>
        );
      })}

      <Row gap={space.sm}>
        <Button label="Comprar" onPress={() => router.push({ pathname: '/investment/buy', params: { symbol: asset.symbol } } as never)} style={{ flex: 1 }} />
        <Button kind="secondary" label="Vender" onPress={() => router.push({ pathname: '/investment/sell', params: { symbol: asset.symbol } } as never)} style={{ flex: 1 }} />
      </Row>

      <Card>
        <Field label={`Actualizar precio actual (${asset.currency})`} hint="Siena funciona sin proveedor de precios: registra el precio que ves en tu broker.">
          <Row gap={space.sm}>
            <View style={{ flex: 1 }}>
              <QuantityInput value={price} onChange={setPrice} placeholder="239.00" accessibilityLabel="Precio actual" />
            </View>
            <Button label="Guardar" disabled={!price} onPress={savePrice} />
          </Row>
        </Field>
      </Card>
      {error ? <Banner tone="negative">{error}</Banner> : null}

      {positions.length > 0 ? (
        <Card>
          <Field label="Registrar un split" hint="Si la empresa dividió (o agrupó) sus acciones, tu cantidad cambia pero tu inversión no. Ej.: split 3 por 1 → escribe 3 y 1; split inverso 1 por 3 → escribe 1 y 3.">
            <Row gap={space.sm}>
              <View style={{ flex: 1 }}>
                <Input value={splitNew} onChangeText={setSplitNew} keyboardType="number-pad" placeholder="Nuevas" accessibilityLabel="Acciones nuevas del split" />
              </View>
              <Text tone="muted">por</Text>
              <View style={{ flex: 1 }}>
                <Input value={splitOld} onChangeText={setSplitOld} keyboardType="number-pad" placeholder="Antes" accessibilityLabel="Acciones anteriores del split" />
              </View>
              <Button label="Registrar" kind="secondary" disabled={!/^\d+$/.test(splitNew) || !/^\d+$/.test(splitOld)} onPress={() => setConfirmSplit(true)} />
            </Row>
          </Field>
        </Card>
      ) : null}

      <SectionTitle title="Historial" />
      <Text variant="caption" tone="muted">Toca una operación para eliminarla.</Text>
      <Card>
        {ops.map((tx, i) => (
          <View key={tx.id}>
            {i > 0 ? <Divider /> : null}
            <InvestmentRow tx={tx} lookups={data.lookups} today={day} onPress={() => setToDelete(tx.id)} />
          </View>
        ))}
      </Card>
      <ConfirmSheet
        visible={confirmSplit}
        title={`¿Registrar split ${splitNew}:${splitOld} de ${asset.symbol}?`}
        message="Cambia la cantidad de tus acciones y su costo por acción; el costo total no cambia. Confírmalo con tu broker antes de registrarlo. Puedes quitarlo eliminando la operación del historial."
        confirmLabel="Registrar split"
        onClose={() => setConfirmSplit(false)}
        onConfirm={async () => {
          setConfirmSplit(false);
          try {
            for (const position of positions) {
              await session.services.investments.recordSplit(session.ctx, { accountId: position.accountId, symbol: asset.symbol, numerator: Number(splitNew), denominator: Number(splitOld) });
            }
            setSplitNew('');
            setSplitOld('');
            toast({ message: `Split de ${asset.symbol} registrado` });
            session.refresh();
          } catch (e) {
            setError(errorMessage(e));
          }
        }}
      />
      <ConfirmSheet
        visible={toDelete !== null}
        title="¿Eliminar esta operación?"
        message="Se recalcularán posición, lotes, costo promedio y efectivo del broker. Si una venta posterior depende de esta compra, no se permitirá."
        confirmLabel="Eliminar operación"
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          const id = toDelete as InvestmentTransactionId;
          setToDelete(null);
          try {
            await session.services.investments.deleteTransaction(session.ctx, id);
            toast({ message: 'Operación eliminada', action: { label: 'Deshacer', onPress: () => void session.services.investments.restoreTransaction(session.ctx, id).then(session.refresh) } });
            session.refresh();
          } catch (e) {
            setError(errorMessage(e));
          }
        }}
      />
    </Screen>
  );
}
