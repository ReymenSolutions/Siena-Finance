import type { AccountId, LocalDate } from '@siena/domain';
import { addDays, endOfMonth } from '@siena/domain';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { errorMessage } from '../../data/errors';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import type { LendChoice } from '../../features/lend-interest';
import { LendInterestFields } from '../../features/lend-interest';
import { LoanRateFields } from '../../features/loan-rate';
import { AccountPicker, DatePicker, OptionalDatePicker } from '../../features/pickers';
import { hapticSuccess, useToast } from '../../ui/feedback';
import { MoneyInput } from '../../ui/money';
import { Banner, Button, Field, Input, LoadFailed, Loading, Screen, Segmented, Text } from '../../ui/primitives';

type Kind = 'RECEIVABLE' | 'LOAN';

/**
 * «Me deben»: someone who owes you (money you lent from an account, or
 * something they owe you for). «Debo»: a loan or credit you owe.
 */
export default function NewDebt() {
  const session = useReady();
  const toast = useToast();
  const day = today();
  const params = useLocalSearchParams<{ kind?: string }>();
  const kind: Kind = params.kind === 'LOAN' ? 'LOAN' : 'RECEIVABLE';
  const { data, error: dataError, reload: reloadData } = useData(async (s) => (await s.services.finance.snapshot(s.ctx)).accounts.filter((a) => a.archivedAt === null));
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [moved, setMoved] = useState<'yes' | 'no'>(kind === 'RECEIVABLE' ? 'yes' : 'no');
  const [pickedAccount, setAccount] = useState<string | null>(null);
  const [date, setDate] = useState<LocalDate>(day);
  const [dueOn, setDueOn] = useState<LocalDate | null>(null);
  const [notes, setNotes] = useState('');
  const [institution, setInstitution] = useState('');
  const [original, setOriginal] = useState('');
  const [installment, setInstallment] = useState('');
  const [payDay, setPayDay] = useState('');
  const [rate, setRate] = useState('');
  const [vat, setVat] = useState(true);
  const [vatRate, setVatRate] = useState('');
  const [lendPeriod, setLendPeriod] = useState<LendChoice>('NONE');
  const [lendRate, setLendRate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data) return <Screen back title="…">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  // Lending can come from a credit card (you paid something for them with it); a loan is never deposited to one.
  const everyday = data.filter((a) => a.purpose === null && a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT' && (kind === 'RECEIVABLE' || a.type !== 'CREDIT_CARD'));
  const accountId = pickedAccount ?? everyday.find((a) => a.includeInLiquidity)?.id ?? everyday[0]?.id ?? null;
  const account = everyday.find((a) => a.id === accountId);
  const currency = moved === 'yes' && account ? account.currency : session.workspace.baseCurrency;
  const existing = kind === 'RECEIVABLE' ? data.find((a) => a.purpose === 'RECEIVABLE' && a.name.trim().toLowerCase() === name.trim().toLowerCase() && a.currency === currency) : undefined;

  const save = async () => {
    if (!name.trim()) return setError(kind === 'RECEIVABLE' ? 'Escribe el nombre de la persona.' : 'Escribe un nombre, por ejemplo «Crédito auto».');
    if (!amount) return setError('Escribe el monto.');
    if (moved === 'yes' && !accountId) return setError('Elige la cuenta.');
    setBusy(true);
    setError(null);
    const s = session.services;
    let createdId: AccountId | null = null;
    try {
      let targetId: AccountId;
      if (existing) {
        targetId = existing.id;
      } else {
        const created = await s.accounts.createAccount(session.ctx, {
          name: name.trim(),
          type: 'OTHER',
          currency,
          purpose: kind,
          dueOn,
          notes: notes.trim() || null,
          ...(kind === 'RECEIVABLE' && lendPeriod !== 'NONE' && lendRate ? { lendRate, lendPeriod, lendStartOn: date } : {}),
          ...(kind === 'LOAN'
            ? {
                institution: institution.trim() || null,
                openingBalance: moved === 'no' ? amount : '0',
                target: original || (moved === 'no' ? amount : null) || amount,
                installment: installment || null,
                paymentDueDay: payDay ? Math.min(31, Math.max(1, Number(payDay))) : null,
                interestRate: rate || null,
                interestVat: vat,
                interestVatRate: vatRate || null,
              }
            : {}),
        });
        createdId = created.id;
        targetId = created.id;
      }
      if (kind === 'RECEIVABLE') {
        if (moved === 'yes') await s.transactions.recordTransfer(session.ctx, { fromAccountId: accountId!, toAccountId: targetId, amount, occurredOn: date, note: notes.trim() || 'Préstamo' });
        else await s.obligations.addOwed(session.ctx, { accountId: targetId, amount, occurredOn: date, note: notes.trim() || null });
      } else if (moved === 'yes') {
        // The lender deposited the money: it leaves the loan and lands in your account.
        await s.transactions.recordTransfer(session.ctx, { fromAccountId: targetId, toAccountId: accountId!, amount, occurredOn: date, note: 'Préstamo recibido' });
      }
      hapticSuccess();
      toast({ message: kind === 'RECEIVABLE' ? `Registrado: ${name.trim()} te debe` : 'Deuda registrada' });
      session.refresh();
      router.replace(`/debts/${targetId}` as never);
    } catch (e) {
      if (createdId && !existing) await s.accounts.deleteAccount(session.ctx, createdId).catch(() => undefined);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const title = kind === 'RECEIVABLE' ? 'Alguien me debe' : 'Nueva deuda';
  return (
    <Screen back title={title} footer={<Button label="Guardar" busy={busy} onPress={() => void save()} />}>
      <Field label={kind === 'RECEIVABLE' ? '¿Quién te debe?' : 'Nombre de la deuda'} hint={existing ? `Ya tienes a ${existing.name}: se sumará a lo que te debe.` : undefined}>
        <Input value={name} onChangeText={setName} placeholder={kind === 'RECEIVABLE' ? 'Ej. Juan Pérez' : 'Ej. Crédito auto, Préstamo de papá'} accessibilityLabel={kind === 'RECEIVABLE' ? 'Nombre de la persona' : 'Nombre de la deuda'} autoFocus />
      </Field>
      {kind === 'LOAN' ? (
        <Field label="¿Con quién?">
          <Input value={institution} onChangeText={setInstitution} placeholder="Banco, tienda o persona (opcional)" accessibilityLabel="Acreedor" />
        </Field>
      ) : null}
      <Field label={kind === 'RECEIVABLE' ? '¿Cuánto te debe?' : '¿Cuánto debes hoy?'}>
        <MoneyInput value={amount} onChange={setAmount} currency={currency} />
      </Field>
      <Field label={kind === 'RECEIVABLE' ? '¿Salió dinero de una de tus cuentas?' : '¿Te depositaron ese dinero ahora?'}>
        <Segmented
          options={
            kind === 'RECEIVABLE'
              ? [
                  { value: 'yes', label: 'Sí, le presté' },
                  { value: 'no', label: 'No, me debe por otra cosa' },
                ]
              : [
                  { value: 'no', label: 'Ya lo debía' },
                  { value: 'yes', label: 'Sí, me depositaron' },
                ]
          }
          value={moved}
          onChange={(v) => setMoved(v as 'yes' | 'no')}
        />
        <Text variant="caption" tone="faint">
          {kind === 'RECEIVABLE'
            ? moved === 'yes'
              ? 'Se descuenta de tu cuenta y queda como dinero que te deben: tu patrimonio no cambia.'
              : 'Ej. pagaste la cena en efectivo antes y te debe su parte. No mueve tus cuentas.'
            : moved === 'yes'
              ? 'El dinero entra a tu cuenta y queda la deuda por pagar.'
              : 'Solo registra lo que debes hoy; no mueve tus cuentas.'}
        </Text>
      </Field>
      {moved === 'yes' ? (
        <Field label={kind === 'RECEIVABLE' ? 'Cuenta de la que salió' : 'Cuenta donde llegó'}>
          <AccountPicker accounts={everyday} value={accountId} onChange={setAccount} />
        </Field>
      ) : null}
      <Field label="Fecha">
        <DatePicker value={date} onChange={setDate} today={day} />
      </Field>
      {kind === 'LOAN' ? (
        <>
          <Field label="Pago (mensual o quincenal)" hint="Opcional. Con él Siena calcula cuántos pagos te faltan.">
            <MoneyInput value={installment} onChange={setInstallment} currency={currency} accessibilityLabel="Pago mensual" />
          </Field>
          <Field label="Día de pago" hint="Opcional, 1 a 31. Aparece en el Calendario.">
            <Input value={payDay} onChangeText={(t) => setPayDay(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" placeholder="Ej. 5" accessibilityLabel="Día de pago" />
          </Field>
          <LoanRateFields rate={rate} onRate={setRate} vat={vat} onVat={setVat} vatRate={vatRate} onVatRate={setVatRate} />
          <Field label="Monto original" hint="Opcional: lo que te prestaron al inicio, para ver tu avance.">
            <MoneyInput value={original} onChange={setOriginal} currency={currency} accessibilityLabel="Monto original" />
          </Field>
        </>
      ) : null}
      {kind === 'RECEIVABLE' && !existing ? (
        <LendInterestFields period={lendPeriod} onPeriod={setLendPeriod} rate={lendRate} onRate={setLendRate} currency={currency} amount={amount} startOn={date} dueOn={dueOn} />
      ) : null}
      <Field label={kind === 'RECEIVABLE' ? '¿Cuándo prometió pagarte?' : '¿Cuándo termina?'}>
        <OptionalDatePicker
          value={dueOn}
          onChange={setDueOn}
          today={day}
          presets={kind === 'RECEIVABLE' ? [{ label: 'En una semana', date: addDays(day, 7) }, { label: 'Fin de mes', date: endOfMonth(day) }] : []}
        />
      </Field>
      <Field label="Nota">
        <Input value={notes} onChangeText={setNotes} placeholder={kind === 'RECEIVABLE' ? 'Ej. Boletos del concierto' : 'Opcional'} multiline />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
