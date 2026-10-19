import type { RecurrenceFrequency, RecurringRule, Transaction } from '@siena/domain';
import { FREQUENCY_LABELS, formatMinor } from '@siena/domain';
import { goBack } from './navigation';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { ConfirmSheet, hapticSuccess, useToast } from '../ui/feedback';
import { MoneyInput } from '../ui/money';
import { Banner, Button, Chip, ChipGroup, Field, Input, LoadFailed, Loading, Row, Screen, Segmented, Text, Toggle } from '../ui/primitives';
import { today } from './lookups';
import { AccountPicker, CategoryPicker, DatePicker } from './pickers';

const FREQS: RecurrenceFrequency[] = ['MONTHLY', 'SEMI_MONTHLY', 'WEEKLY', 'DAILY', 'YEARLY'];

/** Recurring rules (spec §35). Nothing is posted automatically; each occurrence is confirmed. */
export interface RecurringPreset {
  readonly type?: RecurringRule['type'];
  readonly name?: string;
  readonly amount?: string;
  readonly destinationId?: string;
  readonly startOn?: string;
  readonly frequency?: RecurrenceFrequency;
  readonly autoPost?: boolean;
}

export function RecurringForm({ existing, fromTransaction, preset }: { existing?: RecurringRule; fromTransaction?: Transaction; preset?: RecurringPreset }) {
  const session = useReady();
  const toast = useToast();
  const day = today();
  const { data, error: dataError, reload: reloadData } = useData((s) => s.services.finance.snapshot(s.ctx));
  const src = fromTransaction && (fromTransaction.type === 'EXPENSE' || fromTransaction.type === 'INCOME' || fromTransaction.type === 'TRANSFER') ? fromTransaction : undefined;
  const [type, setType] = useState<RecurringRule['type']>(existing?.type ?? (src?.type as RecurringRule['type'] | undefined) ?? preset?.type ?? 'EXPENSE');
  const [editedName, setName] = useState<string | null>(null);
  const [amount, setAmount] = useState(existing ? formatMinor(existing.amountMinor, existing.currency) : src ? formatMinor(src.amountMinor, src.currency) : preset?.amount ?? '');
  const [pickedAccountId, setAccountId] = useState<string | null>(existing?.accountId ?? src?.accountId ?? null);
  const [destinationId, setDestinationId] = useState<string | null>(existing?.destinationAccountId ?? src?.destinationAccountId ?? preset?.destinationId ?? null);
  const [categoryId, setCategoryId] = useState<string | null>(existing?.categoryId ?? src?.categoryId ?? null);
  const [frequency, setFrequency] = useState<RecurrenceFrequency>(existing?.frequency ?? preset?.frequency ?? 'MONTHLY');
  const [autoPost, setAutoPost] = useState(existing?.autoPost ?? preset?.autoPost ?? false);
  const [interval, setIntervalValue] = useState(String(existing?.interval ?? 1));
  const [lastDay, setLastDay] = useState(existing?.dayOfMonth === 'LAST');
  const [startOn, setStartOn] = useState(existing?.startOn ?? src?.occurredOn ?? (preset?.startOn as typeof day | undefined) ?? day);
  const [editedSubscription, setSubscription] = useState<boolean | null>(null);
  // From a movement: name the rule after its merchant (or category), and
  // pre-mark subscriptions coming from the Suscripciones category.
  const srcCategory = src ? data?.categories.find((c) => c.id === src.categoryId) : undefined;
  const name = editedName ?? existing?.name ?? (src?.merchantName || srcCategory?.name || preset?.name || '');
  const subscription = editedSubscription ?? existing?.isSubscription ?? (srcCategory ? /suscrip/i.test(srcCategory.name) : false);
  const [active, setActive] = useState(existing?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accountId = pickedAccountId ?? data?.settings?.defaultAccountId ?? data?.accounts.find((a) => a.includeInLiquidity)?.id ?? null;
  if (!data) return <Screen back title="Recurrente">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;

  const save = async () => {
    setBusy(true);
    setError(null);
    const input = {
      name: name.trim(),
      type,
      amount,
      accountId: accountId ?? '',
      destinationAccountId: type === 'TRANSFER' ? destinationId : null,
      categoryId: type === 'TRANSFER' ? null : categoryId,
      merchantName: name.trim() || null,
      frequency,
      interval: Math.max(1, Number(interval) || 1),
      startOn,
      dayOfMonth: frequency === 'MONTHLY' && lastDay ? ('LAST' as const) : null,
      isSubscription: type === 'EXPENSE' && subscription,
      isActive: active,
      autoPost,
    };
    try {
      if (existing) await session.services.recurring.updateRule(session.ctx, existing.id, input);
      else await session.services.recurring.createRule(session.ctx, input, src ? { linkTransactionId: src.id } : {});
      hapticSuccess();
      toast({ message: existing ? 'Recurrente actualizado' : src ? 'Recurrente creado a partir del movimiento' : 'Recurrente creado' });
      session.refresh();
      goBack();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title={existing ? 'Editar recurrente' : src ? 'Convertir en recurrente' : 'Nuevo recurrente'} footer={<Button label="Guardar" busy={busy} disabled={!name.trim() || !amount} onPress={save} />}>
      {src ? (
        <Text variant="caption" tone="muted">
          Este movimiento contará como el pago de su fecha, así que no aparecerá como pendiente ni se descontará dos veces.
        </Text>
      ) : (
        <Segmented options={[{ value: 'EXPENSE', label: 'Pago' }, { value: 'INCOME', label: 'Ingreso' }, { value: 'TRANSFER', label: 'Transferencia' }]} value={type} onChange={setType} />
      )}
      <Field label="Nombre">
        <Input value={name} onChangeText={setName} autoFocus={!existing} placeholder={type === 'INCOME' ? 'Nómina' : type === 'TRANSFER' ? 'Ahorro mensual' : 'Netflix, renta, internet…'} />
      </Field>
      <Field label="Monto">
        <MoneyInput value={amount} onChange={setAmount} />
      </Field>
      <Field label="Frecuencia">
        <ChipGroup>
          {FREQS.map((f) => <Chip key={f} label={FREQUENCY_LABELS[f]} selected={frequency === f} onPress={() => setFrequency(f)} />)}
        </ChipGroup>
      </Field>
      {frequency !== 'SEMI_MONTHLY' ? (
        <Field label={`Cada cuántos ${frequency === 'MONTHLY' ? 'meses' : frequency === 'WEEKLY' ? 'semanas' : frequency === 'YEARLY' ? 'años' : 'días'}`}>
          <Input value={interval} onChangeText={(t) => setIntervalValue(t.replace(/\D/g, ''))} keyboardType="number-pad" />
        </Field>
      ) : null}
      {frequency === 'MONTHLY' ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <Text>Último día de cada mes</Text>
          <Toggle value={lastDay} onValueChange={setLastDay} accessibilityLabel="Último día de cada mes" />
        </Row>
      ) : null}
      <Field label="Primera fecha" hint={frequency === 'SEMI_MONTHLY' ? 'Se repite el día 15 y el último día de cada mes.' : 'Define el día en que se repite.'}>
        <DatePicker value={startOn} onChange={setStartOn} today={day} />
      </Field>
      <Field label={type === 'TRANSFER' ? 'Desde' : 'Cuenta'}>
        {/* Transfers can also start at «Me deben»: someone who pays you back on a schedule. */}
        <AccountPicker accounts={data.accounts} value={accountId} onChange={setAccountId} withPurpose={type === 'TRANSFER'} />
      </Field>
      {type === 'TRANSFER' ? (
        <Field label="Hacia">
          <AccountPicker accounts={data.accounts} value={destinationId} onChange={setDestinationId} filter={(a) => a.id !== accountId} withPurpose />
        </Field>
      ) : (
        <Field label="Categoría">
          <CategoryPicker categories={data.categories} kind={type === 'INCOME' ? 'INCOME' : 'EXPENSE'} value={categoryId} onChange={setCategoryId} />
        </Field>
      )}
      {type === 'EXPENSE' ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text>Es una suscripción</Text>
            <Text variant="caption" tone="muted">Aparece en el total de suscripciones.</Text>
          </View>
          <Toggle value={subscription} onValueChange={setSubscription} accessibilityLabel="Es una suscripción" />
        </Row>
      ) : null}
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Text>Registrar automáticamente</Text>
          <Text variant="caption" tone="muted">
            {autoPost
              ? 'Tu banco lo cobra o deposita solo (descuento por nómina, domiciliación): Siena lo registra en cada fecha y actualiza los saldos. Te avisamos con una notificación.'
              : 'Siena te recuerda cada fecha y tú lo confirmas.'}
          </Text>
        </View>
        <Toggle value={autoPost} onValueChange={setAutoPost} accessibilityLabel="Registrar automáticamente" />
      </Row>
      {existing ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <Text>Activo</Text>
          <Toggle value={active} onValueChange={setActive} accessibilityLabel="Activo" />
        </Row>
      ) : null}
      {error ? <Banner tone="negative">{error}</Banner> : null}
      {existing ? <Button kind="danger" label="Eliminar recurrente" onPress={() => setConfirm(true)} /> : null}
      <ConfirmSheet
        visible={confirm}
        title="¿Eliminar recurrente?"
        message="Los movimientos ya registrados se conservan."
        confirmLabel="Eliminar"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          await session.services.recurring.deleteRule(session.ctx, existing!.id);
          session.refresh();
          goBack();
        }}
      />
    </Screen>
  );
}
