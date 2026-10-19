import type { InvestmentTransaction, LocalDate, Transaction, TransactionFilter, TransactionType } from '@siena/domain';
import { addDays, addMonths, endOfMonth, filterTransactions, parseMoney, startOfMonth } from '@siena/domain';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { formatDay } from '../../data/format';
import { useData, useReady } from '../../data/session';
import { buildLookups, today } from '../../features/lookups';
import { InvestmentRow, TransactionRow } from '../../features/rows';
import { SavedFiltersBar, useSavedFilters } from '../../features/saved-filters';
import { Icon } from '../../ui/Icon';
import { Button, Card, Chip, Divider, EmptyState, Input, LoadFailed, Loading, Row, Screen, Text } from '../../ui/primitives';
import { MultiSelect, Select } from '../../ui/select';
import { space, usePalette } from '../../ui/theme';

type Item = { kind: 'tx'; tx: Transaction } | { kind: 'inv'; tx: InvestmentTransaction };

const TYPES: { value: TransactionType | 'INVESTMENT'; label: string }[] = [
  { value: 'EXPENSE', label: 'Gastos' },
  { value: 'INCOME', label: 'Ingresos' },
  { value: 'TRANSFER', label: 'Transferencias' },
  { value: 'REFUND', label: 'Reembolsos' },
  { value: 'INVESTMENT', label: 'Inversiones' },
];

type Period = 'all' | 'month' | 'lastMonth' | '30d' | 'year';
const PERIODS: { value: Period; label: string }[] = [
  { value: 'all', label: 'Todo' },
  { value: 'month', label: 'Este mes' },
  { value: 'lastMonth', label: 'Mes pasado' },
  { value: '30d', label: 'Últimos 30 días' },
  { value: 'year', label: 'Este año' },
];

/** Relative on purpose: a saved «Este mes» is always the current month. */
function periodRange(period: Period, day: LocalDate): { from?: LocalDate; to?: LocalDate } {
  switch (period) {
    case 'month':
      return { from: startOfMonth(day), to: endOfMonth(day) };
    case 'lastMonth': {
      const start = startOfMonth(addMonths(day, -1));
      return { from: start, to: endOfMonth(start) };
    }
    case '30d':
      return { from: addDays(day, -29), to: day };
    case 'year':
      return { from: `${day.slice(0, 4)}-01-01` as LocalDate, to: `${day.slice(0, 4)}-12-31` as LocalDate };
    default:
      return {};
  }
}

interface MovementsFilter {
  readonly text: string;
  readonly types: string[];
  readonly accountIds: string[];
  readonly categoryIds: string[];
  readonly tagIds: string[];
  readonly period: Period;
}

/** All movements with global search and combinable filters (spec §45, §46). */
/** UX-003: how many movements are drawn at first and each time «Mostrar más» is pressed. */
const PAGE_SIZE = 300;

export default function Movements() {
  const session = useReady();
  const p = usePalette();
  const day = today();
  const [text, setText] = useState('');
  const [types, setTypes] = useState<string[]>([]);
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [period, setPeriod] = useState<Period>('all');
  const [showFilters, setShowFilters] = useState(false);
  const saved = useSavedFilters<MovementsFilter>('movements', session.workspace.id);
  const current: MovementsFilter = { text: text.trim(), types, accountIds, categoryIds, tagIds, period };
  const same = (a: MovementsFilter, b: MovementsFilter) => JSON.stringify(a) === JSON.stringify(b);
  const activeSaved = saved.filters.find((f) => same({ ...f.value, text: f.value.text ?? '' }, current)) ?? null;
  const { data, error, reload } = useData((s) => s.services.finance.snapshot(s.ctx));
  // A new search or filter starts again from the first page.
  const filterKey = JSON.stringify([text, types, accountIds, categoryIds, tagIds, period]);
  const [shown, setShown] = useState({ key: filterKey, count: PAGE_SIZE });
  const visible = shown.key === filterKey ? shown.count : PAGE_SIZE;

  const items = useMemo<Item[]>(() => {
    if (!data) return [];
    const lookups = { accounts: data.accounts, categories: data.categories, tags: data.tags };
    const amountMatch = /^\$?\d[\d,]*(\.\d+)?$/.test(text.trim());
    const filter: TransactionFilter = {
      text: text.trim() && !amountMatch ? text : undefined,
      types: types.filter((t) => t !== 'INVESTMENT') as TransactionType[],
      accountIds: accountIds as never,
      categoryIds: categoryIds as never,
      tagIds: tagIds as never,
      ...periodRange(period, day),
    };
    if (amountMatch) {
      try {
        const minor = parseMoney(text.trim().replace(/^\$/, ''), session.workspace.baseCurrency).amountMinor;
        Object.assign(filter, { minAmountMinor: minor, maxAmountMinor: minor });
      } catch {
        /* not an amount */
      }
    }
    const onlyInvestments = types.length > 0 && types.every((t) => t === 'INVESTMENT');
    const txs = onlyInvestments ? [] : filterTransactions(data.transactions, filter, lookups);
    const includeInv = (types.length === 0 || types.includes('INVESTMENT')) && categoryIds.length === 0 && tagIds.length === 0;
    const q = text.trim().toUpperCase();
    const range = periodRange(period, day);
    const inv = includeInv
      ? data.investmentTransactions.filter((t) => {
          if (accountIds.length && !accountIds.includes(t.accountId)) return false;
          if ((range.from && t.occurredOn < range.from) || (range.to && t.occurredOn > range.to)) return false;
          if (!q) return true;
          const asset = data.assets.find((a) => a.id === t.assetId);
          return !!asset && (asset.symbol.includes(q) || asset.name.toUpperCase().includes(q));
        })
      : [];
    return [...txs.map((tx) => ({ kind: 'tx' as const, tx })), ...inv.map((tx) => ({ kind: 'inv' as const, tx }))].sort(
      (a, b) => b.tx.occurredOn.localeCompare(a.tx.occurredOn) || b.tx.occurredAt.localeCompare(a.tx.occurredAt),
    );
  }, [data, text, types, accountIds, categoryIds, tagIds, period, day, session.workspace.baseCurrency]);

  const lookups = useMemo(() => (data ? buildLookups(data) : null), [data]);
  const activeFilters = types.length + accountIds.length + categoryIds.length + tagIds.length + (period === 'all' ? 0 : 1);
  const clear = () => (setTypes([]), setAccountIds([]), setCategoryIds([]), setTagIds([]), setPeriod('all'));
  const apply = (f: MovementsFilter) => {
    setText(f.text ?? '');
    setTypes(f.types ?? []);
    setPeriod(f.period ?? 'all');
    // Accounts, categories or tags deleted since it was saved are left out.
    setAccountIds((f.accountIds ?? []).filter((id) => data?.accounts.some((a) => a.id === id)));
    setCategoryIds((f.categoryIds ?? []).filter((id) => data?.categories.some((c) => c.id === id)));
    setTagIds((f.tagIds ?? []).filter((id) => data?.tags.some((t) => t.id === id)));
  };
  const suggestName = [
    PERIODS.find((x) => x.value === period && period !== 'all')?.label,
    ...categoryIds.map((id) => data?.categories.find((c) => c.id === id)?.name),
    ...accountIds.map((id) => data?.accounts.find((a) => a.id === id)?.name),
    text.trim() || null,
  ]
    .filter(Boolean)
    .slice(0, 3)
    .join(' · ');

  const groups: { date: string; items: Item[] }[] = [];
  for (const item of items.slice(0, visible)) {
    const last = groups[groups.length - 1];
    if (last && last.date === item.tx.occurredOn) last.items.push(item);
    else groups.push({ date: item.tx.occurredOn, items: [item] });
  }

  return (
    <Screen title="Movimientos">
      <Row gap={space.sm}>
        <View style={{ flex: 1 }}>
          <Input value={text} onChangeText={setText} placeholder="Buscar: Amazon, NBIS, #ViajeCancun, 500" accessibilityLabel="Buscar movimientos" autoCapitalize="none" />
        </View>
        <Chip label={activeFilters ? `Filtros · ${activeFilters}` : 'Filtros'} selected={showFilters || activeFilters > 0} onPress={() => setShowFilters((v) => !v)} />
      </Row>
      <SavedFiltersBar
        saved={saved}
        current={(activeFilters > 0 || text.trim()) && !activeSaved ? current : null}
        activeId={activeSaved?.id ?? null}
        onApply={(f) => (f.id === activeSaved?.id ? (setText(''), clear()) : apply(f.value))}
        suggestName={suggestName}
      />
      {showFilters && data ? (
        <Card>
          <Text variant="label" tone="muted">Periodo</Text>
          <Select label="Periodo" value={period} onChange={(v) => v && setPeriod(v as Period)} options={PERIODS.map((x) => ({ id: x.value, label: x.label }))} />
          <Text variant="label" tone="muted">Tipo</Text>
          <MultiSelect label="Tipo" placeholder="Todos" value={types} onChange={(ids) => setTypes(ids as typeof types)} options={TYPES.map((t) => ({ id: t.value, label: t.label }))} />
          <Text variant="label" tone="muted">Cuenta</Text>
          <MultiSelect label="Cuenta" value={accountIds} onChange={setAccountIds} options={data.accounts.map((a) => ({ id: a.id, label: a.name }))} />
          <Text variant="label" tone="muted">Categoría</Text>
          <MultiSelect label="Categoría" value={categoryIds} onChange={setCategoryIds} options={data.categories.filter((c) => c.parentId === null).map((c) => ({ id: c.id, label: c.name, icon: c.icon }))} />
          {data.tags.length > 0 ? (
            <>
              <Text variant="label" tone="muted">Etiqueta</Text>
              <MultiSelect label="Etiqueta" value={tagIds} onChange={setTagIds} options={data.tags.map((t) => ({ id: t.id, label: `#${t.name}` }))} />
            </>
          ) : null}
          {activeFilters > 0 ? (
            <Chip label="Limpiar filtros" onPress={clear} />
          ) : null}
        </Card>
      ) : null}
      {error && data ? <LoadFailed stale onRetry={reload} /> : null}
      {!data || !lookups ? (
        error ? <LoadFailed onRetry={reload} /> : <Loading />
      ) : items.length === 0 ? (
        text || activeFilters ? (
          <EmptyState title="Sin resultados" message="Prueba con otro comercio, categoría, ticker o monto." />
        ) : (
          <EmptyState title="Todavía no tienes movimientos." action={{ label: 'Registrar mi primer gasto', onPress: () => router.push('/expense/new') }} />
        )
      ) : (
        groups.map((g) => (
          <View key={g.date} style={{ gap: space.xs }}>
            <Row>
              <Icon name="list" size={14} color={p.textFaint} />
              <Text variant="label" tone="muted">{formatDay(g.date, day)}</Text>
            </Row>
            <Card style={{ paddingVertical: space.xs }}>
              {g.items.map((it, i) => (
                <View key={it.tx.id}>
                  {i > 0 ? <Divider /> : null}
                  {it.kind === 'tx' ? <TransactionRow tx={it.tx} lookups={lookups} today={day} /> : <InvestmentRow tx={it.tx} lookups={lookups} today={day} />}
                </View>
              ))}
            </Card>
          </View>
        ))
      )}
      {data && items.length > 0 ? (
        <>
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            {items.length > visible ? `Mostrando ${visible} de ${items.length} movimientos` : `${items.length} ${items.length === 1 ? 'movimiento' : 'movimientos'}`}
          </Text>
          {items.length > visible ? <Button label={`Mostrar ${Math.min(PAGE_SIZE, items.length - visible)} más`} kind="secondary" onPress={() => setShown({ key: filterKey, count: visible + PAGE_SIZE })} /> : null}
        </>
      ) : null}
    </Screen>
  );
}
