import type { ChartPoint, ChartRange, ExtendedQuote, PriceChart } from '@siena/domain';
import { CHART_RANGES, CHART_GLOSSARY, guidedReading, technicals } from '@siena/domain';
import type { ReadingPoint, Tone } from '@siena/domain';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Card, Chip, ChipGroup, Divider, Row, Text } from '../ui/primitives';
import { space, usePalette } from '../ui/theme';
import { kv } from '../data/kv';
import { PriceArea, pointLabel } from './price-area';
import { isPaired, marketCall } from './shortcuts-relay';

const RANGE_LABELS: Record<ChartRange, string> = { '1D': '1D', '1W': '1S', '1M': '1M', '3M': '3M', '1Y': '1A', '5Y': '5A' };
const CHART_OPEN = 'siena.stock.chartOpen';
type Tab = 'summary' | 'technicals' | 'guide';
type Loaded = { readonly key: string; readonly chart: PriceChart | null };

const num = (n: number | null | undefined, digits = 2) => (n == null ? '—' : n.toLocaleString('es-MX', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
const pct = (n: number | null) => (n == null ? '—' : `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`);
const volume = (n: number | null) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(2)} M` : n.toLocaleString('es-MX'));

const TONE_LABELS: Record<Tone, string> = { positive: 'A favor', neutral: 'Neutral', negative: 'En contra' };

/** One point of the reading: what it says, and (on tap) how it was worked out, step by step. */
function Point({ point }: { point: ReadingPoint }) {
  const p = usePalette();
  const [open, setOpen] = useState(false);
  const color = point.tone === 'positive' ? p.positive : point.tone === 'negative' ? p.negative : p.textMuted;
  return (
    <View style={{ gap: space.xs, borderLeftWidth: 3, borderLeftColor: color, paddingLeft: space.md }}>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Text variant="label">{point.title}</Text>
        <Text variant="caption" style={{ color }}>{TONE_LABELS[point.tone]}</Text>
      </Row>
      <Text variant="heading">{point.value}</Text>
      <Text tone="muted">{point.reading}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`¿Cómo se calculó ${point.title}?`} onPress={() => setOpen((v) => !v)}>
        <Text variant="caption" tone="accent">{open ? 'Ocultar el cálculo' : '¿Cómo se calculó?'}</Text>
      </Pressable>
      {open ? point.how.map((step, i) => <Text key={i} variant="caption" tone="muted">{i + 1}. {step}</Text>) : null}
    </View>
  );
}

/** «Lectura guiada»: the price history in plain words, each point with its working so a newcomer can learn to repeat it. */
function Guide({ loaded, reading }: { loaded: boolean; reading: ReturnType<typeof guidedReading> | null }) {
  const [help, setHelp] = useState(false);
  if (!reading) return <Text tone="muted">{loaded ? 'Todavía no hay suficiente historial de precios para una lectura.' : 'Cargando el historial de un año…'}</Text>;
  return (
    <View style={{ gap: space.lg }}>
      {reading.points.map((point) => <Point key={point.id} point={point} />)}
      <Card>
        <Text variant="label">Lectura conjunta</Text>
        <Text>{reading.summary}</Text>
      </Card>
      <Pressable accessibilityRole="button" accessibilityLabel="Cómo leer esta gráfica" onPress={() => setHelp((v) => !v)}>
        <Text tone="accent">{help ? 'Ocultar: cómo leer esta gráfica' : 'Cómo leer esta gráfica'}</Text>
      </Pressable>
      {help ? CHART_GLOSSARY.map((g) => <View key={g.term}><Text variant="label">{g.term}</Text><Text variant="caption" tone="muted">{g.meaning}</Text></View>) : null}
      <Text variant="caption" tone="faint">{reading.disclaimer}</Text>
    </View>
  );
}

/** An answer from an older server (or an error body) has no series: treat it as «no chart». */
const valid = (c: unknown): c is PriceChart => !!c && Array.isArray((c as PriceChart).points) && typeof (c as PriceChart).price === 'number' && !!(c as PriceChart).stats;

/**
 * Price, day change, area chart with ranges and a Resumen/Técnicos table (GBM-style). Data comes from the Siena
 * server; when the device is not paired or the server has no chart, nothing is drawn.
 */
export function StockChart({ symbol }: { symbol: string }) {
  const p = usePalette();
  const [range, setRange] = useState<ChartRange>('1D');
  const [tab, setTab] = useState<Tab>('summary');
  const [paired, setPaired] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [year, setYear] = useState<PriceChart | null>(null);
  const [scrub, setScrub] = useState<ChartPoint | null>(null);
  // Show or hide the chart itself (the person's choice is remembered on this device).
  const [showChart, setShowChart] = useState(() => {
    try {
      return kv.getItemSync(CHART_OPEN) !== '0';
    } catch {
      return true;
    }
  });
  const toggleChart = () => {
    setShowChart((v) => {
      try {
        kv.setItemSync(CHART_OPEN, v ? '0' : '1');
      } catch {
        // Only a convenience: the choice still applies for this visit.
      }
      return !v;
    });
    setScrub(null);
  };
  const key = `${symbol}:${range}`;

  useEffect(() => {
    let live = true;
    void isPaired().then((ok) => live && setPaired(ok));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!paired) return;
    let live = true;
    const get = (r: ChartRange) => marketCall<{ chart?: PriceChart }>(`/chart?symbol=${encodeURIComponent(symbol)}&range=${r}`).then((res) => (valid(res.chart) ? res.chart : null), () => null);
    void get(range).then((chart) => live && setLoaded({ key, chart }));
    return () => {
      live = false;
    };
  }, [paired, symbol, range, key]);

  useEffect(() => {
    if (!paired || tab === 'summary' || year) return;
    let live = true;
    void marketCall<{ chart?: PriceChart }>(`/chart?symbol=${encodeURIComponent(symbol)}&range=1Y`).then((res) => live && setYear(valid(res.chart) ? res.chart : null), () => undefined);
    return () => {
      live = false;
    };
  }, [paired, tab, symbol, year]);

  if (!paired) return null;
  const chart = loaded?.key === key ? loaded.chart : null;
  if (loaded && loaded.key === key && !chart) return <Card><Text variant="label">Gráfica no disponible</Text><Text variant="caption" tone="muted">El servidor no pudo traer el historial de {symbol} ahora mismo. Se reintenta al volver a entrar.</Text></Card>;
  const closes = chart?.points.map((x) => x.c) ?? [];
  // The day's change is against yesterday's close; longer ranges compare with where the range starts.
  const base = chart ? (range === '1D' ? (chart.previousClose ?? closes[0] ?? 0) : (closes[0] ?? 0)) : 0;
  const shown = scrub?.c ?? chart?.price ?? null;
  const change = shown !== null && base ? shown - base : null;
  const ratio = change != null && base ? (change / base) * 100 : null;
  const up = (change ?? 0) >= 0;
  const color = up ? p.positive : p.negative;
  const s = chart?.stats;
  const t = year ? technicals(year.points) : null;
  const rows: [string, string][] =
    tab === 'guide'
      ? []
      : tab === 'summary'
      ? [
          ['Cierre anterior', num(s?.previousClose)],
          ['Apertura', num(s?.open)],
          ['Mínimo del día', num(s?.dayLow)],
          ['Máximo del día', num(s?.dayHigh)],
          ['Mínimo 52 semanas', num(s?.yearLow)],
          ['Máximo 52 semanas', num(s?.yearHigh)],
          ['Volumen', volume(s?.volume ?? null)],
        ]
      : [
          ['Promedio móvil 20 días', num(t?.sma20)],
          ['Promedio móvil 50 días', num(t?.sma50)],
          ['Promedio móvil 200 días', num(t?.sma200)],
          ['RSI (14)', num(t?.rsi14, 1)],
          ['Cambio 1 mes', pct(t?.change1m ?? null)],
          ['Cambio 3 meses', pct(t?.change3m ?? null)],
          ['Cambio 1 año', pct(t?.change1y ?? null)],
          ['Volatilidad anual (30 d)', t?.volatility30 == null ? '—' : `${t.volatility30.toFixed(1)}%`],
        ];

  return (
    <Card>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: showChart }} accessibilityLabel={showChart ? 'Ocultar la gráfica y las estadísticas' : 'Mostrar la gráfica y las estadísticas'} onPress={toggleChart} hitSlop={8}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="label">{showChart ? 'Gráfica y estadísticas' : `Gráfica y estadísticas · ${symbol}`}</Text>
          <Text variant="caption" tone="accent">{showChart ? 'Ocultar ▲' : 'Mostrar ▼'}</Text>
        </Row>
      </Pressable>
      {showChart ? (
        <>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <View>
          <Text variant="title">{shown !== null && chart ? `${num(shown)} ${chart.currency}` : '—'}</Text>
          {scrub && chart ? <Text variant="caption" tone="muted">{pointLabel(scrub.t, range)}</Text> : s?.name ? <Text variant="caption" tone="muted">{s.name}{s.exchange ? ` · ${s.exchange}` : ''}</Text> : null}
        </View>
        {change != null ? <Text style={{ color }}>{`${up ? '+' : ''}${num(change)} (${pct(ratio)})`}</Text> : null}
      </Row>
      {chart?.extended ? <ExtendedPrice quote={chart.extended} currency={chart.currency} /> : null}
      {chart && closes.length > 1 ? (
        <>
          <PriceArea points={chart.points} range={range} color={color} previousClose={chart.previousClose} onScrub={setScrub} />
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="caption" tone="faint">{pointLabel(chart.points[0]!.t, range).split(',')[0]!.toUpperCase()}</Text>
            <Text variant="caption" tone="faint">HOY</Text>
          </Row>
        </>
      ) : <View style={{ height: 190 }} />}
      <ChipGroup>
        {CHART_RANGES.map((r) => <Chip key={r} label={RANGE_LABELS[r]} selected={range === r} onPress={() => (setRange(r), setScrub(null))} />)}
      </ChipGroup>
      <ChipGroup>
        <Chip label="Resumen" selected={tab === 'summary'} onPress={() => setTab('summary')} />
        <Chip label="Técnicos" selected={tab === 'technicals'} onPress={() => setTab('technicals')} />
        <Chip label="Lectura guiada" selected={tab === 'guide'} onPress={() => setTab('guide')} />
      </ChipGroup>
      {tab === 'guide' ? <Guide loaded={!!year} reading={t ? guidedReading(t, chart?.stats ?? null) : null} /> : null}
      {rows.map(([label, value], i) => (
        <View key={label}>
          {i > 0 ? <Divider /> : null}
          <Row style={{ justifyContent: 'space-between', paddingVertical: space.xs }}>
            <Text tone="muted">{label}</Text>
            <Text>{value}</Text>
          </Row>
        </View>
      ))}
      <Text variant="caption" tone="muted">{chart ? `Fuente: ${chart.source}. Datos con posible retraso; no es asesoría.` : 'Cargando…'}</Text>
        </>
      ) : null}
    </Card>
  );
}

/** The price after the close or before the open, apart from the regular price: «Después del cierre 167.40 USD +1.14 (+0.69%)». */
function ExtendedPrice({ quote, currency }: { quote: ExtendedQuote; currency: string }) {
  const p = usePalette();
  const up = quote.change >= 0;
  const time = new Date(quote.asOf).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: true });
  return (
    <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
      <Text variant="caption" tone="muted">{quote.session === 'POST' ? 'Después del cierre' : 'Antes de la apertura'} · {time}</Text>
      <Text variant="caption" style={{ color: up ? p.positive : p.negative }}>
        {`${num(quote.price)} ${currency}  ${up ? '+' : ''}${num(quote.change)} (${pct(quote.changePercent)})`}
      </Text>
    </Row>
  );
}
