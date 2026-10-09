import type { ChartPoint, ChartRange } from '@siena/domain';
import { useRef, useState } from 'react';
import type { GestureResponderEvent, LayoutChangeEvent, ViewStyle } from 'react-native';
import { Platform, View } from 'react-native';
import Svg, { Defs, Line, LinearGradient, Path, Rect, Stop, Circle, Text as SvgText } from 'react-native-svg';
import { Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

const HEIGHT = 190;
const AXIS_W = 48;
const XAXIS_H = 20;
const PAD_Y = 10;
const FONT = Platform.OS === 'web' ? 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' : undefined;

const fmtPrice = (n: number) => n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Short tick under the chart: hours for a day, weekdays for a week, dates for months, months and years beyond. */
function tickLabel(t: number, range: ChartRange): string {
  const d = new Date(t * 1000);
  if (range === '1D') return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (range === '1W') return d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric' });
  if (range === '1M' || range === '3M') return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
  if (range === '1Y') return d.toLocaleDateString('es-MX', { month: 'short' });
  return String(d.getFullYear());
}

/** Exact moment of a point, for the cursor: «9 oct, 10:35» for short ranges, «9 oct 2026» for long ones. */
export function pointLabel(t: number, range: ChartRange): string {
  const d = new Date(t * 1000);
  const day = d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: range === '1D' || range === '1W' ? undefined : 'numeric' });
  return range === '1D' || range === '1W' || range === '1M' ? `${day}, ${d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false })}` : day;
}

/**
 * Area chart with a price axis on the right, time ticks below and a cursor: press and drag along the chart to read the
 * exact price and moment of any point (like GBM or Yahoo Finance).
 */
export function PriceArea({ points, range, color, previousClose, onScrub }: { points: readonly ChartPoint[]; range: ChartRange; color: string; previousClose: number | null; onScrub: (point: ChartPoint | null) => void }) {
  const p = usePalette();
  const [width, setWidth] = useState(0);
  // The cursor: held while the finger drags (gone on release), or pinned by a tap (stays until tapped again or the range changes).
  const [sel, setSel] = useState<{ points: readonly ChartPoint[]; i: number; pinned?: boolean } | null>(null);
  const gesture = useRef<{ startX: number; moved: boolean; pinnedAt: number | null }>({ startX: 0, moved: false, pinnedAt: null });
  const cursor = sel && sel.points === points ? sel.i : null;
  const plotW = Math.max(0, width - AXIS_W);
  const plotH = HEIGHT - XAXIS_H;
  const n = points.length;
  const closes = points.map((x) => x.c);
  const min = Math.min(...closes, ...(previousClose && range === '1D' ? [previousClose] : []));
  const max = Math.max(...closes, ...(previousClose && range === '1D' ? [previousClose] : []));
  const span = max - min || 1;
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * plotW : 0);
  const y = (v: number) => PAD_Y + (1 - (v - min) / span) * (plotH - PAD_Y * 2);

  const line = points.map((pt, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(pt.c).toFixed(1)}`).join(' ');
  const area = `${line} L${plotW.toFixed(1)} ${plotH} L0 ${plotH} Z`;
  const yTicks = Array.from({ length: 5 }, (_, i) => min + (span * i) / 4);
  const xTicks = n > 1 ? [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (n - 1))) : [];

  const indexAt = (e: GestureResponderEvent) => Math.max(0, Math.min(n - 1, Math.round((e.nativeEvent.locationX / plotW) * (n - 1))));
  const grant = (e: GestureResponderEvent) => {
    if (plotW <= 0 || n < 2) return;
    gesture.current = { startX: e.nativeEvent.pageX, moved: false, pinnedAt: sel?.pinned && sel.points === points ? sel.i : null };
    const i = indexAt(e);
    setSel({ points, i });
    onScrub(points[i] ?? null);
  };
  const move = (e: GestureResponderEvent) => {
    if (plotW <= 0 || n < 2) return;
    if (Math.abs(e.nativeEvent.pageX - gesture.current.startX) > 6) gesture.current.moved = true;
    const i = indexAt(e);
    setSel({ points, i });
    onScrub(points[i] ?? null);
  };
  const release = (e: GestureResponderEvent) => {
    if (gesture.current.moved) {
      // Dragging only shows the cursor while the finger is down.
      setSel(null);
      onScrub(null);
      return;
    }
    // A tap pins the cursor there; tapping the same spot again lets it go.
    const i = indexAt(e);
    const pinnedAt = gesture.current.pinnedAt;
    if (pinnedAt !== null && Math.abs(pinnedAt - i) <= 1) {
      setSel(null);
      onScrub(null);
    } else {
      setSel({ points, i, pinned: true });
      onScrub(points[i] ?? null);
    }
  };
  const cancel = () => {
    setSel(null);
    onScrub(null);
  };
  const at = cursor !== null ? points[cursor] : null;
  const tipLeft = at ? Math.max(0, Math.min(plotW - 118, x(cursor!) - 59)) : 0;

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: HEIGHT, ...(Platform.OS === 'web' ? ({ touchAction: 'pan-y', userSelect: 'none' } as ViewStyle) : null) }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={grant}
      onResponderMove={move}
      onResponderRelease={release}
      onResponderTerminate={cancel}
      accessibilityLabel="Gráfica de precio. Desliza el dedo para ver el precio exacto de cada momento."
    >
      {plotW > 0 && n > 1 ? (
        <>
          <Svg width={width} height={HEIGHT} pointerEvents="none">
            <Defs>
              <LinearGradient id="stockFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={color} stopOpacity={0.3} />
                <Stop offset="1" stopColor={color} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {yTicks.map((v) => (
              <Line key={v} x1={0} x2={plotW} y1={y(v)} y2={y(v)} stroke={p.border} strokeWidth={0.5} strokeOpacity={0.6} />
            ))}
            <Path d={area} fill="url(#stockFill)" />
            <Path d={line} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" />
            {range === '1D' && previousClose ? <Line x1={0} x2={plotW} y1={y(previousClose)} y2={y(previousClose)} stroke={p.textFaint} strokeWidth={1} strokeDasharray="4 4" /> : null}
            {yTicks.map((v) => (
              <SvgText key={`l${v}`} x={plotW + 6} y={y(v) + 4} fontSize={10} fill={p.textFaint} fontFamily={FONT}>{fmtPrice(v)}</SvgText>
            ))}
            {xTicks.map((i, k) => (
              <SvgText key={`x${i}`} x={x(i)} y={HEIGHT - 5} fontSize={10} fill={p.textFaint} fontFamily={FONT} textAnchor={k === 0 ? 'start' : k === xTicks.length - 1 ? 'end' : 'middle'}>
                {tickLabel(points[i]!.t, range)}
              </SvgText>
            ))}
            {at ? (
              <>
                <Line x1={x(cursor!)} x2={x(cursor!)} y1={0} y2={plotH} stroke={p.textMuted} strokeWidth={1} />
                <Line x1={0} x2={plotW} y1={y(at.c)} y2={y(at.c)} stroke={p.textMuted} strokeWidth={0.5} strokeDasharray="3 3" />
                <Circle cx={x(cursor!)} cy={y(at.c)} r={5} fill={color} stroke={p.surface} strokeWidth={2} />
                <Rect x={plotW + 1} y={y(at.c) - 9} width={AXIS_W - 2} height={18} rx={4} fill={color} />
                <SvgText x={plotW + AXIS_W / 2} y={y(at.c) + 4} fontSize={10} fontWeight="700" fill="#FFFFFF" fontFamily={FONT} textAnchor="middle">{fmtPrice(at.c)}</SvgText>
              </>
            ) : null}
          </Svg>
          {at ? (
            <View pointerEvents="none" style={{ position: 'absolute', top: 2, left: tipLeft, width: 118, backgroundColor: p.surface2, borderRadius: radius.sm, paddingVertical: space.xs, paddingHorizontal: space.sm, borderWidth: 1, borderColor: p.border }}>
              <Text variant="label">{fmtPrice(at.c)}</Text>
              <Text variant="caption" tone="muted">{pointLabel(at.t, range)}</Text>
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
