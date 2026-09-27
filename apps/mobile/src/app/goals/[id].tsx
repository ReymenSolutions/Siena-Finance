import type { LocalDate } from '@siena/domain';
import { filterTransactions, formatMinor, summarizeGoals } from '@siena/domain';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../../data/errors';
import { formatDay, formatLongDate } from '../../data/format';
import { useData, useReady } from '../../data/session';
import { AutoContributions } from '../../features/auto-contributions';
import { buildLookups, today } from '../../features/lookups';
import { MoveMoneySheet } from '../../features/move-money';
import { goBack } from '../../features/navigation';
import { OptionalDatePicker } from '../../features/pickers';
import { TransactionRow } from '../../features/rows';
import { ConfirmSheet, hapticSuccess, Sheet, useToast } from '../../ui/feedback';
import { Amount, MoneyInput } from '../../ui/money';
import { Banner, Button, Card, Divider, Field, Input, Loading, ProgressBar, Row, Screen, SectionTitle, Text } from '../../ui/primitives';
import { space } from '../../ui/theme';

/** One goal: progress, how much to set aside per month, contributions. */
export default function GoalDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useReady();
  const toast = useToast();
  const day = today();
  const [action, setAction] = useState<'add' | 'take' | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'archive' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data } = useData(async (s) => {
    const snap = await s.services.finance.snapshot(s.ctx);
    const goal = summarizeGoals(snap.accounts, snap.transactions, day).find((g) => g.account.id === id) ?? null;
    return { goal, accounts: snap.accounts, rules: snap.rules, txs: goal ? filterTransactions(snap.transactions, { accountIds: [goal.account.id] }, snap) : [], lookups: buildLookups(snap) };
  }, [id, day]);
  if (!data) return <Screen back title="Meta"><Loading /></Screen>;
  const g = data.goal;
  if (!g) return <Screen back title="Meta"><Text tone="muted">Esta meta ya no existe.</Text></Screen>;
  const a = g.account;
  const c = a.currency;
  const s = session.services;
  const done = (message: string) => (hapticSuccess(), toast({ message }), session.refresh());
  const run = async (what: 'archive' | 'delete') => {
    setConfirm(null);
    try {
      if (what === 'delete') {
        await s.accounts.deleteAccount(session.ctx, a.id);
        session.refresh();
        goBack();
      } else {
        await s.accounts.setArchived(session.ctx, a.id, a.archivedAt === null);
        done(a.archivedAt === null ? 'Meta archivada' : 'Meta reactivada');
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen back title={a.name}>
      <Card>
        <Text variant="label" tone="muted">{g.reached ? '¡Meta lograda!' : 'Llevas'}</Text>
        <Amount minor={g.savedMinor} currency={c} variant="display" tone={g.reached ? 'positive' : 'default'} />
        {g.targetMinor !== null ? (
          <>
            <ProgressBar value={g.progress ?? 0} />
            <Row style={{ justifyContent: 'space-between' }}>
              <Text variant="caption" tone="muted">{Math.round((g.progress ?? 0) * 100)}% de <Amount minor={g.targetMinor} currency={c} variant="caption" tone="muted" /></Text>
              {g.remainingMinor ? <Text variant="caption" tone="muted">Faltan <Amount minor={g.remainingMinor} currency={c} variant="caption" tone="muted" /></Text> : null}
            </Row>
          </>
        ) : (
          <Text variant="caption" tone="muted">Sin monto objetivo. Agrégalo en «Editar» para ver tu avance.</Text>
        )}
        {g.dueOn ? <Text variant="caption" tone={g.late ? 'warning' : 'muted'}>Fecha: {formatLongDate(g.dueOn)}{g.late ? ' (ya pasó)' : ''}</Text> : null}
        {g.monthlyNeededMinor !== null && !g.late ? (
          <Banner tone="accent">
            Aparta <Amount minor={g.monthlyNeededMinor} currency={c} variant="caption" /> al mes durante {g.monthsLeft} {g.monthsLeft === 1 ? 'mes' : 'meses'} para llegar el {formatDay(g.dueOn!, day)}.
          </Banner>
        ) : null}
      </Card>
      <Row gap={space.sm}>
        <Button label="Aportar" onPress={() => setAction('add')} style={{ flex: 1 }} />
        <Button kind="secondary" label="Retirar" disabled={g.savedMinor <= 0n} onPress={() => setAction('take')} style={{ flex: 1 }} />
      </Row>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      {!g.reached ? (
        <AutoContributions account={a} rules={data.rules} accounts={data.accounts} suggestedAmountMinor={g.monthlyNeededMinor !== null && !g.late ? g.monthlyNeededMinor / 2n : null} kind="goal" />
      ) : null}
      <SectionTitle title="Aportaciones y retiros" />
      {data.txs.length === 0 ? (
        <Text tone="muted">Todavía no hay movimientos.</Text>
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
      <Button kind="secondary" label="Editar meta" onPress={() => setEditing(true)} />
      <Button kind="ghost" label={a.archivedAt ? 'Reactivar meta' : 'Archivar meta'} onPress={() => setConfirm('archive')} />
      {data.txs.length === 0 ? <Button kind="danger" label="Eliminar meta" onPress={() => setConfirm('delete')} /> : null}

      <MoveMoneySheet
        visible={action === 'add'}
        onClose={() => setAction(null)}
        title={`Aportar a ${a.name}`}
        currency={c}
        accounts={data.accounts}
        accountLabel="¿De qué cuenta?"
        defaultAmount={g.monthlyNeededMinor ? formatMinor(g.monthlyNeededMinor, c) : ''}
        confirmLabel="Aportar"
        onSubmit={async (v) => (await s.transactions.recordTransfer(session.ctx, { fromAccountId: v.accountId!, toAccountId: a.id, amount: v.amount, occurredOn: v.date, note: v.note ?? 'Aportación a meta' }), done('Aportación registrada'))}
      />
      <MoveMoneySheet
        visible={action === 'take'}
        onClose={() => setAction(null)}
        title={`Retirar de ${a.name}`}
        currency={c}
        accounts={data.accounts}
        accountLabel="¿A qué cuenta?"
        confirmLabel="Retirar"
        onSubmit={async (v) => (await s.transactions.recordTransfer(session.ctx, { fromAccountId: a.id, toAccountId: v.accountId!, amount: v.amount, occurredOn: v.date, note: v.note ?? 'Retiro de meta' }), done('Retiro registrado'))}
      />
      <EditGoalSheet visible={editing} onClose={() => setEditing(false)} goal={{ id: a.id, name: a.name, target: g.targetMinor !== null ? formatMinor(g.targetMinor, c) : '', dueOn: g.dueOn, currency: c }} onSaved={() => done('Meta actualizada')} />
      <ConfirmSheet
        visible={confirm !== null}
        title={confirm === 'delete' ? '¿Eliminar meta?' : a.archivedAt ? '¿Reactivar meta?' : '¿Archivar meta?'}
        message={confirm === 'delete' ? 'Solo se puede eliminar sin movimientos.' : 'Se oculta de la lista y conserva su historial. Si aún tiene dinero, retíralo antes.'}
        confirmLabel={confirm === 'delete' ? 'Eliminar' : 'Confirmar'}
        onClose={() => setConfirm(null)}
        onConfirm={() => void run(confirm!)}
      />
    </Screen>
  );
}

function EditGoalSheet({ visible, onClose, goal, onSaved }: { visible: boolean; onClose: () => void; goal: { id: string; name: string; target: string; dueOn: LocalDate | null; currency: string }; onSaved: () => void }) {
  const session = useReady();
  const day = today();
  const [name, setName] = useState(goal.name);
  const [target, setTarget] = useState(goal.target);
  const [dueOn, setDueOn] = useState<LocalDate | null>(goal.dueOn);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    try {
      await session.services.accounts.updateAccount(session.ctx, goal.id as never, { name, target: target || null, dueOn });
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Editar meta">
      <Field label="Nombre">
        <Input value={name} onChangeText={setName} accessibilityLabel="Nombre de la meta" />
      </Field>
      <Field label="Monto objetivo">
        <MoneyInput value={target} onChange={setTarget} currency={goal.currency} accessibilityLabel="Monto objetivo" />
      </Field>
      <Field label="Fecha">
        <OptionalDatePicker value={dueOn} onChange={setDueOn} today={day} />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Guardar" onPress={() => void save()} />
    </Sheet>
  );
}
