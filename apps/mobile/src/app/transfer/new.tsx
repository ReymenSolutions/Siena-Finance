import type { Account } from '@siena/domain';
import { calculateAccountBalance, convertBetween, formatMinor, parseMoney } from '@siena/domain';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { errorMessage } from '../../data/errors';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { goBack } from '../../features/navigation';
import { AccountPicker, DatePicker } from '../../features/pickers';
import { hapticSuccess, useToast } from '../../ui/feedback';
import { Amount, MoneyInput } from '../../ui/money';
import { Banner, Button, Field, Input, Loading, Screen, Text } from '../../ui/primitives';

/**
 * Moving money between own accounts is neither income nor expense (spec §27).
 * Paying a credit card is a transfer to the card (spec §29).
 */
export default function NewTransfer() {
  const session = useReady();
  const toast = useToast();
  const params = useLocalSearchParams<{ to?: string; from?: string; amount?: string }>();
  const day = today();
  const { data: snap } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    const accounts = snapshot.accounts.filter((a) => a.archivedAt === null);
    const balances = new Map(accounts.map((a) => [a.id, calculateAccountBalance(a, snapshot.transactions, snapshot.investmentTransactions)]));
    return { accounts, balances, fx: snapshot.fx };
  });
  const data = snap?.accounts;
  const [pickedFrom, setFrom] = useState<string | null>(params.from ?? null);
  const [to, setTo] = useState<string | null>(params.to ?? null);
  const [amount, setAmount] = useState(params.amount ?? '');
  // null = follow the exchange-rate suggestion; a string = typed by the user.
  const [received, setReceived] = useState<string | null>(null);
  const [date, setDate] = useState(day);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from = pickedFrom ?? data?.find((a) => a.includeInLiquidity)?.id ?? data?.[0]?.id ?? null;

  if (!data) return <Screen back title="Transferencia"><Loading /></Screen>;
  const source = data.find((a) => a.id === from);
  const dest = data.find((a) => a.id === to);
  const crossCurrency = !!(source && dest && source.currency !== dest.currency);
  const minorOf = (value: string, currency: string): bigint | null => {
    try {
      return value.trim() ? parseMoney(value, currency).amountMinor : null;
    } catch {
      return null;
    }
  };
  const amountMinor = source ? minorOf(amount, source.currency) : null;
  // Suggested amount in the destination currency from the saved exchange rates.
  const suggested = crossCurrency && amountMinor !== null && amountMinor > 0n ? convertBetween(snap!.fx, amountMinor, source!.currency, dest!.currency, date) : null;
  const receivedText = received ?? (suggested !== null ? formatMinor(suggested, dest!.currency) : '');
  const receivedMinor = crossCurrency ? minorOf(receivedText, dest!.currency) : null;
  const missingReceived = crossCurrency && (receivedMinor === null || receivedMinor <= 0n);

  const save = async () => {
    if (!from || !to) return setError('Elige cuenta origen y destino');
    if (missingReceived) return setError(`Indica cuánto llegó en ${dest!.currency}.`);
    setBusy(true);
    setError(null);
    try {
      const tx = await session.services.transactions.recordTransfer(session.ctx, {
        fromAccountId: from,
        toAccountId: to,
        amount,
        ...(crossCurrency ? { destinationAmount: receivedText } : {}),
        occurredOn: date,
        note: note.trim() || null,
      });
      hapticSuccess();
      toast({ message: 'Transferencia registrada', action: { label: 'Deshacer', onPress: () => void session.services.transactions.deleteTransaction(session.ctx, tx.id).then(session.refresh) } });
      session.refresh();
      goBack();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title="Transferencia" footer={<Button label="Guardar" busy={busy} disabled={!amount || !from || !to || missingReceived} onPress={save} />}>
      <MoneyInput value={amount} onChange={setAmount} autoFocus currency={source?.currency} />
      <Field label="Desde">
        <AccountPicker accounts={data} value={from} onChange={setFrom} withPurpose />
      </Field>
      {source ? <Available account={source} balance={snap!.balances.get(source.id) ?? 0n} amountMinor={amountMinor} /> : null}
      <Field label="Hacia" hint={dest?.type === 'CREDIT_CARD' ? 'Pago de tarjeta: no se cuenta como gasto otra vez.' : undefined}>
        <AccountPicker accounts={data} value={to} onChange={setTo} filter={(a) => a.id !== from} withPurpose />
      </Field>
      {crossCurrency ? (
        <Field
          label={`Monto recibido en ${dest!.currency}`}
          hint={
            received === null && suggested !== null
              ? 'Calculado con tu tipo de cambio guardado. Ajústalo si llegó otra cantidad.'
              : suggested === null
                ? `Las cuentas tienen monedas distintas; indica cuánto llegó. Guarda un tipo de cambio de ${source!.currency === snap!.fx.baseCurrency ? dest!.currency : source!.currency} en Configuración para calcularlo solo.`
                : 'Las cuentas tienen monedas distintas; indica cuánto llegó.'
          }
        >
          <MoneyInput value={receivedText} onChange={setReceived} currency={dest!.currency} accessibilityLabel="Monto recibido" />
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

/** «Disponible» in the source account, with a warning when the transfer exceeds it. */
function Available({ account, balance, amountMinor }: { account: Account; balance: bigint; amountMinor: bigint | null }) {
  const isCard = account.type === 'CREDIT_CARD';
  const limit = isCard ? account.creditLimitMinor ?? null : null;
  const available = isCard ? (limit !== null ? limit + balance : null) : balance;
  if (available === null) return null;
  const over = amountMinor !== null && amountMinor > available;
  return (
    <Text variant="caption" tone={over ? 'warning' : 'muted'}>
      {isCard ? 'Crédito disponible' : account.type === 'BROKERAGE' ? 'Efectivo disponible en el broker' : 'Disponible'}: <Amount minor={available} currency={account.currency} variant="caption" tone={over ? 'warning' : 'default'} />
      {over ? ' · el monto supera lo disponible' : ''}
    </Text>
  );
}
