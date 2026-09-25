import { useLocalSearchParams } from 'expo-router';
import { useData } from '../../data/session';
import { RecurringForm } from '../../features/recurring-form';
import { Loading, Screen } from '../../ui/primitives';

/** New rule, optionally from an existing movement (?fromTransaction=<id>). */
export default function NewRecurring() {
  const { fromTransaction } = useLocalSearchParams<{ fromTransaction?: string }>();
  const { data, loading } = useData(
    async (s) => (fromTransaction ? await s.services.transactions.getTransaction(s.ctx, fromTransaction as never) : null),
    [fromTransaction],
  );
  if (fromTransaction && loading) return <Screen back title="Convertir en recurrente"><Loading /></Screen>;
  return <RecurringForm fromTransaction={data ?? undefined} />;
}
