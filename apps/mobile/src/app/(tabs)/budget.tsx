import { router } from 'expo-router';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { BudgetCard } from '../../features/rows';
import { Button, EmptyState, Loading, Screen, Text } from '../../ui/primitives';

/** Budgets (spec §32–§33). */
export default function Budgets() {
  const session = useReady();
  const day = today();
  const { data } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    return s.services.finance.budgetUsages(snapshot, day);
  }, [day]);
  return (
    <Screen title="Presupuesto">
      {!data ? (
        <Loading />
      ) : data.length === 0 ? (
        <EmptyState
          title="Sin presupuestos"
          message="Define un límite global o por categoría. Un presupuesto global también limita tu Disponible para gastar."
          action={{ label: 'Crear presupuesto', onPress: () => router.push('/budget/new') }}
        />
      ) : (
        <>
          {data.map((u) => (
            <BudgetCard key={u.budget.id} usage={u} baseCurrency={session.workspace.baseCurrency} />
          ))}
          <Button kind="secondary" icon="plus" label="Nuevo presupuesto" onPress={() => router.push('/budget/new')} />
          <Text variant="caption" tone="faint">Los gastos se cuentan en tu moneda principal; los reembolsos restan del gasto.</Text>
        </>
      )}
    </Screen>
  );
}
