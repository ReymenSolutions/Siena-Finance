import { useLocalSearchParams } from 'expo-router';
import { BudgetForm } from '../../features/budget-form';
import { useData } from '../../data/session';
import { Loading, Screen, Text } from '../../ui/primitives';

export default function EditBudget() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, loading } = useData(async (s) => (await s.services.budgets.listBudgets(s.ctx)).find((b) => b.id === id) ?? null, [id]);
  if (loading) return <Screen back title="Presupuesto"><Loading /></Screen>;
  if (!data) return <Screen back title="Presupuesto"><Text tone="muted">Este presupuesto ya no existe.</Text></Screen>;
  return <BudgetForm existing={data} />;
}
