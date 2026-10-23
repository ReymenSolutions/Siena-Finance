import type { WatchItem } from '@siena/domain';
import { distanceToTarget, followedMix, studyProgress, watchStatus } from '@siena/domain';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useData, useReady } from '../data/session';
import { checkWatchlist, watchPrices } from '../features/watchlist';
import { useTickerLookup } from '../features/market';
import { TickerSuggestions } from '../features/ticker-suggestions';
import { HowToChoose } from '../features/stock-study';
import { Banner, Button, Card, EmptyState, Field, Input, Loading, Row, Screen, Text } from '../ui/primitives';
import { space } from '../ui/theme';

type Prices = Awaited<ReturnType<typeof watchPrices>>;

const fmt = (n: number | null, d = 2) => (n === null ? '—' : n.toLocaleString('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d }));

/** «Acciones a monitorear»: the stocks you follow, with how far each is from the price you want to buy or sell at. */
export default function Watchlist() {
  const session = useReady();
  const { data: items } = useData((s) => s.services.watchlist.list(s.ctx));
  const [prices, setPrices] = useState<Prices>(new Map());
  const [symbol, setSymbol] = useState('');
  const [priceError, setPriceError] = useState<string | null>(null);
  const lookup = useTickerLookup(symbol, { search: true });

  const key = items?.map((i) => i.symbol).join(',') ?? '';
  useEffect(() => {
    if (!items || items.length === 0) return;
    let live = true;
    void watchPrices(items, setPriceError).then(async (p) => {
      if (!live) return;
      setPrices(p);
      // Opening the list is also a check: a target reached while the app was closed is announced now.
      if ((await checkWatchlist(session.services, session.ctx)) > 0) session.refresh();
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!items) return <Screen back title="Acciones a monitorear"><Loading /></Screen>;
  const open = (s: string) => router.push({ pathname: '/stock/[symbol]', params: { symbol: s } } as never);
  const ordered = [...items].sort((a, b) => Number(watchStatus(b, prices.get(b.symbol)?.price ?? null) !== 'WATCHING') - Number(watchStatus(a, prices.get(a.symbol)?.price ?? null) !== 'WATCHING') || a.symbol.localeCompare(b.symbol));

  return (
    <Screen back title="Acciones a monitorear">
      <Text tone="muted">Sigue acciones que aún no compras. Pon el precio al que quieres comprar o vender y Siena te avisa en la campana cuando llegue.</Text>
      <HowToChoose />
      <Card>
        <Field label="Agregar una acción" hint={lookup.paired === false ? 'Conecta tu servidor Siena para ver precios y recibir avisos.' : undefined}>
          <Input value={symbol} onChangeText={(t) => setSymbol(t.toUpperCase().replace(/[^A-Z0-9.\-^=]/g, ''))} placeholder="NVDA, VST, WALMEX.MX" autoCapitalize="characters" accessibilityLabel="Símbolo de la acción" />
        </Field>
        {symbol.length > 0 ? (
          <TickerSuggestions
            query={symbol}
            options={lookup.matches.map((m) => ({ symbol: m.symbol, name: m.name ?? m.symbol, detail: [m.exchange, m.type].filter(Boolean).join(' · ') || null, mine: false, match: m }))}
            searching={lookup.searching}
            failed={lookup.searchFailed}
            paired={lookup.paired}
            onPick={(o) => open(o.symbol)}
          />
        ) : null}
        {symbol.length > 0 ? <Button label={`Abrir ${symbol}`} onPress={() => open(symbol)} /> : null}
      </Card>
      {items.length === 0 ? <EmptyState title="Tu lista está vacía." message="Busca una acción arriba para ver su gráfica, su lectura guiada y fijar tus precios de compra y venta." /> : null}
      {prices.size === 0 && items.length > 0 ? <Banner tone="warning">Sin precios por ahora{priceError ? `: ${priceError}` : '.'}</Banner> : null}
      {(() => {
        const mix = followedMix(items);
        const line = (label: string, rows: [string, number][]) => (rows.length ? `${label}: ${rows.map(([k, n]) => `${k} (${n})`).join(', ')}` : null);
        const lines = [line('Países', mix.country), line('Sectores', mix.sector), line('Tamaño', mix.capTier)].filter(Boolean);
        return lines.length ? <Card><Text variant="label">Cómo se reparte tu lista</Text>{lines.map((l) => <Text key={l} variant="caption" tone="muted">{l}</Text>)}</Card> : null;
      })()}
      {ordered.map((i) => <WatchRow key={i.id} item={i} price={prices.get(i.symbol)} onPress={() => open(i.symbol)} />)}
    </Screen>
  );
}

function WatchRow({ item, price, onPress }: { item: WatchItem; price: { price: number; changePercent: number | null } | undefined; onPress: () => void }) {
  const p = price?.price ?? null;
  const status = watchStatus(item, p);
  const toBuy = distanceToTarget(p, item.buyBelow);
  const toSell = distanceToTarget(p, item.sellAbove);
  return (
    <Card onPress={onPress} accessibilityLabel={`${item.symbol}, ${p === null ? 'sin precio' : fmt(p)}`}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="heading">{item.symbol}</Text>
        <Text variant="heading">{p === null ? '—' : `${fmt(p)} ${item.currency}`}</Text>
      </Row>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="caption" tone="muted" numberOfLines={1}>{item.name}</Text>
        {price?.changePercent != null ? <Text variant="caption" tone={price.changePercent >= 0 ? 'positive' : 'negative'}>{`${price.changePercent >= 0 ? '+' : ''}${price.changePercent.toFixed(2)}% hoy`}</Text> : null}
      </Row>
      {status === 'BUY_ZONE' ? <Text tone="positive">En tu precio de compra ({fmt(item.buyBelow)})</Text> : null}
      {status === 'SELL_ZONE' ? <Text tone="warning">En tu precio de venta ({fmt(item.sellAbove)})</Text> : null}
      {status === 'WATCHING' ? (
        <Row gap={space.lg} style={{ flexWrap: 'wrap' }}>
          {item.buyBelow !== null ? <Text variant="caption" tone="muted">Compra: {fmt(item.buyBelow)}{toBuy !== null ? ` (${toBuy.toFixed(1)}%)` : ''}</Text> : null}
          {item.sellAbove !== null ? <Text variant="caption" tone="muted">Venta: {fmt(item.sellAbove)}{toSell !== null ? ` (+${toSell.toFixed(1)}%)` : ''}</Text> : null}
          {item.buyBelow === null && item.sellAbove === null ? <Text variant="caption" tone="faint">Sin precios objetivo: toca para fijarlos.</Text> : null}
        </Row>
      ) : null}
      <Text variant="caption" tone="faint">Estudio: {studyProgress(item.study).done} de {studyProgress(item.study).total} puntos</Text>
      {status !== 'WATCHING' ? (
        <Row gap={space.sm}>
          <Button label={status === 'BUY_ZONE' ? 'Comprar' : 'Vender'} onPress={() => router.push({ pathname: status === 'BUY_ZONE' ? '/investment/buy' : '/investment/sell', params: { symbol: item.symbol } } as never)} style={{ flex: 1 }} />
        </Row>
      ) : null}
    </Card>
  );
}
