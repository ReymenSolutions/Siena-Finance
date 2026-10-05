import type { ReactNode } from 'react';
import { useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { Platform, Pressable, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { formatMoney } from '../data/format';
import { useSession } from '../data/session';
import { Card, Row, Text } from './primitives';
import type { Palette } from './theme';
import { space, usePalette } from './theme';

/**
 * Chart colors. Validated with the dataviz palette checks (lightness band,
 * chroma, colour-blind separation, ≥3:1 on the card surface) in both modes:
 *   light  #587300 · #2a78d6 · #eb6834  on #FFFFFF
 *   dark   #76A31A · #3987e5 · #d95926  on #171A1C
 * `main` is the brand lime stepped into the band; income/expense are the
 * blue/orange pair (never the green/red status colours, which mean good/bad).
 */
export function chartColors(p: Palette) {
  const dark = p.scheme === 'dark';
  return {
    main: dark ? '#76A31A' : '#587300',
    income: dark ? '#3987e5' : '#2a78d6',
    expense: dark ? '#d95926' : '#eb6834',
    /** De-emphasis (previous period). */
    muted: p.textFaint,
    grid: p.border,
    surface: p.surface,
  };
}

const PLOT_LEFT = 46;
/** Axis text in the UI sans (react-native-svg falls back to a serif on web). */
const AXIS_FONT = Platform.OS === 'web' ? 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' : undefined;
const AXIS_H = 20;

/** "$12.5k", "$1.2M", "-$800"; masked under privacy. */
function useCompact() {
  const { prefs } = useSession();
  return (minor: number) => {
    if (prefs.privacy !== 'normal') return '$•••';
    const v = minor / 100;
    const a = Math.abs(v);
    const sign = v < 0 ? '-' : '';
    if (a >= 1_000_000) return `${sign}$${trim(a / 1_000_000)}M`;
    if (a >= 1_000) return `${sign}$${trim(a / 1_000)}k`;
    return `${sign}$${Math.round(a)}`;
  };
}

function trim(n: number): string {
  return (n >= 100 ? n.toFixed(0) : n.toFixed(1)).replace(/\.0$/, '');
}

function useMoney(currency: string) {
  const { prefs } = useSession();
  return (minor: bigint | null) => (minor === null ? '—' : prefs.privacy !== 'normal' ? '$****' : formatMoney(minor, currency));
}

/** Clean ticks (0 / 5k / 10k …) covering [min, max]. */
function niceScale(min: number, max: number, count = 4, integers = false): { lo: number; hi: number; ticks: number[] } {
  if (min === max) {
    const pad = Math.abs(max) || 100_00;
    min -= pad / 2;
    max += pad / 2;
  }
  const raw = (max - min) / (count - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = (((integers ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10]).find((m) => m * mag >= raw) ?? 10) * mag);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(t);
  return { lo, hi, ticks };
}

function useWidth(): [number, (e: LayoutChangeEvent) => void] {
  const [w, setW] = useState(0);
  return [w, (e) => setW(Math.round(e.nativeEvent.layout.width))];
}

/** Legend: line keys for lines, square swatches for bars. Text stays in text colours. */
function Legend({ items }: { items: { label: string; color: string; kind: 'line' | 'dashed' | 'bar' }[] }) {
  return (
    <Row gap={space.lg} style={{ flexWrap: 'wrap' }}>
      {items.map((i) => (
        <Row key={i.label} gap={6} style={{ alignItems: 'center' }}>
          <Svg width={16} height={10}>
            {i.kind === 'bar' ? (
              <Rect x={3} y={0} width={10} height={10} rx={2} fill={i.color} />
            ) : (
              <Line x1={0} y1={5} x2={16} y2={5} stroke={i.color} strokeWidth={2} strokeLinecap="round" strokeDasharray={i.kind === 'dashed' ? '4 3' : undefined} />
            )}
          </Svg>
          <Text variant="caption" tone="muted">{i.label}</Text>
        </Row>
      ))}
    </Row>
  );
}

/**
 * Card around a chart: title, one-line context, the chart and a «Ver datos»
 * table (the accessible twin — every value is reachable without touching).
 */
export function ChartCard({
  title,
  subtitle,
  children,
  table,
  empty,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  table?: { head: string[]; rows: string[][] };
  empty?: string | null;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <Card style={{ gap: space.md }}>
      <View style={{ gap: 2 }}>
        <Text variant="heading">{title}</Text>
        {subtitle ? <Text variant="caption" tone="muted">{subtitle}</Text> : null}
      </View>
      {empty ? <Text tone="muted">{empty}</Text> : children}
      {table && !empty ? (
        <>
          <Pressable accessibilityRole="button" accessibilityLabel={showTable ? `Ocultar datos de ${title}` : `Ver datos de ${title}`} onPress={() => setShowTable((v) => !v)} hitSlop={8}>
            <Text variant="caption" tone="accent">{showTable ? 'Ocultar datos' : 'Ver datos'}</Text>
          </Pressable>
          {showTable ? <DataTable head={table.head} rows={table.rows} /> : null}
        </>
      ) : null}
    </Card>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: string[][] }) {
  const p = usePalette();
  const cell = (text: string, i: number, strong = false) => (
    <Text key={i} variant="caption" tone={strong ? 'muted' : 'default'} style={{ flex: i === 0 ? 1.2 : 1, textAlign: i === 0 ? 'left' : 'right', fontVariant: ['tabular-nums'] }}>
      {text}
    </Text>
  );
  return (
    <View accessibilityRole="summary">
      <Row style={{ paddingBottom: 6, borderBottomWidth: 1, borderColor: p.border }}>{head.map((h, i) => cell(h, i, true))}</Row>
      {rows.map((r, j) => (
        <Row key={j} style={{ paddingVertical: 5, borderBottomWidth: j === rows.length - 1 ? 0 : 1, borderColor: p.border }}>
          {r.map((c, i) => cell(c, i))}
        </Row>
      ))}
    </View>
  );
}

export interface LineSeries {
  readonly label: string;
  readonly color: string;
  readonly values: readonly (bigint | null)[];
  readonly dashed?: boolean;
}

/**
 * Line chart with a touch crosshair: touching (or dragging) snaps to the
 * nearest day and the readout above lists every series at that day.
 * Without a touch, the readout shows the last point of the first series.
 */
export function LineChart({
  series,
  labels,
  currency,
  height = 150,
  zeroBased = false,
  accessibilityLabel,
}: {
  series: readonly LineSeries[];
  /** One label per index (e.g. "15 sep"); ticks show first, middle and last. */
  labels: readonly string[];
  currency: string;
  height?: number;
  zeroBased?: boolean;
  accessibilityLabel: string;
}) {
  const p = usePalette();
  const c = chartColors(p);
  const compact = useCompact();
  const money = useMoney(currency);
  const [width, onLayout] = useWidth();
  const [sel, setSel] = useState<number | null>(null);
  const n = labels.length;

  const all = series.flatMap((s) => s.values.filter((v): v is bigint => v !== null).map(Number));
  const { lo, hi, ticks } = niceScale(zeroBased ? Math.min(0, ...all) : Math.min(...all), Math.max(...all, zeroBased ? 1 : -Infinity));
  const plotW = Math.max(1, width - PLOT_LEFT - 8);
  const x = (i: number) => PLOT_LEFT + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v: number) => 6 + (1 - (v - lo) / (hi - lo || 1)) * (height - 12);

  const path = (values: readonly (bigint | null)[]) => {
    let d = '';
    let pen = false;
    values.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(Number(v)).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  const pick = (px: number) => {
    if (n === 0) return;
    const i = Math.round(((px - PLOT_LEFT) / plotW) * (n - 1));
    setSel(Math.max(0, Math.min(n - 1, i)));
  };

  // Readout: the touched day, or the last point of the first series (today).
  const lastIndex = (vals: readonly (bigint | null)[]) => {
    for (let i = vals.length - 1; i >= 0; i--) if (vals[i] !== null) return i;
    return -1;
  };
  const at = sel ?? lastIndex(series[0]?.values ?? []);
  const tickIdx = n <= 2 ? [...Array(n).keys()] : [0, Math.floor((n - 1) / 2), n - 1];

  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', gap: space.lg, minHeight: 38, alignItems: 'flex-end', flexWrap: 'wrap' }} accessibilityLiveRegion="polite">
        <Text variant="caption" tone="muted" style={{ width: '100%' }}>{labels[at] ?? ''}</Text>
        {series.map((s) =>
          s.values[at] !== null && s.values[at] !== undefined ? (
            <Row key={s.label} gap={6} style={{ alignItems: 'center' }}>
              <View style={{ width: 10, height: 2, borderRadius: 1, backgroundColor: s.color }} />
              <Text variant="label" style={{ fontVariant: ['tabular-nums'] }}>{money(s.values[at] ?? null)}</Text>
              <Text variant="caption" tone="muted">{s.label}</Text>
            </Row>
          ) : null,
        )}
      </View>
      <View
        onLayout={onLayout}
        accessible
        accessibilityLabel={accessibilityLabel}
        style={{ height: height + AXIS_H }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => true}
        onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
        onResponderMove={(e) => pick(e.nativeEvent.locationX)}
      >
        {width > 0 ? (
          <Svg width={width} height={height + AXIS_H}>
            {ticks.map((t) => (
              <Line key={`g${t}`} x1={PLOT_LEFT} x2={width - 8} y1={y(t)} y2={y(t)} stroke={c.grid} strokeWidth={1} />
            ))}
            {ticks.map((t) => (
              <SvgText key={`t${t}`} x={PLOT_LEFT - 6} y={y(t) + 3.5} fontSize={10} fontFamily={AXIS_FONT} fill={p.textMuted} textAnchor="end">
                {compact(t)}
              </SvgText>
            ))}
            {tickIdx.map((i) => (
              <SvgText key={`x${i}`} x={x(i)} y={height + 14} fontSize={10} fontFamily={AXIS_FONT} fill={p.textMuted} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>
                {labels[i]}
              </SvgText>
            ))}
            {series.map((s) => (
              <Path key={s.label} d={path(s.values)} stroke={s.color} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dashed ? '5 4' : undefined} />
            ))}
            {at >= 0 && at < n ? (
              <>
                {sel !== null ? <Line x1={x(at)} x2={x(at)} y1={4} y2={height - 2} stroke={p.textFaint} strokeWidth={1} /> : null}
                {series.map((s) => {
                  const v = s.values[at];
                  return v === null || v === undefined ? null : <Circle key={s.label} cx={x(at)} cy={y(Number(v))} r={4.5} fill={s.color} stroke={c.surface} strokeWidth={2} />;
                })}
              </>
            ) : null}
          </Svg>
        ) : null}
      </View>
      {series.length > 1 ? <Legend items={series.map((s) => ({ label: s.label, color: s.color, kind: s.dashed ? 'dashed' : 'line' }))} /> : null}
    </View>
  );
}

/** Rounded data-end, square at the baseline. */
function columnPath(x: number, top: number, w: number, base: number): string {
  const h = base - top;
  const r = Math.min(4, w / 2, h);
  return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${base}Z`;
}

/**
 * Grouped columns (e.g. ingresos vs gastos per month). Tapping a group shows
 * its values in the readout; bars ≤ 14px with a 2px gap inside the group.
 */
export function ColumnChart({
  groups,
  series,
  currency,
  height = 150,
  accessibilityLabel,
  initial,
  counts = false,
}: {
  /** `label` under the group (empty: none, for crowded axes); `long` in the readout. */
  groups: readonly { label: string; long: string; values: readonly bigint[] }[];
  series: readonly { label: string; color: string }[];
  currency: string;
  height?: number;
  accessibilityLabel: string;
  initial?: number;
  /** The values are counts (people, orders), not money. */
  counts?: boolean;
}) {
  const p = usePalette();
  const c = chartColors(p);
  const compact = useCompact();
  const moneyFmt = useMoney(currency);
  const money = counts ? (v: bigint | null) => (v === null ? '—' : String(Number(v))) : moneyFmt;
  const [width, onLayout] = useWidth();
  const [sel, setSel] = useState<number>(initial ?? groups.length - 1);
  const max = Math.max(1, ...groups.flatMap((g) => g.values.map((v) => Math.max(0, Number(v)))));
  const { hi, ticks } = niceScale(0, max, counts ? Math.min(4, max + 1) : 4, counts);
  const plotW = Math.max(1, width - PLOT_LEFT - 8);
  const band = plotW / Math.max(1, groups.length);
  const barW = Math.min(14, (band * 0.7 - 2 * (series.length - 1)) / series.length);
  const groupW = barW * series.length + 2 * (series.length - 1);
  const y = (v: number) => 6 + (1 - v / (hi || 1)) * (height - 12);
  const base = y(0);
  const g = groups[sel];

  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', gap: space.lg, minHeight: 38, alignItems: 'flex-end', flexWrap: 'wrap' }} accessibilityLiveRegion="polite">
        <Text variant="caption" tone="muted" style={{ width: '100%' }}>{g?.long ?? ''}</Text>
        {g
          ? series.map((s, i) => (
              <Row key={s.label} gap={6} style={{ alignItems: 'center' }}>
                <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: s.color }} />
                <Text variant="label" style={{ fontVariant: ['tabular-nums'] }}>{money(g.values[i] ?? 0n)}</Text>
                <Text variant="caption" tone="muted">{s.label}</Text>
              </Row>
            ))
          : null}
      </View>
      <View onLayout={onLayout} accessible accessibilityLabel={accessibilityLabel} style={{ height: height + AXIS_H }}>
        {width > 0 ? (
          <Svg width={width} height={height + AXIS_H}>
            {ticks.map((t) => (
              <Line key={`g${t}`} x1={PLOT_LEFT} x2={width - 8} y1={y(t)} y2={y(t)} stroke={c.grid} strokeWidth={1} />
            ))}
            {ticks.map((t) => (
              <SvgText key={`t${t}`} x={PLOT_LEFT - 6} y={y(t) + 3.5} fontSize={10} fontFamily={AXIS_FONT} fill={p.textMuted} textAnchor="end">
                {counts ? String(Math.round(t)) : compact(t)}
              </SvgText>
            ))}
            {sel >= 0 && sel < groups.length ? <Rect x={PLOT_LEFT + sel * band + 2} y={2} width={band - 4} height={height - 2} rx={6} fill={p.surface2} /> : null}
            {groups.map((grp, gi) => {
              const x0 = PLOT_LEFT + gi * band + (band - groupW) / 2;
              return (
                <G key={gi}>
                  {grp.values.map((v, si) => {
                    const n = Math.max(0, Number(v));
                    if (n === 0) return null;
                    const top = Math.min(base - 2, y(n));
                    return <Path key={si} d={columnPath(x0 + si * (barW + 2), top, barW, base)} fill={series[si]?.color} />;
                  })}
                  {grp.label ? (
                    <SvgText x={PLOT_LEFT + gi * band + band / 2} y={height + 14} fontSize={10} fontFamily={AXIS_FONT} fill={gi === sel ? p.text : p.textMuted} fontWeight={gi === sel ? '700' : '400'} textAnchor="middle">
                      {grp.label}
                    </SvgText>
                  ) : null}
                </G>
              );
            })}
          </Svg>
        ) : null}
        {/* Hit targets: the whole band, not just the painted bars. */}
        <Row style={{ position: 'absolute', left: PLOT_LEFT, top: 0, width: plotW, height: height + AXIS_H }}>
          {groups.map((grp, gi) => (
            <Pressable key={gi} style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={`Ver ${grp.long}`} onPress={() => setSel(gi)} />
          ))}
        </Row>
      </View>
      <Legend items={series.map((s) => ({ label: s.label, color: s.color, kind: 'bar' }))} />
    </View>
  );
}

/**
 * Horizontal bars for a breakdown (one series, one colour): label and value
 * above each bar, bar length relative to the largest item.
 */
export function BarList({
  items,
  currency,
  color,
}: {
  items: readonly { key: string; label: string; amountMinor: bigint; share: string }[];
  currency: string;
  color: string;
}) {
  const p = usePalette();
  const money = useMoney(currency);
  const max = items.reduce((m, i) => (i.amountMinor > m ? i.amountMinor : m), 1n);
  return (
    <View style={{ gap: space.md }}>
      {items.map((i) => (
        <View key={i.key} style={{ gap: 5 }} accessible accessibilityLabel={`${i.label}: ${money(i.amountMinor)}, ${i.share}`}>
          <Row style={{ justifyContent: 'space-between' }} gap={space.sm}>
            <Text numberOfLines={1} style={{ flex: 1 }}>{i.label}</Text>
            <Text variant="label" style={{ fontVariant: ['tabular-nums'] }}>{money(i.amountMinor)}</Text>
            <Text variant="caption" tone="muted" style={{ width: 44, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{i.share}</Text>
          </Row>
          <View style={{ height: 10, borderRadius: 4, backgroundColor: p.surface2 }}>
            <View
              style={{
                width: `${Math.max(1.5, (Number(i.amountMinor) / Number(max)) * 100)}%`,
                height: 10,
                backgroundColor: color,
                borderTopRightRadius: 4,
                borderBottomRightRadius: 4,
                borderTopLeftRadius: 2,
                borderBottomLeftRadius: 2,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * Categorical palette (dataviz reference instance, validated for colour-blind
 * separation in both modes). Colours follow the entity, never its rank: the
 * caller assigns slots in a stable order (e.g. by when the asset was added).
 */
export function categoricalColors(p: Palette): readonly string[] {
  return p.scheme === 'dark'
    ? ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767']
    : ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#e34948'];
}

export interface DonutSegment {
  readonly key: string;
  readonly label: string;
  readonly sublabel?: string;
  readonly valueMinor: bigint;
  readonly color: string;
}

/**
 * Part-to-whole donut (≤ 8 segments + cash) with a legend that doubles as the
 * table: every segment shows its value and percentage. Tapping a segment or a
 * legend row puts it in the centre.
 */
export function DonutChart({ segments, currency, totalLabel = 'Total' }: { segments: readonly DonutSegment[]; currency: string; totalLabel?: string }) {
  const p = usePalette();
  const money = useMoney(currency);
  const { prefs } = useSession();
  const [sel, setSel] = useState<string | null>(null);
  const total = segments.reduce((s, x) => s + (x.valueMinor > 0n ? x.valueMinor : 0n), 0n);
  const size = 184;
  const stroke = 22;
  const r = (size - stroke) / 2;
  const cx = size / 2;
  const pct = (v: bigint) => (total > 0n ? Number((v * 10000n) / total) / 100 : 0);
  const fmtPct = (v: bigint) => `${pct(v).toFixed(pct(v) >= 10 ? 1 : 2).replace(/\.?0+$/, '')}%`;
  const arc = (a0: number, a1: number) => {
    const p0 = [cx + r * Math.sin(a0), cx - r * Math.cos(a0)];
    const p1 = [cx + r * Math.sin(a1), cx - r * Math.cos(a1)];
    return `M${p0[0]},${p0[1]} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p1[0]},${p1[1]}`;
  };
  const gap = segments.length > 1 ? 2 / r : 0; // 2px surface gap between segments
  const shown = segments.filter((s) => s.valueMinor > 0n);
  const sweeps = shown.map((s) => (total > 0n ? (Number(s.valueMinor) / Number(total)) * Math.PI * 2 : 0));
  const arcs = shown.map((s, i) => {
    const start = sweeps.slice(0, i).reduce((a, b) => a + b, 0);
    const sweep = sweeps[i]!;
    return { s, a0: start + gap / 2, a1: start + sweep - gap / 2, full: sweep >= Math.PI * 2 - 1e-6 };
  });
  const focus = segments.find((s) => s.key === sel) ?? null;

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ alignItems: 'center' }}>
        <View style={{ width: size, height: size }} accessible accessibilityLabel={`Distribución: ${segments.map((s) => `${s.label} ${fmtPct(s.valueMinor)}`).join(', ')}`}>
          <Svg width={size} height={size}>
            <Circle cx={cx} cy={cx} r={r} stroke={p.surface2} strokeWidth={stroke} fill="none" />
            {arcs.map(({ s, a0, a1, full }) =>
              full ? (
                <Circle key={s.key} cx={cx} cy={cx} r={r} stroke={s.color} strokeWidth={stroke} fill="none" onPress={() => setSel(s.key)} />
              ) : a1 > a0 ? (
                <Path
                  key={s.key}
                  d={arc(a0, a1)}
                  stroke={s.color}
                  strokeWidth={sel === s.key ? stroke + 4 : stroke}
                  strokeOpacity={sel && sel !== s.key ? 0.45 : 1}
                  fill="none"
                  onPress={() => setSel(sel === s.key ? null : s.key)}
                />
              ) : null,
            )}
          </Svg>
          <View pointerEvents="none" style={{ position: 'absolute', left: stroke + 6, right: stroke + 6, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <Text variant="caption" tone="muted" numberOfLines={1}>{focus ? focus.label : totalLabel}</Text>
            <Text variant="heading" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
              {focus ? (prefs.privacy === 'normal' ? fmtPct(focus.valueMinor) : '**%') : money(total)}
            </Text>
            {focus ? <Text variant="caption" tone="muted" numberOfLines={1}>{money(focus.valueMinor)}</Text> : null}
          </View>
        </View>
      </View>
      <View style={{ gap: 2 }}>
        {segments.map((s) => (
          <Pressable
            key={s.key}
            accessibilityRole="button"
            accessibilityLabel={`${s.label}: ${fmtPct(s.valueMinor)}, ${money(s.valueMinor)}`}
            onPress={() => setSel(sel === s.key ? null : s.key)}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 7, paddingHorizontal: 6, borderRadius: 10, backgroundColor: sel === s.key || pressed ? p.surface2 : 'transparent' })}
          >
            <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: s.color }} />
            <View style={{ flex: 1 }}>
              <Text variant="label" numberOfLines={1}>{s.label}</Text>
              {s.sublabel ? <Text variant="caption" tone="muted" numberOfLines={1}>{s.sublabel}</Text> : null}
            </View>
            <Text variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>{money(s.valueMinor)}</Text>
            <Text variant="label" style={{ width: 58, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{prefs.privacy === 'normal' ? fmtPct(s.valueMinor) : '**%'}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
