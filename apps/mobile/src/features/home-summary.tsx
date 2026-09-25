import type { NetWorth, PeriodOverview } from '@siena/domain';
import { NET_WORTH_GROUP_LABELS, addMonths, startOfMonth } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { formatMonth, formatShortDate } from '../data/format';
import { useReady } from '../data/session';
import { Sheet } from '../ui/feedback';
import { Icon } from '../ui/Icon';
import { Amount } from '../ui/money';
import { Card, Divider, IconButton, ProgressBar, Row, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** ‹ Septiembre 2026 › — moving changes every figure below, not just the label. */
export function PeriodSelector({ month, onChange, earliest, latest }: { month: string; onChange: (m: string) => void; earliest: string; latest: string }) {
  const p = usePalette();
  const prev = startOfMonth(addMonths(month as never, -1));
  const next = startOfMonth(addMonths(month as never, 1));
  const canPrev = prev >= earliest;
  const canNext = next <= latest;
  const label = capitalize(formatMonth(month as never));
  return (
    <Row style={{ justifyContent: 'center' }} gap={space.xs}>
      <View style={{ opacity: canPrev ? 1 : 0.3 }} pointerEvents={canPrev ? 'auto' : 'none'}>
        <IconButton icon="back" label="Mes anterior" onPress={() => onChange(prev)} color={p.textMuted} />
      </View>
      <Text variant="label" accessibilityRole="header" style={{ minWidth: 150, textAlign: 'center', letterSpacing: 1 }}>
        {label.toUpperCase()}
      </Text>
      <View style={{ opacity: canNext ? 1 : 0.3 }} pointerEvents={canNext ? 'auto' : 'none'}>
        <IconButton icon="chevron" label="Mes siguiente" onPress={() => onChange(next)} color={p.textMuted} />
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

/** Balance disponible, saldo anterior, disponible %, ingresos y gastos of the selected month. */
export function BalanceCard({ o }: { o: PeriodOverview }) {
  const p = usePalette();
  const [explain, setExplain] = useState(false);
  const c = o.baseCurrency;
  const up = o.changeMinor >= 0n;
  // Ink on the accent: accentText (#1D2022) on lime is ~13:1; softened tones stay above 4.5:1.
  const ink = p.accentText;
  const inkSoft = 'rgba(29,32,34,0.72)';
  const inkTrack = 'rgba(29,32,34,0.16)';
  const tile = 'rgba(29,32,34,0.08)';
  return (
    <>
      {/* The hero card wears the accent: dark ink on lime in both themes (same pairing as the primary button). */}
      <Card
        onPress={() => setExplain(true)}
        accessibilityLabel="Balance disponible. Ver cómo se calculó"
        style={{ gap: space.md, backgroundColor: p.accent, borderColor: p.accent }}
      >
        <Row style={{ justifyContent: 'space-between' }}>
          <Eyebrow color={inkSoft}>Balance disponible</Eyebrow>
          <Icon name="chevron" size={16} color={inkSoft} />
        </Row>
        <Amount minor={o.balanceMinor} currency={c} variant="display" style={{ color: ink }} />
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" style={{ color: inkSoft }}>
            Saldo anterior <Amount minor={o.openingMinor} currency={c} variant="caption" style={{ color: inkSoft }} />
          </Text>
          {o.changeMinor !== 0n ? (
            <Text variant="caption" style={{ color: ink, fontWeight: '700' }}>
              {up ? '▲ ' : '▼ '}
              <Amount minor={o.changeMinor} currency={c} variant="caption" style={{ color: ink, fontWeight: '700' }} signed />
            </Text>
          ) : null}
        </Row>
        {o.availableRatio !== null ? (
          <View style={{ gap: 6 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Eyebrow color={inkSoft}>Disponible</Eyebrow>
              <Text variant="label" style={{ color: ink }}>{Math.round(o.availableRatio * 100)}%</Text>
            </Row>
            <ProgressBar value={o.availableRatio} trackColor={inkTrack} fillColor={ink} />
          </View>
        ) : null}
        <Row gap={space.sm} style={{ alignItems: 'stretch' }}>
          <View style={{ flex: 1, backgroundColor: tile, borderRadius: radius.md, padding: space.md, gap: 4 }}>
            <Row gap={6}>
              <Icon name="trend" size={14} color={ink} />
              <Eyebrow color={inkSoft}>Ingresos</Eyebrow>
            </Row>
            <Amount minor={o.incomeMinor} currency={c} variant="heading" style={{ color: ink }} signed />
          </View>
          <View style={{ flex: 1, backgroundColor: tile, borderRadius: radius.md, padding: space.md, gap: 4 }}>
            <Row gap={6}>
              <View style={{ transform: [{ scaleY: -1 }] }}>
                <Icon name="trend" size={14} color={ink} />
              </View>
              <Eyebrow color={inkSoft}>Gastos</Eyebrow>
            </Row>
            <Amount minor={-o.expenseMinor} currency={c} variant="heading" style={{ color: ink }} signed />
          </View>
        </Row>
        {o.unconvertedCount > 0 ? (
          <Text variant="caption" style={{ color: ink }}>{o.unconvertedCount} movimiento(s) o cuenta(s) en otra moneda sin tipo de cambio no se incluyen.</Text>
        ) : null}
      </Card>
      <Sheet visible={explain} onClose={() => setExplain(false)} title="¿Cómo se calculó?">
        <Line label="Saldo anterior" minor={o.openingMinor} currency={c} plain sub="Dinero líquido al cierre del mes anterior" />
        <Line label="Ingresos" minor={o.incomeMinor} currency={c} />
        <Line label="Gastos" minor={-o.expenseMinor} currency={c} sub="Netos de reembolsos, incluidos los de tarjeta" />
        {o.otherMinor !== 0n ? (
          <Line label="Otros movimientos" minor={o.otherMinor} currency={c} sub="Tarjetas aún no pagadas, transferencias a ahorro o inversión, ajustes y saldos iniciales" />
        ) : null}
        <Divider />
        <Line label="Balance disponible" minor={o.balanceMinor} currency={c} strong />
        <Text variant="caption" tone="muted">
          Es el dinero en tus cuentas líquidas (efectivo, débito, bancos y wallets) al cierre del periodo. Tu patrimonio, que incluye ahorro e inversiones, se muestra aparte.
        </Text>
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
      <Card>
        <Eyebrow>Seguro para gastar</Eyebrow>
        <Text tone="muted">
          {o.status === 'past'
            ? 'Este periodo ya cerró. Seguro para gastar se calcula durante el mes en curso.'
            : 'Este periodo aún no empieza. Seguro para gastar se calcula durante el mes en curso.'}
        </Text>
      </Card>
    );
  }
  const proj = o.projection;
  return (
    <>
      <Card onPress={() => router.push('/safe-to-spend')} accessibilityLabel="Seguro para gastar. Ver cálculo" style={{ gap: space.sm }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Eyebrow>Seguro para gastar</Eyebrow>
          <Text variant="caption" tone="accent">¿Cómo se calculó?</Text>
        </Row>
        <Amount minor={s.monthMinor} currency={c} variant="title" tone="positive" />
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
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: pressed ? p.border : p.surface2 })}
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
      </Card>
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
