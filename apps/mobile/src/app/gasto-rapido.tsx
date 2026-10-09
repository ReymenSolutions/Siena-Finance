import type { QuickExpenseResult } from '@siena/domain';
import { parseMoney, suggestExpenseCategory } from '@siena/domain';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { today } from '../features/lookups';
import { QuickAccountChooser } from '../features/quick-account';
import { deleteWithUndo } from '../features/transaction-actions';
import { hapticSuccess, useToast } from '../ui/feedback';
import { Icon } from '../ui/Icon';
import { MoneyInput } from '../ui/money';
import { Banner, Button, Input, Loading, Screen, Text } from '../ui/primitives';
import { space, usePalette } from '../ui/theme';

type Params = { amount?: string; concept?: string; account?: string; category?: string; currency?: string; date?: string; note?: string; source?: string };

function validAmount(raw: string): boolean {
  try {
    return parseMoney(raw, 'MXN').amountMinor > 0n;
  } catch {
    return false;
  }
}

/**
 * Gasto rápido: ¿Cuánto gastaste? → ¿Qué compraste? → saved with defaults
 * (now, default account and its currency, suggested category).
 *
 * Also the entry point for Apple Shortcuts:
 *   siena://gasto-rapido?amount=250&concept=Gasolina[&account=…&category=…&currency=…&date=AAAA-MM-DD&note=…]
 * With amount and concept the expense is recorded right away (after the lock
 * screen, if enabled) and the confirmation offers Undo. With only an amount,
 * it opens on the second step. Both paths call the same domain service.
 */
export default function GastoRapido() {
  const session = useReady();
  const toast = useToast();
  const p = usePalette();
  const params = useLocalSearchParams<Params>();
  const day = today();
  const fromLink = !!params.amount && !!params.concept;
  const [step, setStep] = useState<'amount' | 'concept'>(params.amount ? 'concept' : 'amount');
  const [amount, setAmount] = useState(params.amount ?? '');
  const [concept, setConcept] = useState('');
  const [busy, setBusy] = useState(fromLink);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<QuickExpenseResult | null>(null);
  const [pickedAccount, setPickedAccount] = useState<string | null>(null);
  const [always, setAlways] = useState(false);
  const linkHandled = useRef(false);

  const { data } = useData(async (s) => {
    const [account, snapshot] = await Promise.all([s.services.quickExpense.defaultAccount(s.ctx), s.services.finance.snapshot(s.ctx)]);
    return { account, snapshot };
  });

  const record = async (input: { amount: string; concept: string } & Omit<Params, 'amount' | 'concept'>) => {
    setBusy(true);
    setError(null);
    try {
      const result = await session.services.quickExpense.record(session.ctx, {
        amount: input.amount,
        concept: input.concept,
        account: input.account || pickedAccount || undefined,
        category: input.category || undefined,
        currency: input.currency || undefined,
        date: input.date || undefined,
        note: input.note || undefined,
        // Typed by hand (even when a Shortcut opened this screen): «Compra auto-detectada» is only what arrives by itself.
        source: 'QUICK_ENTRY',
      });
      // «Usar siempre esta cuenta»: the picked account becomes the quick expense account.
      if (always && pickedAccount && !input.account) await session.services.settings.updateSettings(session.ctx, { quickAccounts: { expenseAccountId: pickedAccount } });
      hapticSuccess();
      session.refresh();
      setDone(result);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // Deep link from a Shortcut: record once, with the same validation as the form.
  useEffect(() => {
    if (!fromLink || linkHandled.current) return;
    linkHandled.current = true;
    void record({ ...params, amount: params.amount!, concept: params.concept!, source: params.source ?? 'shortcut' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromLink]);

  if (done) {
    return (
      <Screen back title="Gasto rápido" footer={<Button label="Listo" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}>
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

  if (fromLink && busy) return <Screen back title="Gasto rápido"><Loading /></Screen>;

  if (step === 'amount') {
    return (
      <Screen
        back
        title="Gasto rápido"
        footer={<Button label="Continuar" disabled={!validAmount(amount)} onPress={() => setStep('concept')} />}
      >
        <Text variant="display" accessibilityRole="header">¿Cuánto gastaste?</Text>
        <MoneyInput value={amount} onChange={setAmount} autoFocus currency={(data?.snapshot.accounts.find((a) => a.id === (pickedAccount ?? data.account?.id)) ?? data?.account)?.currency} accessibilityLabel="¿Cuánto gastaste?" />
        {data && !data.account ? <Banner tone="warning">Primero agrega una cuenta para registrar gastos.</Banner> : null}
        {data?.account ? (
          <QuickAccountChooser
            label="¿Con qué cuenta?"
            accounts={data.snapshot.accounts.filter((a) => a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT')}
            savedId={data.account.id}
            value={pickedAccount}
            onChange={setPickedAccount}
            always={always}
            onAlways={setAlways}
          />
        ) : null}
        {data?.account ? <Text variant="caption" tone="muted">Se registrará con fecha y hora de ahora.</Text> : null}
      </Screen>
    );
  }

  const suggested =
    data && concept.trim().length >= 2
      ? suggestExpenseCategory(concept, data.snapshot, { today: day, baseCurrency: session.workspace.baseCurrency })
      : null;
  const suggestedCategory = suggested ? data?.snapshot.categories.find((c) => c.id === suggested) : undefined;
  const save = () => void record({ amount, concept: concept.trim() });

  return (
    <Screen
      back
      title="Gasto rápido"
      footer={<Button label="Guardar gasto" busy={busy} disabled={!concept.trim() || !validAmount(amount)} onPress={save} />}
    >
      <Text variant="display" accessibilityRole="header">¿Qué compraste?</Text>
      <Input
        value={concept}
        onChangeText={setConcept}
        autoFocus
        placeholder="Café, gasolina, súper, Uber…"
        autoCapitalize="sentences"
        returnKeyType="done"
        onSubmitEditing={() => concept.trim() && save()}
        accessibilityLabel="¿Qué compraste?"
        maxLength={120}
      />
      <Text variant="caption" tone="muted">
        {concept.trim().length < 2
          ? 'Siena sugerirá la categoría; podrás cambiarla después.'
          : suggestedCategory
            ? `Categoría: ${suggestedCategory.icon} ${suggestedCategory.name} (puedes cambiarla después)`
            : 'Sin categoría por ahora; podrás asignarla después.'}
      </Text>
      <Text variant="caption" tone="muted">Cuenta: {(data?.snapshot.accounts.find((a) => a.id === (pickedAccount ?? data.account?.id)) ?? data?.account)?.name ?? '—'}</Text>
      <Button kind="ghost" label={`Cambiar monto (${amount || '0'})`} onPress={() => setStep('amount')} />
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
