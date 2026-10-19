import type { QuickIncomeResult } from '@siena/domain';
import { parseMoney } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { QuickAccountChooser } from '../features/quick-account';
import { deleteWithUndo } from '../features/transaction-actions';
import { hapticSuccess, useToast } from '../ui/feedback';
import { Icon } from '../ui/Icon';
import { MoneyInput } from '../ui/money';
import { Banner, Button, Input, LoadFailed, Loading, Screen, Text } from '../ui/primitives';
import { space, usePalette } from '../ui/theme';

const validAmount = (value: string) => {
  try {
    return parseMoney(value, 'MXN').amountMinor > 0n;
  } catch {
    return false;
  }
};

/**
 * «Ingreso rápido»: amount → where it came from → saved in the account chosen for it. Off in the + menu until
 * the person turns it on (Personalizar). Same path as every income, so balances and budgets follow.
 */
export default function IngresoRapido() {
  const session = useReady();
  const toast = useToast();
  const p = usePalette();
  const [step, setStep] = useState<'amount' | 'concept'>('amount');
  const [amount, setAmount] = useState('');
  const [concept, setConcept] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<QuickIncomeResult | null>(null);
  const [pickedAccount, setPickedAccount] = useState<string | null>(null);
  const [always, setAlways] = useState(false);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => ({ account: await s.services.quickIncome.defaultAccount(s.ctx), snapshot: await s.services.finance.snapshot(s.ctx) }));

  const accounts = data?.snapshot.accounts.filter((a) => a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT' && a.type !== 'CREDIT_CARD') ?? [];
  const target = accounts.find((a) => a.id === (pickedAccount ?? data?.account?.id)) ?? data?.account ?? null;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await session.services.quickIncome.record(session.ctx, { amount, concept: concept.trim(), account: pickedAccount || undefined });
      if (always && pickedAccount) await session.services.settings.updateSettings(session.ctx, { quickAccounts: { incomeAccountId: pickedAccount } });
      hapticSuccess();
      session.refresh();
      setDone(result);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Screen back title="Ingreso rápido" footer={<Button label="Listo" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}>
        <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.xxl }} accessibilityLiveRegion="polite">
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: p.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" size={36} color={p.accentInk} />
          </View>
          <Text variant="title" style={{ textAlign: 'center' }} accessibilityRole="header">{done.message}</Text>
          <Text variant="heading" style={{ textAlign: 'center' }}>{done.detail}</Text>
          <Text tone="muted" style={{ textAlign: 'center' }}>
            {done.account.name} · {done.category ? `${done.category.icon} ${done.category.name}` : 'Sin categoría'}
          </Text>
        </View>
        <Button kind="secondary" label="Editar" onPress={() => router.replace({ pathname: '/transaction/[id]', params: { id: done.transaction.id, edit: '1' } } as never)} />
        <Button
          kind="ghost"
          label="Deshacer"
          onPress={() => {
            void deleteWithUndo(session, toast, done.transaction);
            if (router.canGoBack()) router.back();
            else router.replace('/');
          }}
        />
      </Screen>
    );
  }

  if (!data) return <Screen back title="Ingreso rápido">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;

  if (step === 'amount') {
    return (
      <Screen back title="Ingreso rápido" footer={<Button label="Continuar" disabled={!validAmount(amount) || !target} onPress={() => setStep('concept')} />}>
        <Text variant="display" accessibilityRole="header">¿Cuánto recibiste?</Text>
        <MoneyInput value={amount} onChange={setAmount} autoFocus currency={target?.currency} accessibilityLabel="¿Cuánto recibiste?" />
        {!data.account ? <Banner tone="warning">Primero agrega una cuenta para registrar ingresos.</Banner> : null}
        {data.account ? (
          <QuickAccountChooser label="¿A qué cuenta llegó?" accounts={accounts} savedId={data.account.id} value={pickedAccount} onChange={setPickedAccount} always={always} onAlways={setAlways} />
        ) : null}
      </Screen>
    );
  }

  return (
    <Screen back title="Ingreso rápido" footer={<Button label="Guardar ingreso" busy={busy} disabled={!concept.trim() || !validAmount(amount)} onPress={() => void save()} />}>
      <Text variant="display" accessibilityRole="header">¿De dónde viene?</Text>
      <Input
        value={concept}
        onChangeText={setConcept}
        autoFocus
        placeholder="Nómina, cliente, venta, reembolso…"
        autoCapitalize="sentences"
        returnKeyType="done"
        onSubmitEditing={() => concept.trim() && void save()}
        accessibilityLabel="¿De dónde viene?"
        maxLength={120}
      />
      <Text variant="caption" tone="muted">Cuenta: {target?.name ?? '—'}. Se registra con fecha de hoy.</Text>
      <Button kind="ghost" label={`Cambiar monto (${amount || '0'})`} onPress={() => setStep('amount')} />
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
