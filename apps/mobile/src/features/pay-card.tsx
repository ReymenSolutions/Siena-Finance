import type { Account, CreditCardStatement } from '@siena/domain';
import { addDays, addMonths, formatMinor, parseMoney } from '@siena/domain';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatLongDate } from '../data/format';
import { useReady } from '../data/session';
import { hapticSuccess, Sheet, useToast } from '../ui/feedback';
import { MoneyInput } from '../ui/money';
import { Banner, Button, Card, Divider, Field, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';
import { today } from './lookups';
import { AccountPicker } from './pickers';

type Choice = 'minimum' | 'noInterest' | 'statement' | 'current' | 'other';

/**
 * «Pago de tarjetas de crédito», like the bank's app: the statement period and the date to pay by, then the amount
 * to choose (mínimo, para no generar intereses, saldo al corte, saldo actual, otra cantidad) and the account it
 * comes from. It records an ordinary transfer to the card.
 */
export function PayCardSheet({ visible, onClose, statement, card, accounts }: { visible: boolean; onClose: () => void; statement: CreditCardStatement | null; card: Account; accounts: readonly Account[] }) {
  const session = useReady();
  const toast = useToast();
  const p = usePalette();
  const c = card.currency;
  const minimum = card.installmentMinor ?? null;
  const options: { id: Choice; label: string; amount: bigint | null; disabled?: boolean }[] = [
    { id: 'minimum', label: 'Pago mínimo', amount: minimum, disabled: minimum === null },
    { id: 'noInterest', label: 'Pago para no generar intereses', amount: statement?.payToAvoidInterestMinor ?? null, disabled: !statement },
    { id: 'statement', label: 'Saldo al corte', amount: statement?.statementBalanceMinor ?? null, disabled: !statement },
    { id: 'current', label: 'Saldo actual', amount: statement?.currentOwedMinor ?? null, disabled: !statement },
    { id: 'other', label: 'Otra cantidad', amount: null },
  ];
  // The default is what avoids interest; without a cut-off day, the free amount.
  const [picked, setPicked] = useState<Choice | null>(null);
  const choice: Choice = picked ?? (statement && statement.payToAvoidInterestMinor > 0n ? 'noInterest' : 'other');
  const [other, setOther] = useState('');
  const [from, setFrom] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sources = accounts.filter((a) => a.purpose === null && a.currency === c && a.type !== 'CREDIT_CARD' && a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT' && a.archivedAt === null && a.id !== card.id);
  const source = from ?? sources.find((a) => a.includeInLiquidity)?.id ?? sources[0]?.id ?? null;
  const selected = options.find((o) => o.id === choice)!;
  let amountMinor: bigint | null = selected.amount;
  if (choice === 'other') {
    try {
      amountMinor = other ? parseMoney(other, c).amountMinor : null;
    } catch {
      amountMinor = null;
    }
  }
  const valid = amountMinor !== null && amountMinor > 0n && source !== null;

  const pay = async () => {
    if (!valid || !source || amountMinor === null) return;
    setBusy(true);
    setError(null);
    try {
      await session.services.transactions.recordTransfer(session.ctx, { fromAccountId: source, toAccountId: card.id, amount: formatMinor(amountMinor, c), occurredOn: today(), note: `Pago de ${card.name}` });
      hapticSuccess();
      toast({ message: `Pago de ${formatMinor(amountMinor, c)} registrado` });
      session.refresh();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const start = statement ? addDays(addMonths(statement.statementOn, -1), 1) : null;
  return (
    <Sheet visible={visible} onClose={onClose} title="Pago de tarjeta">
      <Text tone="muted">{card.name}</Text>
      {statement ? (
        <Card>
          <Row2 label="Inicio del periodo" value={formatLongDate(start!)} />
          <Divider />
          <Row2 label="Fin del periodo" value={formatLongDate(statement.statementOn)} />
          <Divider />
          <Row2 label="Debo pagar antes del" value={`${formatLongDate(statement.dueOn)}${statement.dueEstimated ? ' (aprox.)' : ''}`} />
        </Card>
      ) : (
        <Banner>Agrega el día de corte y de pago de la tarjeta (Editar) para ver el periodo y los montos del estado de cuenta.</Banner>
      )}
      <Text variant="heading">Elige el pago:</Text>
      {options.map((o) => {
        const on = choice === o.id;
        return (
          <Pressable
            key={o.id}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled: !!o.disabled }}
            accessibilityLabel={`${o.label}${o.amount !== null ? ` ${formatMinor(o.amount, c)}` : ''}`}
            disabled={o.disabled}
            onPress={() => setPicked(o.id)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, opacity: o.disabled ? 0.45 : 1 }}
          >
            <View style={{ width: 24, height: 24, borderRadius: radius.pill, borderWidth: 2, borderColor: on ? p.accentInk : p.border, alignItems: 'center', justifyContent: 'center' }}>
              {on ? <View style={{ width: 12, height: 12, borderRadius: radius.pill, backgroundColor: p.accentInk }} /> : null}
            </View>
            <Text style={{ flex: 1, fontWeight: on ? '700' : '400' }}>{o.label}</Text>
            <Text style={{ fontWeight: '700' }}>{o.amount !== null ? formatMinor(o.amount, c) : o.id === 'minimum' ? 'Sin definir' : ''}</Text>
          </Pressable>
        );
      })}
      {choice === 'other' ? <MoneyInput value={other} onChange={setOther} currency={c} accessibilityLabel="Otra cantidad" autoFocus /> : null}
      <Field label="¿De qué cuenta sale?">
        {sources.length > 0 ? <AccountPicker accounts={sources} value={source} onChange={setFrom} /> : <Text tone="muted" variant="caption">No tienes una cuenta en {c} de donde pagar.</Text>}
      </Field>
      <Text variant="caption" tone="faint">Los pagos desde otros bancos se reflejan en tu estado de cuenta en 24 a 48 horas hábiles. Aquí solo registras que lo pagaste.</Text>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label={valid && amountMinor ? `Registrar pago de ${formatMinor(amountMinor, c)}` : 'Registrar pago'} busy={busy} disabled={!valid} onPress={() => void pay()} />
    </Sheet>
  );
}

function Row2({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
      <Text tone="muted">{label}</Text>
      <Text style={{ fontWeight: '700', flexShrink: 1, textAlign: 'right' }}>{value}</Text>
    </View>
  );
}
