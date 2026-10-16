import type { NetWorth, PeriodOverview } from '@siena/domain';
import { LiquidityAccounts } from './liquidity';
import type { PeriodGranularity } from '@siena/domain';
import { formatMinor } from '@siena/domain';
import { NET_WORTH_GROUP_LABELS, addDays, periodRange } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { formatMonth, formatShortDate } from '../data/format';
import { useReady } from '../data/session';
import { Sheet } from '../ui/feedback';
import { Icon } from '../ui/Icon';
import { Amount } from '../ui/money';
import { Card, Divider, IconButton, Row, Text } from '../ui/primitives';
import { heroInk } from '../ui/premium';
import { GlassPanel, HeroProgress, HeroSurface, PremiumCard } from '../ui/surfaces';
import { radius, space, usePalette } from '../ui/theme';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Day of the month of a «AAAA-MM-DD» date, without the leading zero. */
const dayOf = (d: string) => String(Number(d.slice(8, 10)));

/** «1–15 Octubre 2026» for a fortnight, «Octubre 2026» for a month. */
export function periodLabel(granularity: PeriodGranularity, anchor: string): string {
  const range = periodRange(granularity, anchor as never);
  const month = capitalize(formatMonth(range.start));
  return granularity === 'FORTNIGHT' ? `${dayOf(range.start)}–${dayOf(range.end)} ${month}` : month;
}

/** The anchor day of the period before / after the one that contains `anchor`. */
export function shiftPeriod(granularity: PeriodGranularity, anchor: string, by: -1 | 1): string {
  const range = periodRange(granularity, anchor as never);
  return by < 0 ? addDays(range.start, -1) : addDays(range.end, 1);
}

/** ‹ Septiembre 2026 › (or ‹ 16–30 Septiembre 2026 ›) — moving changes every figure below, not just the label. */
export function PeriodSelector({ anchor, granularity, onChange, earliest, latest }: { anchor: string; granularity: PeriodGranularity; onChange: (anchor: string) => void; earliest: string; latest: string }) {
  const p = usePalette();
  const prev = shiftPeriod(granularity, anchor, -1);
  const next = shiftPeriod(granularity, anchor, 1);
  const canPrev = periodRange(granularity, prev as never).end >= earliest;
  const canNext = periodRange(granularity, next as never).start <= latest;
  const label = periodLabel(granularity, anchor);
  return (
    <Row style={{ justifyContent: 'center' }} gap={space.xs}>
      <View style={{ opacity: canPrev ? 1 : 0.3 }} pointerEvents={canPrev ? 'auto' : 'none'}>
        <IconButton icon="back" label={granularity === 'FORTNIGHT' ? 'Quincena anterior' : 'Mes anterior'} onPress={() => onChange(prev)} color={p.textMuted} />
      </View>
      <Text variant="label" accessibilityRole="header" style={{ minWidth: 170, textAlign: 'center', letterSpacing: 1 }}>
        {label.toUpperCase()}
      </Text>
      <View style={{ opacity: canNext ? 1 : 0.3 }} pointerEvents={canNext ? 'auto' : 'none'}>
        <IconButton icon="chevron" label={granularity === 'FORTNIGHT' ? 'Quincena siguiente' : 'Mes siguiente'} onPress={() => onChange(next)} color={p.textMuted} />
      </View>
    </Row>
  );
}

function Eyebrow({ children, tone = 'muted', color }: { children: string; tone?: 'muted' | 'accent'; color?: string }) {
  return (
    <Text variant="caption" tone={tone} style={{ letterSpacing: 1.2, fontWeight: '700', ...(color ? { color } : {}) }}>
      {children.toUpperCase()}
    </Text>
  );
}

function Line({ label, minor, currency, strong, sub, plain }: { label: string; minor: bigint; currency: string; strong?: boolean; sub?: string; plain?: boolean }) {
  return (
    <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
      <View style={{ flex: 1 }}>
        <Text variant={strong ? 'heading' : 'body'}>{label}</Text>
        {sub ? <Text variant="caption" tone="muted">{sub}</Text> : null}
      </View>
      <Amount minor={minor} currency={currency} variant={strong ? 'heading' : 'body'} signed={!strong && !plain} />
    </Row>
  );
}

/** Balance disponible, saldo anterior, disponible %, ingresos y gastos of the selected month (or fortnight). */
export function BalanceCard({ o, onBreakdown }: { o: PeriodOverview; onBreakdown?: (kind: 'income' | 'expense') => void }) {
  const [explain, setExplain] = useState(false);
  const c = o.baseCurrency;
  const up = o.changeMinor >= 0n;
  const ink = heroInk.strong;
  const soft = heroInk.soft;
  return (
    <>
      {/* Hero: Siena gradient with glass finish; charcoal ink keeps every figure legible. */}
      <HeroSurface onPress={() => setExplain(true)} accessibilityLabel="Balance disponible. Ver cómo se calculó">
        <Row style={{ justifyContent: 'space-between' }}>
          <Eyebrow color={ink}>Balance disponible</Eyebrow>
          <Icon name="chevron" size={16} color={soft} />
        </Row>
        <Amount minor={o.balanceMinor} currency={c} variant="display" style={{ color: ink, fontSize: 40, fontWeight: '800', letterSpacing: -1.2 }} />
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" style={{ color: soft }}>
            Saldo anterior <Amount minor={o.openingMinor} currency={c} variant="caption" style={{ color: soft }} />
          </Text>
          {o.changeMinor !== 0n ? (
            <Row gap={4} style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.28)' }}>
              <Text variant="caption" style={{ color: ink, fontSize: 10 }}>{up ? '▲' : '▼'}</Text>
              <Amount minor={o.changeMinor} currency={c} variant="caption" style={{ color: ink, fontWeight: '700' }} signed />
            </Row>
          ) : null}
        </Row>
        {o.availableRatio !== null ? (
          <View style={{ gap: 8 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Eyebrow color={soft}>Disponible</Eyebrow>
              <Text variant="label" style={{ color: ink, fontWeight: '800' }}>{Math.round(o.availableRatio * 100)}%</Text>
            </Row>
            <HeroProgress value={o.availableRatio} label={`Disponible ${Math.round(o.availableRatio * 100)}%`} />
          </View>
        ) : null}
        <Row gap={space.sm} style={{ alignItems: 'stretch', marginTop: 2 }}>
          <Pressable style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel="Ver el desglose de los ingresos" onPress={() => onBreakdown?.('income')}>
          <GlassPanel>
            <Row gap={6}>
              <Icon name="trend" size={14} color={heroInk.up} />
              <Eyebrow color={soft}>Ingresos</Eyebrow>
            </Row>
            <Amount minor={o.incomeMinor} currency={c} variant="heading" style={{ color: ink, fontWeight: '800' }} signed />
            <Text variant="caption" style={{ color: soft }}>Ver desglose ›</Text>
          </GlassPanel>
          </Pressable>
          <Pressable style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel="Ver el desglose de los gastos" onPress={() => onBreakdown?.('expense')}>
          <GlassPanel>
            <Row gap={6}>
              <View style={{ transform: [{ scaleY: -1 }] }}>
                <Icon name="trend" size={14} color={heroInk.down} />
              </View>
              <Eyebrow color={soft}>Gastos</Eyebrow>
            </Row>
            <Amount minor={-o.expenseMinor} currency={c} variant="heading" style={{ color: ink, fontWeight: '800' }} signed />
            <Text variant="caption" style={{ color: soft }}>Ver desglose ›</Text>
          </GlassPanel>
          </Pressable>
        </Row>
        {o.unconvertedCount > 0 ? (
          <Text variant="caption" style={{ color: ink }}>{o.unconvertedCount} movimiento(s) o cuenta(s) en otra moneda sin tipo de cambio no se incluyen.</Text>
        ) : null}
      </HeroSurface>
      <Sheet visible={explain} onClose={() => setExplain(false)} title="¿Cómo se calculó?">
        <Line label="Saldo anterior" minor={o.openingMinor} currency={c} plain sub="Dinero líquido al cierre del periodo anterior" />
        <Line label="Ingresos" minor={o.incomeMinor} currency={c} />
        <Line label="Gastos" minor={-o.expenseMinor} currency={c} sub={o.debtPaymentsMinor > 0n ? `Netos de reembolsos, incluidos los de tarjeta y ${formatMinor(o.debtPaymentsMinor, c)} de pagos a créditos` : 'Netos de reembolsos, incluidos los de tarjeta'} />
        {o.otherMinor !== 0n ? (
          <Line label="Otros movimientos" minor={o.otherMinor} currency={c} sub="Tarjetas aún no pagadas, transferencias a ahorro o inversión, ajustes y saldos iniciales" />
        ) : null}
        <Divider />
        <Line label="Balance disponible" minor={o.balanceMinor} currency={c} strong />
        <Text variant="caption" tone="muted">
          Es el dinero de las cuentas que elegiste al cierre del periodo. Tu patrimonio, que incluye ahorro e inversiones, se muestra aparte.
        </Text>
        <Divider />
        <LiquidityAccounts />
      </Sheet>
    </>
  );
}

/** Seguro para gastar (current month), with its daily figure and the projection. */
export function SafeToSpendCard({ o }: { o: PeriodOverview }) {
  const p = usePalette();
  const [showProjection, setShowProjection] = useState(false);
  const c = o.baseCurrency;
  const s = o.safeToSpend;
  if (!s) {
    return (
      <PremiumCard>
        <Eyebrow>Seguro para gastar</Eyebrow>
        <Text tone="muted">
          {o.status === 'past'
            ? 'Este periodo ya cerró. Seguro para gastar se calcula durante el mes en curso.'
            : 'Este periodo aún no empieza. Seguro para gastar se calcula durante el mes en curso.'}
        </Text>
      </PremiumCard>
    );
  }
  const proj = o.projection;
  return (
    <>
      <PremiumCard onPress={() => router.push('/safe-to-spend')} accessibilityLabel="Seguro para gastar. Ver cálculo">
        <Row style={{ justifyContent: 'space-between' }}>
          <Eyebrow>Seguro para gastar</Eyebrow>
          <Text variant="caption" tone="accent">¿Cómo se calculó?</Text>
        </Row>
        {/* Accent colour, same as «¿Cómo se calculó?». */}
        <Amount minor={s.monthMinor} currency={c} variant="title" tone="accent" style={{ fontSize: 30, fontWeight: '800', letterSpacing: -0.6 }} />
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>
            <Amount minor={s.todayMinor} currency={c} variant="caption" tone="muted" /> / día · {s.daysLeftInMonth} {s.daysLeftInMonth === 1 ? 'día restante' : 'días restantes'}
          </Text>
          {proj ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ver proyección del fin de mes"
              hitSlop={8}
              onPress={() => setShowProjection(true)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: space.md,
                paddingVertical: 7,
                borderRadius: radius.pill,
                borderWidth: 1,
                borderColor: p.scheme === 'dark' ? 'rgba(255,255,255,0.08)' : p.border,
                backgroundColor: pressed ? p.border : p.scheme === 'dark' ? 'rgba(255,255,255,0.05)' : p.surface2,
              })}
            >
              <Icon name="chart" size={14} color={p.textMuted} />
              <Text variant="caption" tone="muted">Proyección</Text>
            </Pressable>
          ) : null}
        </Row>
        {s.monthMinor === 0n && s.budgetCapacityMinor !== null && s.budgetCapacityMinor <= 0n ? (
          <Text variant="caption" tone="warning">Tu presupuesto «{s.budgetName}» ya se agotó este mes, así que no queda margen seguro para gastar.</Text>
        ) : s.monthMinor === 0n ? (
          <Text variant="caption" tone="warning">Tus compromisos del mes ya cubren todo tu dinero líquido.</Text>
        ) : null}
      </PremiumCard>
      {proj ? (
        <Sheet visible={showProjection} onClose={() => setShowProjection(false)} title="Proyección al fin de mes">
          <Text variant="caption" tone="warning">Estimación, no un resultado seguro: supone que sigues gastando a tu ritmo actual.</Text>
          <Line label="Balance con lo ya registrado" minor={proj.registeredBalanceMinor} currency={c} plain />
          {proj.pendingIncomeMinor !== 0n ? <Line label="Ingresos recurrentes por llegar" minor={proj.pendingIncomeMinor} currency={c} /> : null}
          {proj.pendingPaymentsMinor !== 0n ? <Line label="Pagos recurrentes pendientes" minor={-proj.pendingPaymentsMinor} currency={c} /> : null}
          {proj.scheduledSavingsMinor !== 0n ? <Line label="Ahorro programado" minor={-proj.scheduledSavingsMinor} currency={c} /> : null}
          <Line
            label="Gasto variable estimado"
            minor={-proj.variableSpendMinor}
            currency={c}
            sub={`Tu ritmo diario × ${proj.remainingDays} ${proj.remainingDays === 1 ? 'día' : 'días'} después de hoy`}
          />
          <Text variant="caption" tone="muted">
            Ritmo diario actual: <Amount minor={proj.dailyVariableMinor} currency={c} variant="caption" tone="muted" />
          </Text>
          <Divider />
          <Line label="Balance estimado al cierre" minor={proj.projectedEndMinor} currency={c} strong />
          {proj.lowConfidence ? <Text variant="caption" tone="muted">Con pocos días de datos, la estimación es menos precisa.</Text> : null}
          {proj.budgetOverrun ? (
            <Text variant="caption" tone="warning">
              A este ritmo superarías tu presupuesto «{proj.budgetOverrun.name}» alrededor del {formatShortDate(proj.budgetOverrun.on)}.
            </Text>
          ) : null}
          <Text variant="caption" tone="faint">No incluye pagos de tarjeta ni movimientos que no estén programados.</Text>
        </Sheet>
      ) : null}
    </>
  );
}

/** Patrimonio neto stays available, as a secondary card: activos − pasivos. */
export function NetWorthCard({ netWorth }: { netWorth: NetWorth }) {
  const session = useReady();
  const c = session.workspace.baseCurrency;
  return (
    <Card onPress={() => router.push('/accounts')} accessibilityLabel="Patrimonio neto. Ver cuentas">
      <Row style={{ justifyContent: 'space-between' }}>
        <Eyebrow>Patrimonio neto</Eyebrow>
        <Amount minor={netWorth.netWorthMinor} currency={c} variant="heading" />
      </Row>
      <Text variant="caption" tone="muted">
        Activos <Amount minor={netWorth.assetsMinor} currency={c} variant="caption" tone="muted" /> − Pasivos{' '}
        <Amount minor={netWorth.liabilitiesMinor} currency={c} variant="caption" tone="muted" />
      </Text>
      <Row style={{ flexWrap: 'wrap' }} gap={space.md}>
        {(['LIQUIDITY', 'SAVINGS', 'INVESTMENTS', 'DEBT'] as const)
          .filter((g) => netWorth.groups[g] !== 0n)
          .map((g) => (
            <Text key={g} variant="caption" tone="faint">
              {NET_WORTH_GROUP_LABELS[g]} <Amount minor={netWorth.groups[g]} currency={c} variant="caption" tone="muted" />
            </Text>
          ))}
      </Row>
      {netWorth.unconverted.length > 0 ? (
        <Text variant="caption" tone="warning">{netWorth.unconverted.length} cuenta(s) sin tipo de cambio no se incluyen. Agrégalo en Configuración.</Text>
      ) : null}
    </Card>
  );
}
