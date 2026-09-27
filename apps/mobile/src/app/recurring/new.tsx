import type { RecurrenceFrequency } from '@siena/domain';
import { useLocalSearchParams } from 'expo-router';

const FREQUENCIES: RecurrenceFrequency[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY', 'SEMI_MONTHLY'];
import { useData } from '../../data/session';
import type { RecurringPreset } from '../../features/recurring-form';
import { RecurringForm } from '../../features/recurring-form';
import { Loading, Screen } from '../../ui/primitives';

/** New rule, optionally from an existing movement (?fromTransaction=<id>) or prefilled (e.g. a loan payment). */
export default function NewRecurring() {
  const params = useLocalSearchParams<{ fromTransaction?: string; type?: string; name?: string; amount?: string; destinationId?: string; startOn?: string; frequency?: string; auto?: string }>();
  const { fromTransaction } = params;
  const { data, loading } = useData(
    async (s) => (fromTransaction ? await s.services.transactions.getTransaction(s.ctx, fromTransaction as never) : null),
    [fromTransaction],
  );
  if (fromTransaction && loading) return <Screen back title="Convertir en recurrente"><Loading /></Screen>;
  const type = params.type === 'TRANSFER' || params.type === 'EXPENSE' || params.type === 'INCOME' ? params.type : undefined;
  const frequency = FREQUENCIES.find((f) => f === params.frequency);
  const preset: RecurringPreset | undefined = type
    ? { type, name: params.name, amount: params.amount, destinationId: params.destinationId, startOn: params.startOn, ...(frequency ? { frequency } : {}), autoPost: params.auto === '1' }
    : undefined;
  return <RecurringForm fromTransaction={data ?? undefined} preset={preset} />;
}
