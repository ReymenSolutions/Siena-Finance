import type { CalendarEvent, LocalDate } from '@siena/domain';
import { addMonths, calendarEvents, dayOfWeek, endOfMonth, monthRange, parts, startOfMonth } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { formatLongDate, formatMonth } from '../data/format';
import { useData } from '../data/session';
import { today } from '../features/lookups';
import { routeForAccount } from '../features/obligations';
import { Icon } from '../ui/Icon';
import { Amount } from '../ui/money';
import { Card, Divider, IconButton, ListItem, LoadFailed, Loading, Row, Screen, SectionTitle, Text } from '../ui/primitives';
import type { Palette } from '../ui/theme';
import { radius, space, usePalette } from '../ui/theme';

const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const KIND_LABEL: Record<CalendarEvent['kind'], string> = {
  EXPENSE: 'Pago recurrente',
  INCOME: 'Ingreso recurrente',
  TRANSFER: 'Transferencia programada',
  CARD_STATEMENT: 'Fecha de corte',
  CARD_PAYMENT: 'Fecha límite de pago',
  LOAN_PAYMENT: 'Pago de deuda',
  RECEIVABLE_DUE: 'Te prometieron pagar',
  GOAL_DUE: 'Fecha de meta',
  LOAN_END: 'Termina deuda',
};
const STATUS_LABEL: Record<CalendarEvent['status'], string> = { done: 'Registrado', pending: 'Pendiente', overdue: 'Vencido', info: '' };

function statusColor(p: Palette, e: CalendarEvent): string {
  if (e.status === 'overdue') return p.negative;
  if (e.status === 'done') return p.textFaint;
  if (e.kind === 'INCOME' || e.kind === 'RECEIVABLE_DUE') return p.positive;
  if (e.status === 'info') return p.warning;
  return p.accentInk;
}

/** Calendario: what is due each day of the month, with the day's detail below. */
export default function Calendar() {
  const p = usePalette();
  const day = today();
  const [month, setMonth] = useState<LocalDate>(startOfMonth(day));
  const [selected, setSelected] = useState<LocalDate | null>(day);
  const range = monthRange(month);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => calendarEvents(await s.services.finance.snapshot(s.ctx), range, day), [range.start, day]);

  const byDay = new Map<string, CalendarEvent[]>();
  for (const e of data ?? []) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const first = parts(range.start);
  const lead = (dayOfWeek(range.start) + 6) % 7; // Monday first
  const days = parts(endOfMonth(month)).day;
  const cells: (LocalDate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${range.start.slice(0, 8)}${String(i + 1).padStart(2, '0')}` as LocalDate)];
  while (cells.length % 7) cells.push(null);
  const selectedEvents = selected ? byDay.get(selected) ?? [] : [];
  const upcoming = (data ?? []).filter((e) => e.status === 'pending' || e.status === 'overdue');
  const title = formatMonth(range.start);

  const open = (e: CalendarEvent) => {
    if (e.ruleId) router.push(`/recurring/${e.ruleId}` as never);
    else if (e.accountId) {
      const purpose = e.kind === 'LOAN_PAYMENT' || e.kind === 'LOAN_END' ? 'LOAN' : e.kind === 'RECEIVABLE_DUE' ? 'RECEIVABLE' : e.kind === 'GOAL_DUE' ? 'GOAL' : null;
      router.push(routeForAccount({ id: e.accountId as never, purpose }) as never);
    }
  };
  const row = (e: CalendarEvent, withDate = false) => (
    <ListItem
      key={e.key}
      leading={<View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: statusColor(p, e) }} />}
      title={e.title}
      subtitle={[withDate ? formatLongDate(e.date) : null, KIND_LABEL[e.kind], STATUS_LABEL[e.status] || null].filter(Boolean).join(' · ')}
      onPress={() => open(e)}
      right={
        e.amountMinor !== null && e.currency ? (
          <Amount minor={e.kind === 'INCOME' || e.kind === 'RECEIVABLE_DUE' ? e.amountMinor : -e.amountMinor} currency={e.currency} signed tone={e.status === 'done' ? 'muted' : e.kind === 'INCOME' || e.kind === 'RECEIVABLE_DUE' ? 'positive' : 'default'} />
        ) : null
      }
    />
  );

  return (
    <Screen back title="Calendario">
      <Row style={{ justifyContent: 'space-between' }}>
        <IconButton icon="back" label="Mes anterior" onPress={() => (setMonth(addMonths(month, -1)), setSelected(null))} />
        <Text variant="heading" accessibilityRole="header">{title.charAt(0).toUpperCase() + title.slice(1)}</Text>
        <IconButton icon="chevron" label="Mes siguiente" onPress={() => (setMonth(addMonths(month, 1)), setSelected(null))} />
      </Row>
      <Card style={{ gap: space.xs, paddingHorizontal: space.sm }}>
        <Row gap={0}>
          {WEEKDAYS.map((w, i) => (
            <Text key={i} variant="caption" tone="muted" style={{ flex: 1, textAlign: 'center' }}>{w}</Text>
          ))}
        </Row>
        {Array.from({ length: cells.length / 7 }, (_, r) => (
          <Row key={r} gap={0}>
            {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
              if (!d) return <View key={i} style={{ flex: 1, height: 48 }} />;
              const evs = byDay.get(d) ?? [];
              const isToday = d === day;
              const isSel = d === selected;
              return (
                <Pressable
                  key={d}
                  accessibilityRole="button"
                  accessibilityLabel={`${formatLongDate(d)}${evs.length ? `, ${evs.length} ${evs.length === 1 ? 'evento' : 'eventos'}` : ''}`}
                  onPress={() => setSelected(d)}
                  style={{ flex: 1, height: 48, alignItems: 'center', justifyContent: 'center', gap: 3, borderRadius: radius.sm, backgroundColor: isSel ? p.accentSoft : 'transparent' }}
                >
                  <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: isToday ? p.accent : 'transparent' }}>
                    <Text variant="label" style={{ color: isToday ? p.accentText : p.text }}>{Number(d.slice(8))}</Text>
                  </View>
                  <Row gap={2} style={{ height: 6 }}>
                    {evs.slice(0, 3).map((e) => (
                      <View key={e.key} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: statusColor(p, e) }} />
                    ))}
                  </Row>
                </Pressable>
              );
            })}
          </Row>
        ))}
        <Row gap={space.md} style={{ flexWrap: 'wrap', paddingHorizontal: space.sm, paddingTop: space.xs }}>
          {[
            { c: p.accentInk, l: 'Pendiente' },
            { c: p.positive, l: 'Te pagan' },
            { c: p.negative, l: 'Vencido' },
            { c: p.warning, l: 'Recordatorio' },
            { c: p.textFaint, l: 'Registrado' },
          ].map((x) => (
            <Row key={x.l} gap={4}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: x.c }} />
              <Text variant="caption" tone="muted">{x.l}</Text>
            </Row>
          ))}
        </Row>
      </Card>
      {!data ? dataError ? <LoadFailed onRetry={reloadData} /> : <Loading /> : null}
      {selected && first.month === parts(selected).month ? (
        <>
          <SectionTitle title={formatLongDate(selected)} />
          {selectedEvents.length === 0 ? (
            <Text tone="muted">Nada programado este día.</Text>
          ) : (
            <Card>
              {selectedEvents.map((e, i) => (
                <View key={e.key}>
                  {i > 0 ? <Divider /> : null}
                  {row(e)}
                </View>
              ))}
            </Card>
          )}
        </>
      ) : null}
      {data ? (
        <>
          <SectionTitle title="Pendiente este mes" />
          {upcoming.length === 0 ? (
            <Row gap={space.sm}>
              <Icon name="check" color={p.positive} size={18} />
              <Text tone="muted">No tienes pagos pendientes este mes.</Text>
            </Row>
          ) : (
            <Card>
              {upcoming.map((e, i) => (
                <View key={e.key}>
                  {i > 0 ? <Divider /> : null}
                  {row(e, true)}
                </View>
              ))}
            </Card>
          )}
        </>
      ) : null}
      <Text variant="caption" tone="faint">Incluye recurrentes, cortes y pagos de tarjetas, pagos de deudas, fechas en que te prometieron pagar y fechas de tus metas.</Text>
    </Screen>
  );
}
