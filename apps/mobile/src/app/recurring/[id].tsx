import { useLocalSearchParams } from 'expo-router';
import { useData } from '../../data/session';
import { RecurringForm } from '../../features/recurring-form';
import { Loading, Screen, Text } from '../../ui/primitives';

export default function EditRecurring() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, loading } = useData(async (s) => (await s.services.recurring.listRules(s.ctx)).find((r) => r.id === id) ?? null, [id]);
  if (loading) return <Screen back title="Recurrente"><Loading /></Screen>;
  if (!data) return <Screen back title="Recurrente"><Text tone="muted">Este recurrente ya no existe.</Text></Screen>;
  return <RecurringForm existing={data} />;
}
