import type { DateRange } from '@siena/domain';
import { addMonths, endOfWeek, monthRange, quarterRange, startOfWeek } from '@siena/domain';
import { useState } from 'react';
import { View } from 'react-native';
import { formatMonth, formatPercent, formatShortDate } from '../data/format';
import { useData, useReady } from '../data/session';
import { today } from '../features/lookups';
import { Amount } from '../ui/money';
import { Card, Chip, Loading, ProgressBar, Row, Screen, Segmented, SectionTitle, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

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
  const p = usePalette();
  const day = today();
  const [period, setPeriod] = useState<Period>('month');
  const [offset, setOffset] = useState(0);
  const anchor = period === 'month' ? addMonths(day, offset) : period === 'year' ? addMonths(day, offset * 12) : period === 'quarter' ? addMonths(day, offset * 3) : addMonths(day, 0);
  const range = rangeFor(period, period === 'week' ? addMonths(day, 0) : anchor);
  const { data } = useData((s) => s.services.finance.statistics(s.ctx, range, day), [range.start, range.end, day]);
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
        <Loading />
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

          <SectionTitle title="Por categoría" />
          <Card>
            {data.summary.byCategory.length === 0 ? <Text tone="muted">Sin gastos en este periodo.</Text> : null}
            {data.summary.byCategory.map((c) => (
              <View key={c.key} style={{ gap: 4 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text>{c.label}</Text>
                  <Text tone="muted">
                    <Amount minor={c.amountMinor} currency={base} /> · {formatPercent(c.ratio, false)}
                  </Text>
                </Row>
                <ProgressBar value={c.ratio ?? 0} />
              </View>
            ))}
          </Card>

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

          <SectionTitle title="Últimos 6 meses" />
          <Card>
            <Row style={{ alignItems: 'flex-end', height: 140, justifyContent: 'space-between' }} gap={space.xs}>
              {(() => {
                const max = data.series.reduce((m, s) => [m, s.expenseMinor, s.incomeMinor].reduce((a, b) => (b > a ? b : a)), 1n);
                return data.series.map((s) => (
                  <View key={s.month} style={{ flex: 1, alignItems: 'center', gap: 4 }} accessibilityLabel={`${formatMonth(s.month)}`}>
                    <Row gap={2} style={{ alignItems: 'flex-end', height: 110 }}>
                      <View style={{ width: 10, height: Math.max(2, Math.min(1, Number(s.incomeMinor) / Number(max)) * 110), backgroundColor: p.positive, borderRadius: radius.sm, opacity: 0.7 }} />
                      <View style={{ width: 10, height: Math.max(2, Math.min(1, Math.max(0, Number(s.expenseMinor)) / Number(max)) * 110), backgroundColor: p.accent, borderRadius: radius.sm }} />
                    </Row>
                    <Text variant="caption" tone="muted">{formatMonth(s.month).slice(0, 3)}</Text>
                  </View>
                ));
              })()}
            </Row>
            <Text variant="caption" tone="muted">Verde claro: ingresos · Jade: gastos</Text>
          </Card>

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
