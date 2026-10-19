import type { Account, LocalDate } from '@siena/domain';
import { filterTransactions, formatMinor, LEND_PERIOD_LABELS, summarizeLoans, summarizeReceivables } from '@siena/domain';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../../data/errors';
import { formatDay, formatLongDate } from '../../data/format';
import { useData, useReady } from '../../data/session';
import { AutoContributions } from '../../features/auto-contributions';
import { ConsiderInBudgets } from '../../features/budget-plan';
import type { LendChoice } from '../../features/lend-interest';
import { LendInterestFields, lendChoiceOf } from '../../features/lend-interest';
import { LoanRateFields, rateText } from '../../features/loan-rate';
import { buildLookups, today } from '../../features/lookups';
import type { MoveMoneyValues } from '../../features/move-money';
import { MoveMoneySheet } from '../../features/move-money';
import { goBack } from '../../features/navigation';
import { OptionalDatePicker } from '../../features/pickers';
import { TransactionRow } from '../../features/rows';
import { ConfirmSheet, hapticSuccess, Sheet, useToast } from '../../ui/feedback';
import { Amount, MoneyInput } from '../../ui/money';
import { Banner, Button, Card, Divider, Field, Input, LoadFailed, Loading, ProgressBar, Row, Screen, SectionTitle, Text } from '../../ui/primitives';
import { space } from '../../ui/theme';

type Action = 'repaid' | 'lend' | 'owesMore' | 'forgive' | 'pay' | 'charge' | 'bank' | null;

/** One person who owes you, or one debt you owe: figures, actions and history. */
export default function DebtDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useReady();
  const toast = useToast();
  const day = today();
  const [action, setAction] = useState<Action>(null);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'archive' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snap = await s.services.finance.snapshot(s.ctx);
    const account = snap.accounts.find((a) => a.id === id) ?? null;
    return {
      account,
      accounts: snap.accounts,
      rules: snap.rules,
      receivable: summarizeReceivables(snap.accounts, snap.transactions, snap.fx, day).find((r) => r.account.id === id) ?? null,
      loan: summarizeLoans(snap.accounts, snap.transactions, snap.fx, day).find((l) => l.account.id === id) ?? null,
      txs: account ? filterTransactions(snap.transactions, { accountIds: [account.id] }, snap) : [],
      lookups: buildLookups(snap),
    };
  }, [id, day]);

  if (!data) return <Screen back title="Deuda">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const { account, receivable: r, loan: l } = data;
  if (!account || (!r && !l)) return <Screen back title="Deuda"><Text tone="muted">Ya no existe.</Text></Screen>;
  const c = account.currency;
  const s = session.services;
  // Where this person paid you last time: preselected for the next payment.
  const lastPaidInto = data.txs.filter((t) => t.type === 'TRANSFER' && t.accountId === account.id && t.destinationAccountId).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0]?.destinationAccountId ?? null;
  const done = (message: string) => {
    hapticSuccess();
    toast({ message });
    session.refresh();
  };
  const transfer = (from: string, to: string, v: MoveMoneyValues, note: string) =>
    s.transactions.recordTransfer(session.ctx, { fromAccountId: from, toAccountId: to, amount: v.amount, occurredOn: v.date, note: v.note ?? note });

  const run = async (what: 'archive' | 'delete') => {
    setConfirm(null);
    try {
      if (what === 'delete') {
        await s.accounts.deleteAccount(session.ctx, account.id);
        session.refresh();
        goBack();
      } else {
        await s.accounts.setArchived(session.ctx, account.id, account.archivedAt === null);
        done(account.archivedAt === null ? 'Archivado' : 'Reactivado');
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen back title={account.name}>
      {r ? (
        <Card>
          <Text variant="label" tone="muted">{r.settled ? 'Ya no te debe' : 'Te debe'}</Text>
          <Amount minor={r.owedMinor > 0n ? r.owedMinor : 0n} currency={c} variant="display" tone={r.settled ? 'default' : 'positive'} />
          {r.lentMinor > 0n ? <ProgressBar value={Number(r.repaidMinor + r.forgivenMinor) / Number(r.lentMinor)} /> : null}
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="caption" tone="muted">Prestado <Amount minor={r.lentMinor} currency={c} variant="caption" tone="muted" /></Text>
            <Text variant="caption" tone="muted">Te ha pagado <Amount minor={r.repaidMinor} currency={c} variant="caption" tone="muted" /></Text>
          </Row>
          {r.forgivenMinor > 0n ? <Text variant="caption" tone="muted">Condonado: <Amount minor={r.forgivenMinor} currency={c} variant="caption" tone="muted" /></Text> : null}
          {r.dueOn ? <Text variant="caption" tone={r.overdue ? 'warning' : 'muted'}>{r.overdue ? 'Venció: ' : 'Prometió pagar: '}{formatLongDate(r.dueOn)}</Text> : null}
          {account.lendRateBps && account.lendPeriod ? (
            <Text variant="caption" tone="muted">
              Interés {LEND_PERIOD_LABELS[account.lendPeriod]}: {rateText(account.lendRateBps)}% · cobrado hasta hoy {formatMinor(account.lendInterestMinor, c)} · se suma solo cada periodo; los pagos bajan primero el capital
            </Text>
          ) : null}
          {account.notes ? <Text variant="caption" tone="muted">{account.notes}</Text> : null}
        </Card>
      ) : null}
      {l ? (
        <Card>
          <Text variant="label" tone="muted">{l.paidOff ? 'Pagada por completo' : 'Debes'}</Text>
          <Amount minor={l.owedMinor} currency={c} variant="display" />
          {l.progress !== null ? <ProgressBar value={l.progress} /> : null}
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="caption" tone="muted">Original <Amount minor={l.originalMinor} currency={c} variant="caption" tone="muted" /></Text>
            <Text variant="caption" tone="muted">Pagado <Amount minor={l.paidMinor} currency={c} variant="caption" tone="muted" /></Text>
          </Row>
          {l.chargesMinor > 0n ? <Text variant="caption" tone="muted">Intereses y cargos: <Amount minor={l.chargesMinor} currency={c} variant="caption" tone="muted" /></Text> : null}
          {l.installmentMinor ? (
            <Text variant="caption" tone="muted">
              Pago <Amount minor={l.installmentMinor} currency={c} variant="caption" tone="muted" />
              {l.paymentsLeft !== null ? ` · ${l.paymentsLeft} ${l.paymentsLeft === 1 ? 'pago restante' : 'pagos restantes'}` : ''}
            </Text>
          ) : null}
          {l.nextPaymentOn ? <Text variant="caption" tone="muted">Próximo pago: {formatDay(l.nextPaymentOn, day)} ({formatLongDate(l.nextPaymentOn)})</Text> : null}
          {l.endsOn ? <Text variant="caption" tone="muted">Termina: {formatLongDate(l.endsOn)}</Text> : null}
          {account.interestRateBps ? <Text variant="caption" tone="muted">Tasa: {rateText(account.interestRateBps)}% anual{account.interestVat ? ` + IVA${account.interestVatBps !== null ? ` (${rateText(account.interestVatBps)}% del interés)` : ''}` : ''} · los pagos automáticos suman primero los intereses</Text> : null}
          {account.institution ? <Text variant="caption" tone="muted">Con: {account.institution}</Text> : null}
        </Card>
      ) : null}

      {r ? (
        <View style={{ gap: space.sm }}>
          <Row gap={space.sm}>
            <Button label="Me pagó" disabled={r.settled} onPress={() => setAction('repaid')} style={{ flex: 1 }} />
            <Button kind="secondary" label="Le presté más" onPress={() => setAction('lend')} style={{ flex: 1 }} />
          </Row>
          <Row gap={space.sm}>
            <Button kind="secondary" label="Me debe más" onPress={() => setAction('owesMore')} style={{ flex: 1 }} />
            <Button kind="secondary" label="Condonar" disabled={r.settled} onPress={() => setAction('forgive')} style={{ flex: 1 }} />
          </Row>
        </View>
      ) : null}
      {l ? (
        <Row gap={space.sm}>
          <Button label="Registrar pago" disabled={l.paidOff} onPress={() => setAction('pay')} style={{ flex: 1 }} />
          <Button kind="secondary" label="Interés o cargo" onPress={() => setAction('charge')} style={{ flex: 1 }} />
        </Row>
      ) : null}
      {l ? <Button kind="ghost" label="Igualar al saldo de mi banco" onPress={() => setAction('bank')} /> : null}
      {l && !l.paidOff ? <ConsiderInBudgets commitmentKey={`loan:${account.id}`} name={account.name} /> : null}
      {l && !l.paidOff ? (
        <AutoContributions account={account} rules={data.rules} accounts={data.accounts} suggestedAmountMinor={l.installmentMinor} startOn={l.nextPaymentOn} kind="loan" />
      ) : null}
      {error ? <Banner tone="negative">{error}</Banner> : null}

      <SectionTitle title="Historial" />
      {data.txs.length === 0 ? (
        <Text tone="muted">Sin movimientos.</Text>
      ) : (
        <Card>
          {data.txs.slice(0, 50).map((tx, i) => (
            <View key={tx.id}>
              {i > 0 ? <Divider /> : null}
              <TransactionRow tx={tx} lookups={data.lookups} today={day} />
            </View>
          ))}
        </Card>
      )}
      <Button kind="secondary" label="Editar" onPress={() => setEditing(true)} />
      {(r?.settled || l?.paidOff) ? <Button kind="ghost" label={account.archivedAt ? 'Reactivar' : 'Archivar'} onPress={() => setConfirm('archive')} /> : null}
      {data.txs.length === 0 ? <Button kind="danger" label="Eliminar" onPress={() => setConfirm('delete')} /> : null}

      {/* Money actions */}
      <MoveMoneySheet
        visible={action === 'repaid'}
        onClose={() => setAction(null)}
        title={`${account.name} te pagó`}
        currency={c}
        accounts={data.accounts}
        hint="El dinero se suma a la cuenta que elijas (nómina, efectivo, otra) y se resta de lo que te debe."
        accountLabel="¿En qué cuenta lo recibiste?"
        preferredAccountId={lastPaidInto}
        defaultAmount={r && r.owedMinor > 0n ? formatMinor(r.owedMinor, c) : ''}
        confirmLabel="Registrar pago recibido"
        onSubmit={async (v) => (await transfer(account.id, v.accountId!, v, 'Pago recibido'), done('Pago registrado'))}
      />
      <MoveMoneySheet
        visible={action === 'lend'}
        onClose={() => setAction(null)}
        title={`Prestar más a ${account.name}`}
        currency={c}
        accounts={data.accounts}
        accountLabel="¿De qué cuenta salió?"
        confirmLabel="Registrar préstamo"
        onSubmit={async (v) => (await transfer(v.accountId!, account.id, v, 'Préstamo'), done('Préstamo registrado'))}
      />
      <MoveMoneySheet
        visible={action === 'owesMore'}
        onClose={() => setAction(null)}
        title={`${account.name} te debe más`}
        hint="Para algo que ya pagaste antes (en efectivo, con tarjeta…). No mueve tus cuentas."
        currency={c}
        confirmLabel="Agregar a lo que me debe"
        onSubmit={async (v) => (await s.obligations.addOwed(session.ctx, { accountId: account.id, amount: v.amount, occurredOn: v.date, note: v.note }), done('Actualizado'))}
      />
      <MoveMoneySheet
        visible={action === 'forgive'}
        onClose={() => setAction(null)}
        title="Condonar"
        hint="Le perdonas parte o todo lo que te debe. Baja tu patrimonio, porque ese dinero ya no regresará."
        currency={c}
        defaultAmount={r && r.owedMinor > 0n ? formatMinor(r.owedMinor, c) : ''}
        confirmLabel="Condonar"
        onSubmit={async (v) => (await s.obligations.writeOff(session.ctx, { accountId: account.id, amount: v.amount, occurredOn: v.date, note: v.note }), done('Condonado'))}
      />
      <MoveMoneySheet
        visible={action === 'pay'}
        onClose={() => setAction(null)}
        title={`Pago a ${account.name}`}
        currency={c}
        accounts={data.accounts}
        accountLabel="¿De qué cuenta pagaste?"
        defaultAmount={l ? formatMinor(l.installmentMinor && l.installmentMinor < l.owedMinor ? l.installmentMinor : l.owedMinor, c) : ''}
        confirmLabel="Registrar pago"
        onSubmit={async (v) => (await transfer(v.accountId!, account.id, v, 'Pago de deuda'), done('Pago registrado'))}
      />
      <MoveMoneySheet
        visible={action === 'charge'}
        onClose={() => setAction(null)}
        title="Interés o cargo"
        hint="Aumenta lo que debes sin mover tus cuentas."
        currency={c}
        confirmLabel="Agregar"
        onSubmit={async (v) => (await s.obligations.addOwed(session.ctx, { accountId: account.id, amount: v.amount, occurredOn: v.date, note: v.note ?? 'Intereses' }), done('Cargo agregado'))}
      />
      <MoveMoneySheet
        visible={action === 'bank'}
        onClose={() => setAction(null)}
        title="Saldo según tu banco"
        hint="Escribe el «Saldo actual» que muestra la app de tu banco. Siena registra la diferencia como ajuste y desde ahí sigue con tus pagos automáticos."
        currency={c}
        confirmLabel="Igualar saldo"
        defaultAmount={l ? formatMinor(l.owedMinor, c) : ''}
        onSubmit={async (v) => {
          const tx = await s.transactions.recordAdjustment(session.ctx, { accountId: account.id, newBalance: `-${v.amount}`, occurredOn: v.date, note: v.note ?? 'Saldo según el banco' });
          done(tx ? 'Saldo igualado al del banco' : 'El saldo ya coincidía');
        }}
      />
      <EditDebtSheet account={account} visible={editing} onClose={() => setEditing(false)} onSaved={() => done('Guardado')} />
      <ConfirmSheet
        visible={confirm !== null}
        title={confirm === 'delete' ? '¿Eliminar?' : account.archivedAt ? '¿Reactivar?' : '¿Archivar?'}
        message={confirm === 'delete' ? 'Solo se puede eliminar sin movimientos.' : 'Se oculta de la lista, pero conserva su historial.'}
        confirmLabel={confirm === 'delete' ? 'Eliminar' : 'Confirmar'}
        onClose={() => setConfirm(null)}
        onConfirm={() => void run(confirm!)}
      />
    </Screen>
  );
}

function EditDebtSheet({ account, visible, onClose, onSaved }: { account: Account; visible: boolean; onClose: () => void; onSaved: () => void }) {
  const session = useReady();
  const day = today();
  const loan = account.purpose === 'LOAN';
  const [name, setName] = useState(account.name);
  const [institution, setInstitution] = useState(account.institution ?? '');
  const [dueOn, setDueOn] = useState<LocalDate | null>(account.dueOn);
  const [installment, setInstallment] = useState(account.installmentMinor ? formatMinor(account.installmentMinor, account.currency) : '');
  const [payDay, setPayDay] = useState(account.paymentDueDay ? String(account.paymentDueDay) : '');
  const [notes, setNotes] = useState(account.notes ?? '');
  const [rate, setRate] = useState(rateText(account.interestRateBps));
  const [vat, setVat] = useState(account.interestRateBps ? account.interestVat : true);
  const [vatRate, setVatRate] = useState(rateText(account.interestVatBps));
  const [lendPeriod, setLendPeriod] = useState<LendChoice>(lendChoiceOf(account));
  const [lendRate, setLendRate] = useState(rateText(account.lendRateBps));
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    try {
      await session.services.accounts.updateAccount(session.ctx, account.id, {
        name,
        dueOn,
        notes: notes.trim() || null,
        ...(!loan ? { lendRate: lendPeriod === 'NONE' ? null : lendRate || null, lendPeriod: lendPeriod === 'NONE' ? null : lendPeriod, lendStartOn: day } : {}),
        ...(loan ? { institution: institution.trim() || null, installment: installment || null, paymentDueDay: payDay ? Math.min(31, Math.max(1, Number(payDay))) : null, interestRate: rate || null, interestVat: vat, interestVatRate: vat ? vatRate || null : null } : {}),
      });
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Editar">
      <Field label="Nombre">
        <Input value={name} onChangeText={setName} accessibilityLabel="Nombre" />
      </Field>
      {loan ? (
        <>
          <Field label="¿Con quién?">
            <Input value={institution} onChangeText={setInstitution} accessibilityLabel="Acreedor" />
          </Field>
          <Field label="Pago (mensual o quincenal)">
            <MoneyInput value={installment} onChange={setInstallment} currency={account.currency} accessibilityLabel="Pago mensual" />
          </Field>
          <LoanRateFields rate={rate} onRate={setRate} vat={vat} onVat={setVat} vatRate={vatRate} onVatRate={setVatRate} />
          <Field label="Día de pago">
            <Input value={payDay} onChangeText={(t) => setPayDay(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" accessibilityLabel="Día de pago" />
          </Field>
        </>
      ) : null}
      {!loan ? <LendInterestFields period={lendPeriod} onPeriod={setLendPeriod} rate={lendRate} onRate={setLendRate} currency={account.currency} amount="" startOn={account.lendStartOn ?? day} dueOn={dueOn} /> : null}
      <Field label={loan ? 'Termina' : 'Prometió pagar'}>
        <OptionalDatePicker value={dueOn} onChange={setDueOn} today={day} />
      </Field>
      <Field label="Nota">
        <Input value={notes} onChangeText={setNotes} multiline accessibilityLabel="Nota" />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Guardar" onPress={() => void save()} />
    </Sheet>
  );
}
