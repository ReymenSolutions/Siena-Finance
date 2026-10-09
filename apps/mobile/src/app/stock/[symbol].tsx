import type { WatchItem } from '@siena/domain';
import { distanceToTarget, watchStatus } from '@siena/domain';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { errorMessage } from '../../data/errors';
import { useData, useReady } from '../../data/session';
import { useTickerLookup } from '../../features/market';
import { StockChart } from '../../features/stock-chart';
import { StockStudy } from '../../features/stock-study';
import { hapticSuccess, useToast } from '../../ui/feedback';
import { QuantityInput } from '../../ui/money';
import { Banner, Button, Card, Field, Input, Loading, Row, Screen, Text } from '../../ui/primitives';
import { space } from '../../ui/theme';

const num = (v: string): number | null => (v.trim() && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

/** A stock you may not own: its chart and reading, plus the prices you want to buy or sell at («Acciones a monitorear»). */
export default function StockScreen() {
  const { symbol: raw } = useLocalSearchParams<{ symbol: string }>();
  const symbol = String(raw).toUpperCase();
  const session = useReady();
  const toast = useToast();
  const { quote } = useTickerLookup(symbol, { search: false });
  const { data: item } = useData(async (s) => (await s.services.watchlist.list(s.ctx)).find((i) => i.symbol === symbol) ?? null, [symbol]);
  if (item === undefined) return <Screen back title={symbol}><Loading /></Screen>;
  return <Body key={item?.id ?? 'new'} symbol={symbol} item={item} quote={quote} session={session} toast={toast} />;
}

function Body({ symbol, item, quote, session, toast }: { symbol: string; item: WatchItem | null; quote: ReturnType<typeof useTickerLookup>['quote']; session: ReturnType<typeof useReady>; toast: ReturnType<typeof useToast> }) {
  const [buy, setBuy] = useState(item?.buyBelow != null ? String(item.buyBelow) : '');
  const [sell, setSell] = useState(item?.sellAbove != null ? String(item.sellAbove) : '');
  const [note, setNote] = useState(item?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const price = quote ? Number(quote.price) : null;
  const shown = { buyBelow: num(buy), sellAbove: num(sell) };
  const status = watchStatus(shown, price);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (item) await session.services.watchlist.update(session.ctx, item.id, { buyBelow: shown.buyBelow, sellAbove: shown.sellAbove, note });
      else await session.services.watchlist.add(session.ctx, { symbol, name: quote?.name ?? symbol, currency: quote?.currency ?? 'USD', buyBelow: shown.buyBelow, sellAbove: shown.sellAbove, note });
      hapticSuccess();
      toast({ message: item ? 'Objetivos guardados' : `${symbol} agregada a tu lista` });
      session.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!item) return;
    try {
      await session.services.watchlist.remove(session.ctx, item.id);
      toast({ message: `${symbol} quitada de tu lista` });
      session.refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const gap = (target: number | null) => {
    const d = distanceToTarget(price, target);
    return d === null ? null : `${d >= 0 ? '+' : ''}${d.toFixed(1)}% desde el precio actual`;
  };

  return (
    <Screen back title={symbol}>
      {quote?.name ? <Text tone="muted">{quote.name}</Text> : null}
      <StockChart symbol={symbol} />
      {status !== 'WATCHING' ? <Banner tone="accent">{status === 'BUY_ZONE' ? 'Está en tu precio de compra.' : 'Está en tu precio de venta.'}</Banner> : null}
      <Row gap={space.sm}>
        <Button label="Comprar" onPress={() => router.push({ pathname: '/investment/buy', params: { symbol } } as never)} style={{ flex: 1 }} />
        <Button kind="secondary" label="Vender" onPress={() => router.push({ pathname: '/investment/sell', params: { symbol } } as never)} style={{ flex: 1 }} />
      </Row>
      <Card>
        <Text variant="heading">Mis precios objetivo</Text>
        <Text variant="caption" tone="muted">Siena te avisa en la campana cuando el precio llegue. Se revisa cada vez que abres la app o actualizas precios.</Text>
        <Field label={`Comprar si baja a (${quote?.currency ?? 'USD'})`} hint={gap(shown.buyBelow) ?? undefined}>
          <QuantityInput value={buy} onChange={setBuy} placeholder="180.00" accessibilityLabel="Precio de compra" />
        </Field>
        <Field label={`Vender si sube a (${quote?.currency ?? 'USD'})`} hint={gap(shown.sellAbove) ?? undefined}>
          <QuantityInput value={sell} onChange={setSell} placeholder="260.00" accessibilityLabel="Precio de venta" />
        </Field>
        <Field label="Nota (por qué la sigues)">
          <Input value={note} onChangeText={setNote} placeholder="Esperar a que corrija tras resultados" accessibilityLabel="Nota" maxLength={300} />
        </Field>
        {error ? <Banner tone="negative">{error}</Banner> : null}
        <Button label={item ? 'Guardar objetivos' : 'Agregar a monitorear'} busy={busy} onPress={() => void save()} />
        {item ? <Button kind="ghost" label="Quitar de mi lista" onPress={() => void remove()} /> : null}
      </Card>
      {item ? <StockStudy item={item} session={session} /> : <Text variant="caption" tone="muted">Agrégala a tu lista para estudiarla: país, sector, capitalización, giro, crecimiento y valor neto.</Text>}
    </Screen>
  );
}
