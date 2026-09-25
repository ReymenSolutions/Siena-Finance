import type { InvestmentTransaction, Transaction, TransactionFilter, TransactionType } from '@siena/domain';
import { filterTransactions, parseMoney } from '@siena/domain';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { formatDay } from '../../data/format';
import { useData, useReady } from '../../data/session';
import { buildLookups, today } from '../../features/lookups';
import { InvestmentRow, TransactionRow } from '../../features/rows';
import { Icon } from '../../ui/Icon';
import { Card, Chip, ChipGroup, Divider, EmptyState, Input, Loading, Row, Screen, Text } from '../../ui/primitives';
import { space, usePalette } from '../../ui/theme';

type Item = { kind: 'tx'; tx: Transaction } | { kind: 'inv'; tx: InvestmentTransaction };

const TYPES: { value: TransactionType | 'INVESTMENT'; label: string }[] = [
  { value: 'EXPENSE', label: 'Gastos' },
  { value: 'INCOME', label: 'Ingresos' },
  { value: 'TRANSFER', label: 'Transferencias' },
  { value: 'REFUND', label: 'Reembolsos' },
  { value: 'INVESTMENT', label: 'Inversiones' },
];

/** All movements with global search and combinable filters (spec §45, §46). */
export default function Movements() {
  const session = useReady();
  const p = usePalette();
  const day = today();
  const [text, setText] = useState('');
  const [types, setTypes] = useState<string[]>([]);
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const { data } = useData((s) => s.services.finance.snapshot(s.ctx));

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
    const inv = includeInv
      ? data.investmentTransactions.filter((t) => {
          if (accountIds.length && !accountIds.includes(t.accountId)) return false;
          if (!q) return true;
          const asset = data.assets.find((a) => a.id === t.assetId);
          return !!asset && (asset.symbol.includes(q) || asset.name.toUpperCase().includes(q));
        })
      : [];
    return [...txs.map((tx) => ({ kind: 'tx' as const, tx })), ...inv.map((tx) => ({ kind: 'inv' as const, tx }))].sort(
      (a, b) => b.tx.occurredOn.localeCompare(a.tx.occurredOn) || b.tx.occurredAt.localeCompare(a.tx.occurredAt),
    );
  }, [data, text, types, accountIds, categoryIds, tagIds, session.workspace.baseCurrency]);

  const lookups = useMemo(() => (data ? buildLookups(data) : null), [data]);
  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const activeFilters = types.length + accountIds.length + categoryIds.length + tagIds.length;

  const groups: { date: string; items: Item[] }[] = [];
  for (const item of items.slice(0, 300)) {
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
      {showFilters && data ? (
        <Card>
          <Text variant="label" tone="muted">Tipo</Text>
          <ChipGroup>
            {TYPES.map((t) => <Chip key={t.value} label={t.label} selected={types.includes(t.value)} onPress={() => toggle(types, setTypes, t.value)} />)}
          </ChipGroup>
          <Text variant="label" tone="muted">Cuenta</Text>
          <ChipGroup>
            {data.accounts.map((a) => <Chip key={a.id} label={a.name} selected={accountIds.includes(a.id)} onPress={() => toggle(accountIds, setAccountIds, a.id)} />)}
          </ChipGroup>
          <Text variant="label" tone="muted">Categoría</Text>
          <ChipGroup>
            {data.categories.filter((c) => c.parentId === null).map((c) => (
              <Chip key={c.id} icon={c.icon} label={c.name} selected={categoryIds.includes(c.id)} onPress={() => toggle(categoryIds, setCategoryIds, c.id)} />
            ))}
          </ChipGroup>
          {data.tags.length > 0 ? (
            <>
              <Text variant="label" tone="muted">Etiqueta</Text>
              <ChipGroup>
                {data.tags.map((t) => <Chip key={t.id} label={`#${t.name}`} selected={tagIds.includes(t.id)} onPress={() => toggle(tagIds, setTagIds, t.id)} />)}
              </ChipGroup>
            </>
          ) : null}
          {activeFilters > 0 ? (
            <Chip label="Limpiar filtros" onPress={() => (setTypes([]), setAccountIds([]), setCategoryIds([]), setTagIds([]))} />
          ) : null}
        </Card>
      ) : null}
      {!data || !lookups ? (
        <Loading />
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
    </Screen>
  );
}
