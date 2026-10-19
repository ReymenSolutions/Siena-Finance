import type { DateRange } from '@siena/domain';
import { addDays, addMonths, endOfWeek, monthRange, quarterRange, rangeLength, startOfWeek } from '@siena/domain';
import { useState } from 'react';
import { View } from 'react-native';
import { formatDayMonth, formatMoney, formatMonth, formatPercent, formatShortDate } from '../data/format';
import { useData, useReady } from '../data/session';
import { today } from '../features/lookups';
import { Amount } from '../ui/money';
import { BarList, ChartCard, chartColors, ColumnChart, LineChart } from '../ui/charts';
import { Card, Chip, LoadFailed, Loading, Row, Screen, SectionTitle, Segmented, Text } from '../ui/primitives';
import { usePalette } from '../ui/theme';

type Period = 'week' | 'month' | 'quarter' | 'year';

function rangeFor(period: Period, anchor: string): DateRange {
  switch (period) {
    case 'week':
      return { start: startOfWeek(anchor), end: endOfWeek(anchor) };
    case 'month':
      return monthRange(anchor);
    case 'quarter':
      return quarterRange(anchor);
    case 'year':
      return { start: `${anchor.slice(0, 4)}-01-01`, end: `${anchor.slice(0, 4)}-12-31` };
  }
}

/** Statistics (spec §42–§44, §89): real numbers from the financial engine. */
export default function Stats() {
  const session = useReady();
  const day = today();
  const [period, setPeriod] = useState<Period>('month');
  const [offset, setOffset] = useState(0);
  const anchor = period === 'month' ? addMonths(day, offset) : period === 'year' ? addMonths(day, offset * 12) : period === 'quarter' ? addMonths(day, offset * 3) : addMonths(day, 0);
  const range = rangeFor(period, period === 'week' ? addMonths(day, 0) : anchor);
  const { data, error: dataError, reload: reloadData } = useData((s) => s.services.finance.statistics(s.ctx, range, day), [range.start, range.end, day]);
  const base = session.workspace.baseCurrency;
  const title = period === 'month' ? formatMonth(range.start) : `${formatShortDate(range.start)} – ${formatShortDate(range.end)}`;

  return (
    <Screen back title="Estadísticas">
      <Segmented
        options={[{ value: 'week', label: 'Semana' }, { value: 'month', label: 'Mes' }, { value: 'quarter', label: 'Trimestre' }, { value: 'year', label: 'Año' }]}
        value={period}
        onChange={(v) => (setPeriod(v), setOffset(0))}
      />
      {period !== 'week' ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <Chip label="‹ Anterior" onPress={() => setOffset((o) => o - 1)} />
          <Text variant="heading">{title}</Text>
          <Chip label="Siguiente ›" onPress={() => setOffset((o) => Math.min(0, o + 1))} />
        </Row>
      ) : (
        <Text variant="heading">{title}</Text>
      )}
      {!data ? (
        dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />
      ) : (
        <>
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <View>
                <Text variant="caption" tone="muted">Ingresos</Text>
                <Amount minor={data.summary.incomeMinor} currency={base} signed variant="heading" tone="positive" />
              </View>
              <View>
                <Text variant="caption" tone="muted">Gastos</Text>
                <Amount minor={-data.summary.expenseMinor} currency={base} signed variant="heading" />
              </View>
              <View>
                <Text variant="caption" tone="muted">Flujo neto</Text>
                <Amount minor={data.summary.netMinor} currency={base} signed variant="heading" tone={data.summary.netMinor < 0n ? 'negative' : 'positive'} />
              </View>
            </Row>
            {data.summary.previous ? (
              <Text variant="caption" tone="muted">
                Periodo anterior: <Amount minor={data.summary.previous.expenseMinor} currency={base} variant="caption" tone="muted" /> en gastos
                {data.summary.expenseChangeRatio !== null ? ` (${formatPercent(data.summary.expenseChangeRatio)})` : ''}.
              </Text>
            ) : null}
            <Text variant="caption" tone="muted">
              Promedio diario: <Amount minor={data.summary.dailyAverageMinor} currency={base} variant="caption" tone="muted" />
            </Text>
            {data.summary.unconvertedCount > 0 ? <Text variant="caption" tone="warning">{data.summary.unconvertedCount} movimiento(s) en otra moneda sin tipo de cambio no se incluyen.</Text> : null}
          </Card>

          <StatsCharts range={range} day={day} period={period} data={data} currency={base} />

          {data.summary.byMerchant.length > 0 ? (
            <>
              <SectionTitle title="Comercios principales" />
              <Card>
                {data.summary.byMerchant.slice(0, 8).map((m) => (
                  <Row key={m.key} style={{ justifyContent: 'space-between' }}>
                    <Text>{m.label} <Text variant="caption" tone="faint">×{m.count}</Text></Text>
                    <Amount minor={m.amountMinor} currency={base} />
                  </Row>
                ))}
              </Card>
            </>
          ) : null}

          {data.contributions.size > 0 || data.previousContributions.size > 0 ? (
            <>
              <SectionTitle title="Aportaciones a inversiones" />
              <Card>
                {[...new Set([...data.contributions.keys(), ...data.previousContributions.keys()])].map((cur) => (
                  <Row key={cur} style={{ justifyContent: 'space-between' }}>
                    <Text tone="muted">Este mes vs. anterior</Text>
                    <Text>
                      <Amount minor={data.contributions.get(cur) ?? 0n} currency={cur} /> · <Amount minor={data.previousContributions.get(cur) ?? 0n} currency={cur} tone="muted" />
                    </Text>
                  </Row>
                ))}
              </Card>
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

type Statistics = Awaited<ReturnType<ReturnType<typeof useReady>['services']['finance']['statistics']>>;

const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * The four charts: Balance futuro (month view), Tendencia de gastos,
 * Ingresos vs gastos and Gastos por categoría. Every value is also in the
 * «Ver datos» table under each chart.
 */
function StatsCharts({ range, day, period, data, currency }: { range: DateRange; day: string; period: Period; data: Statistics; currency: string }) {
  const p = usePalette();
  const c = chartColors(p);
  const money = (m: bigint) => formatMoney(m, currency);
  const month = period === 'month';
  const { data: overview } = useData((s) => (month ? s.services.finance.periodOverview(s.ctx, range.start, day) : Promise.resolve(null)), [month, range.start, day]);

  // Balance futuro.
  const traj = overview?.trajectory ?? [];
  const current = overview?.status === 'current';
  const balanceSeries = [
    { label: 'Registrado', color: c.main, values: traj.map((t) => t.actualMinor) },
    ...(current ? [{ label: 'Proyección', color: c.main, dashed: true, values: traj.map((t) => t.projectedMinor) }] : []),
  ];
  const end = overview?.projection?.projectedEndMinor ?? null;

  // Tendencia de gastos: running total vs the previous period, by day number.
  const days = rangeLength(range);
  const dayLabels = Array.from({ length: days }, (_, i) => formatDayMonth(addDays(range.start, i)));
  const trendCurrent = Array.from({ length: days }, (_, i) => data.trend.current[i] ?? null);
  const trendPrevious = Array.from({ length: days }, (_, i) => data.trend.previous[i] ?? data.trend.previous[data.trend.previous.length - 1] ?? null);
  const hasTrend = data.trend.current.some((v) => v !== 0n) || data.trend.previous.some((v) => v !== 0n);

  // Ingresos vs gastos, last 6 months.
  const groups = data.series.map((s) => ({
    label: MONTHS_SHORT[Number(s.month.slice(5, 7)) - 1] ?? s.month,
    long: formatMonth(s.month),
    values: [s.incomeMinor, s.expenseMinor > 0n ? s.expenseMinor : 0n],
  }));

  // Gastos por categoría: top 6 + «Otras».
  const cats = data.summary.byCategory.filter((b) => b.amountMinor > 0n);
  const top = cats.slice(0, 6);
  const rest = cats.slice(6);
  const restTotal = rest.reduce((sum, b) => sum + b.amountMinor, 0n);
  const bars = [
    ...top.map((b) => ({ key: b.key, label: b.label, amountMinor: b.amountMinor, share: formatPercent(b.ratio, false) })),
    ...(restTotal > 0n
      ? [{ key: 'other', label: `Otras (${rest.length})`, amountMinor: restTotal, share: formatPercent(data.summary.expenseMinor > 0n ? Number(restTotal) / Number(data.summary.expenseMinor) : null, false) }]
      : []),
  ];

  return (
    <>
      {month && overview && overview.status !== 'future' ? (
        <ChartCard
          title="Balance futuro"
          subtitle={
            current && end !== null
              ? `Dinero disponible día a día. Si sigues a este ritmo, cierras el mes con ${money(end)}.`
              : 'Dinero disponible al final de cada día del mes.'
          }
          table={{
            head: ['Día', 'Registrado', ...(current ? ['Proyección'] : [])],
            rows: traj.map((t) => [formatDayMonth(t.date), t.actualMinor === null ? '—' : money(t.actualMinor), ...(current ? [t.projectedMinor === null ? '—' : money(t.projectedMinor)] : [])]),
          }}
        >
          <LineChart series={balanceSeries} labels={traj.map((t) => formatDayMonth(t.date))} currency={currency} accessibilityLabel="Gráfica de balance futuro. Toca y desliza para ver cada día." />
          {current && overview.projection?.lowConfidence ? <Text variant="caption" tone="muted">Aún hay pocos días de datos: la proyección puede cambiar.</Text> : null}
        </ChartCard>
      ) : null}

      <ChartCard
        title="Tendencia de gastos"
        subtitle="Gasto acumulado en el periodo contra el periodo anterior."
        empty={hasTrend ? null : 'Sin gastos en este periodo ni en el anterior.'}
        table={{
          head: ['Día', 'Este periodo', 'Anterior'],
          rows: dayLabels.map((l, i) => [l, trendCurrent[i] === null ? '—' : money(trendCurrent[i]!), trendPrevious[i] === null ? '—' : money(trendPrevious[i]!)]),
        }}
      >
        <LineChart
          zeroBased
          series={[
            { label: 'Este periodo', color: c.main, values: trendCurrent },
            { label: 'Periodo anterior', color: c.muted, values: trendPrevious },
          ]}
          labels={dayLabels}
          currency={currency}
          accessibilityLabel="Gráfica de tendencia de gastos. Toca y desliza para ver cada día."
        />
      </ChartCard>

      <ChartCard
        title="Ingresos vs gastos"
        subtitle="Últimos 6 meses. Toca un mes para ver sus cifras."
        table={{ head: ['Mes', 'Ingresos', 'Gastos'], rows: data.series.map((s) => [formatMonth(s.month), money(s.incomeMinor), money(s.expenseMinor)]) }}
      >
        <ColumnChart
          groups={groups}
          series={[
            { label: 'Ingresos', color: c.income },
            { label: 'Gastos', color: c.expense },
          ]}
          currency={currency}
          accessibilityLabel="Gráfica de ingresos contra gastos de los últimos 6 meses."
        />
      </ChartCard>

      <ChartCard
        title="Gastos por categoría"
        subtitle={cats.length ? `${money(data.summary.expenseMinor)} en total en el periodo.` : undefined}
        empty={bars.length ? null : 'Sin gastos en este periodo.'}
      >
        <BarList items={bars} currency={currency} color={c.main} />
      </ChartCard>
    </>
  );
}
