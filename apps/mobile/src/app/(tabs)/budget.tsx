import type { BudgetCategorySpend, BudgetUsage, Category } from '@siena/domain';
import { budgetMovements, budgetSpendingByCategory } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { formatDayMonth } from '../../data/format';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { BudgetCard } from '../../features/rows';
import { buildLookups } from '../../features/lookups';
import { PeriodBreakdownSheet } from '../../features/period-breakdown';
import { formatShortDate } from '../../data/format';
import { BarList } from '../../ui/charts';
import { Button, Card, Chip, ChipGroup, EmptyState, LoadFailed, Loading, Screen, SectionTitle, Text } from '../../ui/primitives';
import { usePalette } from '../../ui/theme';

/** Largest categories shown one by one; the rest go together as «Otras». */
const TOP = 6;

/** Budgets (spec §32–§33). */
export default function Budgets() {
  const session = useReady();
  const day = today();
  const [detail, setDetail] = useState<BudgetUsage | null>(null);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    const usages = s.services.finance.budgetUsages(snapshot, day);
    return {
      usages,
      closed: s.services.finance.closedBudgetUsages(snapshot, day),
      lookups: buildLookups(snapshot),
      moves: new Map(
        [...usages, ...s.services.finance.closedBudgetUsages(snapshot, day)].map((u) => [u.budget.id as string, budgetMovements(u.budget, snapshot.transactions, snapshot.categories, day, snapshot.fx)]),
      ),
      categories: snapshot.categories,
      breakdown: new Map(usages.map((u) => [u.budget.id as string, budgetSpendingByCategory(u.budget, snapshot.transactions, snapshot.categories, day, snapshot.fx)])),
    };
  }, [day]);
  return (
    <Screen title="Presupuesto">
      {!data ? (
        dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />
      ) : data.usages.length === 0 ? (
        <>
          <EmptyState
            title="Sin presupuestos"
            message="Define un límite global o por categoría. Un presupuesto global también limita tu Seguro para gastar."
            action={{ label: 'Recomendar presupuesto', onPress: () => router.push('/budget/recommend' as never) }}
          />
          <Button kind="secondary" icon="plus" label="Crear a mano" onPress={() => router.push('/budget/new')} />
        </>
      ) : (
        <>
          {data.usages.map((u) => (
            <BudgetCard key={u.budget.id} usage={u} baseCurrency={session.workspace.baseCurrency} onBreakdown={() => setDetail(u)} />
          ))}
          <WhereItGoes usages={data.usages} breakdown={data.breakdown} categories={data.categories} base={session.workspace.baseCurrency} />
          <Button kind="secondary" icon="spark" label="Recomendar presupuesto" onPress={() => router.push('/budget/recommend' as never)} />
          <Button kind="secondary" icon="alert" label="Plan de imprevistos" onPress={() => router.push('/imprevistos' as never)} />
          <Button kind="secondary" icon="plus" label="Nuevo presupuesto" onPress={() => router.push('/budget/new')} />
          <Text variant="caption" tone="faint">Los gastos se cuentan en tu moneda principal; los reembolsos restan del gasto.</Text>
        </>
      )}
      {data && data.closed.length > 0 ? (
        <>
          <SectionTitle title="Finalizados" />
          {data.closed.map((u) => (
            <BudgetCard key={u.budget.id} usage={u} baseCurrency={session.workspace.baseCurrency} onBreakdown={() => setDetail(u)} />
          ))}
        </>
      ) : null}
      {data && detail ? (
        <PeriodBreakdownSheet
          kind="expense"
          title={`Desglose · ${detail.budget.name}`}
          onClose={() => setDetail(null)}
          movements={data.moves.get(detail.budget.id) ?? []}
          totalMinor={detail.spentMinor}
          currency={session.workspace.baseCurrency}
          lookups={data.lookups}
          rangeLabel={`${formatShortDate(detail.range.start)} – ${formatShortDate(detail.range.end)}`}
          hideNames={session.prefs.privacy === 'full'}
        />
      ) : null}
    </Screen>
  );
}

/**
 * «¿En qué se va?»: which categories take the most of a budget in its current
 * period, as bars. With several budgets, chips choose which one.
 */
function WhereItGoes({
  usages,
  breakdown,
  categories,
  base,
}: {
  usages: readonly BudgetUsage[];
  breakdown: ReadonlyMap<string, readonly BudgetCategorySpend[]>;
  categories: readonly Category[];
  base: string;
}) {
  const p = usePalette();
  const [picked, setPicked] = useState<string | null>(null);
  const usage = usages.find((u) => u.budget.id === picked) ?? usages[0]!;
  const rows = breakdown.get(usage.budget.id) ?? [];
  const total = rows.reduce((sum, r) => sum + r.spentMinor, 0n);
  const name = (id: string | null) => (id === null ? 'Sin categoría' : categories.find((c) => c.id === id)?.name ?? 'Categoría eliminada');
  const share = (part: bigint) => (total > 0n ? `${Math.round(Number((part * 1000n) / total) / 10)}%` : '0%');
  const rest = rows.slice(TOP).reduce((sum, r) => sum + r.spentMinor, 0n);
  const items = [
    ...rows.slice(0, TOP).map((r) => ({ key: r.categoryId ?? 'none', label: name(r.categoryId), amountMinor: r.spentMinor, share: share(r.spentMinor) })),
    ...(rest > 0n ? [{ key: 'rest', label: `Otras (${rows.length - TOP})`, amountMinor: rest, share: share(rest) }] : []),
  ];

  return (
    <>
      <SectionTitle title="¿En qué se va?" />
      {usages.length > 1 ? (
        <ChipGroup>
          {usages.map((u) => (
            <Chip key={u.budget.id} label={u.budget.name} selected={u.budget.id === usage.budget.id} onPress={() => setPicked(u.budget.id)} />
          ))}
        </ChipGroup>
      ) : null}
      <Card>
        <Text variant="caption" tone="muted">
          {usage.budget.name} · del {formatDayMonth(usage.range.start)} al {formatDayMonth(usage.range.end)}
        </Text>
        {items.length === 0 ? (
          <Text tone="muted">Todavía no hay gastos en este periodo.</Text>
        ) : (
          <BarList color={p.accent} currency={base} items={items} />
        )}
      </Card>
    </>
  );
}
