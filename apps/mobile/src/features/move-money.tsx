import type { Account, LocalDate } from '@siena/domain';
import { useState } from 'react';
import { errorMessage } from '../data/errors';
import { Sheet } from '../ui/feedback';
import { MoneyInput } from '../ui/money';
import { Banner, Button, Field, Input, Text } from '../ui/primitives';
import { today } from './lookups';
import { AccountPicker, DatePicker } from './pickers';

export interface MoveMoneyValues {
  readonly accountId: string | null;
  readonly amount: string;
  readonly date: LocalDate;
  readonly note: string | null;
}

/**
 * One sheet for every money action on a debt or goal: «Me pagó», «Le presté
 * más», «Registrar pago», «Aportar»… With `accountLabel` it also asks which
 * of your accounts the money comes from or goes to (same currency only).
 */
export function MoveMoneySheet({
  visible,
  onClose,
  title,
  hint,
  currency,
  accounts,
  accountLabel,
  preferredAccountId,
  defaultAmount = '',
  confirmLabel,
  onSubmit,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  hint?: string;
  currency: string;
  /** Your everyday accounts to pick from; omit for changes that move no money. */
  accounts?: readonly Account[];
  accountLabel?: string;
  /** The account to preselect (e.g. where this person paid last time). */
  preferredAccountId?: string | null;
  defaultAmount?: string;
  confirmLabel: string;
  onSubmit: (values: MoveMoneyValues) => Promise<void>;
}) {
  const day = today();
  const [amount, setAmount] = useState(defaultAmount);
  const [picked, setPicked] = useState<string | null>(null);
  const [date, setDate] = useState<LocalDate>(day);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastDefault, setLastDefault] = useState(defaultAmount);
  // A new action (another default) starts from its own suggested amount.
  if (defaultAmount !== lastDefault) {
    setLastDefault(defaultAmount);
    setAmount(defaultAmount);
  }

  const options = (accounts ?? []).filter((a) => a.currency === currency && a.purpose === null && a.archivedAt === null && a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT');
  const accountId = picked ?? options.find((a) => a.id === preferredAccountId)?.id ?? options.find((a) => a.includeInLiquidity)?.id ?? options[0]?.id ?? null;
  const needsAccount = accounts !== undefined;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ accountId: needsAccount ? accountId : null, amount, date, note: note.trim() || null });
      setNote('');
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {hint ? <Text tone="muted">{hint}</Text> : null}
      <MoneyInput value={amount} onChange={setAmount} currency={currency} />
      {needsAccount ? (
        <Field label={accountLabel ?? 'Cuenta'}>
          {options.length > 0 ? (
            <AccountPicker accounts={options} value={accountId} onChange={setPicked} />
          ) : (
            <Text tone="muted" variant="caption">No tienes cuentas en {currency}. Crea una en Cuentas.</Text>
          )}
        </Field>
      ) : null}
      <Field label="Fecha">
        <DatePicker value={date} onChange={setDate} today={day} />
      </Field>
      <Input value={note} onChangeText={setNote} placeholder="Nota (opcional)" accessibilityLabel="Nota" />
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label={confirmLabel} busy={busy} disabled={!amount || (needsAccount && !accountId)} onPress={() => void submit()} />
    </Sheet>
  );
}
