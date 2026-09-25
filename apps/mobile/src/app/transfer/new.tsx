import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { errorMessage } from '../../data/errors';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { AccountPicker, DatePicker } from '../../features/pickers';
import { hapticSuccess, useToast } from '../../ui/feedback';
import { MoneyInput } from '../../ui/money';
import { Banner, Button, Field, Input, Loading, Screen, Text } from '../../ui/primitives';

/**
 * Moving money between own accounts is neither income nor expense (spec §27).
 * Paying a credit card is a transfer to the card (spec §29).
 */
export default function NewTransfer() {
  const session = useReady();
  const toast = useToast();
  const params = useLocalSearchParams<{ to?: string; from?: string }>();
  const day = today();
  const { data } = useData((s) => s.services.accounts.listAccounts(s.ctx));
  const [from, setFrom] = useState<string | null>(params.from ?? null);
  const [to, setTo] = useState<string | null>(params.to ?? null);
  const [amount, setAmount] = useState('');
  const [received, setReceived] = useState('');
  const [date, setDate] = useState(day);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data && !from) setFrom(data.find((a) => a.includeInLiquidity)?.id ?? data[0]?.id ?? null);
  }, [data, from]);

  if (!data) return <Screen back title="Transferencia"><Loading /></Screen>;
  const source = data.find((a) => a.id === from);
  const dest = data.find((a) => a.id === to);
  const crossCurrency = source && dest && source.currency !== dest.currency;

  const save = async () => {
    if (!from || !to) return setError('Elige cuenta origen y destino');
    setBusy(true);
    setError(null);
    try {
      const tx = await session.services.transactions.recordTransfer(session.ctx, {
        fromAccountId: from,
        toAccountId: to,
        amount,
        ...(crossCurrency ? { destinationAmount: received } : {}),
        occurredOn: date,
        note: note.trim() || null,
      });
      hapticSuccess();
      toast({ message: 'Transferencia registrada', action: { label: 'Deshacer', onPress: () => void session.services.transactions.deleteTransaction(session.ctx, tx.id).then(session.refresh) } });
      session.refresh();
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title="Transferencia" footer={<Button label="Guardar" busy={busy} disabled={!amount || !from || !to} onPress={save} />}>
      <MoneyInput value={amount} onChange={setAmount} autoFocus currency={source?.currency} />
      <Field label="Desde">
        <AccountPicker accounts={data} value={from} onChange={setFrom} />
      </Field>
      <Field label="Hacia" hint={dest?.type === 'CREDIT_CARD' ? 'Pago de tarjeta: no se cuenta como gasto otra vez.' : undefined}>
        <AccountPicker accounts={data} value={to} onChange={setTo} filter={(a) => a.id !== from} />
      </Field>
      {crossCurrency ? (
        <Field label={`Monto recibido en ${dest!.currency}`} hint="Las cuentas tienen monedas distintas; indica cuánto llegó.">
          <MoneyInput value={received} onChange={setReceived} currency={dest!.currency} accessibilityLabel="Monto recibido" />
        </Field>
      ) : null}
      <Field label="Fecha">
        <DatePicker value={date} onChange={setDate} today={day} />
      </Field>
      <Field label="Notas">
        <Input value={note} onChangeText={setNote} placeholder="Opcional" />
      </Field>
      <Text variant="caption" tone="muted">Una transferencia no cambia tu patrimonio ni tus gastos.</Text>
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
