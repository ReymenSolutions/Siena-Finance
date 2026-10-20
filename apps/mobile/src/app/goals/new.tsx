import type { LocalDate } from '@siena/domain';
import { addMonths, endOfMonth } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { errorMessage } from '../../data/errors';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { AccountPicker, OptionalDatePicker } from '../../features/pickers';
import { hapticSuccess, useToast } from '../../ui/feedback';
import { MoneyInput } from '../../ui/money';
import { Banner, Button, Field, Input, LoadFailed, Loading, Screen, Text } from '../../ui/primitives';

/** New goal: name, target, date and (optionally) a first contribution. */
export default function NewGoal() {
  const session = useReady();
  const toast = useToast();
  const day = today();
  const { data, error: dataError, reload: reloadData } = useData(async (s) => (await s.services.finance.snapshot(s.ctx)).accounts.filter((a) => a.archivedAt === null && a.purpose === null));
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [dueOn, setDueOn] = useState<LocalDate | null>(null);
  const [first, setFirst] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!data) return <Screen back title="Nueva meta">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const base = session.workspace.baseCurrency;
  const everyday = data.filter((a) => a.currency === base && a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT' && a.type !== 'CREDIT_CARD');
  const fromId = picked ?? everyday.find((a) => a.includeInLiquidity)?.id ?? everyday[0]?.id ?? null;

  const save = async () => {
    if (!name.trim()) return setError('Ponle nombre a tu meta.');
    setBusy(true);
    setError(null);
    try {
      const goal = await session.services.accounts.createAccount(session.ctx, { name: name.trim(), type: 'SAVINGS', currency: base, purpose: 'GOAL', target: target || null, dueOn });
      if (first && fromId) {
        try {
          await session.services.transactions.recordTransfer(session.ctx, { fromAccountId: fromId, toAccountId: goal.id, amount: first, note: 'Aportación a meta' });
        } catch (e) {
          // Keep it all-or-nothing: without its first contribution the goal is undone, so retrying never duplicates it.
          await session.services.accounts.deleteAccount(session.ctx, goal.id).catch(() => undefined);
          throw e;
        }
      }
      hapticSuccess();
      toast({ message: 'Meta creada' });
      session.refresh();
      router.replace(`/goals/${goal.id}` as never);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title="Nueva meta" footer={<Button label="Crear meta" busy={busy} onPress={() => void save()} />}>
      <Field label="¿Para qué ahorras?">
        <Input value={name} onChangeText={setName} placeholder="Ej. Viaje a Cancún, Fondo de emergencia" accessibilityLabel="Nombre de la meta" autoFocus />
      </Field>
      <Field label="¿Cuánto necesitas?" hint="Opcional, pero con él ves tu avance.">
        <MoneyInput value={target} onChange={setTarget} currency={base} accessibilityLabel="Monto objetivo" />
      </Field>
      <Field label="¿Para cuándo?">
        <OptionalDatePicker
          value={dueOn}
          onChange={setDueOn}
          today={day}
          presets={[
            { label: 'En 3 meses', date: endOfMonth(addMonths(day, 3)) },
            { label: 'En 6 meses', date: endOfMonth(addMonths(day, 6)) },
            { label: 'En un año', date: endOfMonth(addMonths(day, 12)) },
          ]}
        />
      </Field>
      <Field label="Primera aportación" hint="Opcional. Se transfiere desde tu cuenta a la meta.">
        <MoneyInput value={first} onChange={setFirst} currency={base} accessibilityLabel="Primera aportación" />
      </Field>
      {first ? (
        <Field label="Desde">
          <AccountPicker accounts={everyday} value={fromId} onChange={setPicked} />
        </Field>
      ) : null}
      <Text variant="caption" tone="faint">Tu meta funciona como un apartado: el dinero sale de tu cuenta y queda separado para ese fin.</Text>
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
