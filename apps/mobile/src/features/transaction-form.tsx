import type { Transaction } from '@siena/domain';
import { addDays, findPossibleDuplicates, firstInstallmentOn, formatMinor, installmentAmountMinor, isLocalDate, LocalRuleProvider, parseMoney, rememberedCategory, suggestExpenseCategory } from '@siena/domain';
import { router } from 'expo-router';
import { goBack } from './navigation';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatLongDate } from '../data/format';
import { useData, useReady } from '../data/session';
import { hapticSuccess, useToast } from '../ui/feedback';
import { MoneyInput } from '../ui/money';
import { Banner, Button, Chip, ChipGroup, Field, Input, LoadFailed, Loading, Row, Screen, Text } from '../ui/primitives';
import { today } from './lookups';
import { AccountPicker, CategoryPicker, DatePicker, parseTags } from './pickers';

const rules = new LocalRuleProvider();

/** Months a purchase on a credit card can be paid in. */
const MONTH_OPTIONS = [3, 6, 9, 12, 18, 24];

export interface TransactionFormProps {
  kind: 'EXPENSE' | 'INCOME';
  existing?: Transaction;
  initial?: { amount?: string; merchant?: string; categoryId?: string; accountId?: string; note?: string; date?: string; source?: string };
}

/**
 * Amount → category or merchant → save (spec §15). Everything else has a
 * sensible default and is optional.
 */
export function TransactionForm({ kind, existing, initial = {} }: TransactionFormProps) {
  const session = useReady();
  const toast = useToast();
  const day = today();
  const { data, error: loadError, reload } = useData(async (s) => {
    const [snapshot, settings] = await Promise.all([s.services.finance.snapshot(s.ctx), s.services.settings.getSettings(s.ctx)]);
    return { snapshot, settings };
  });
  const [refund, setRefund] = useState(existing?.type === 'REFUND');
  const [amount, setAmount] = useState(existing ? formatMinor(existing.amountMinor, existing.currency) : initial.amount ?? '');
  const [merchant, setMerchant] = useState(existing?.merchantName ?? initial.merchant ?? '');
  const [pickedCategoryId, setCategoryId] = useState<string | null>(existing?.categoryId ?? initial.categoryId ?? null);
  const [categoryTouched, setCategoryTouched] = useState(!!(existing?.categoryId ?? initial.categoryId));
  const [pickedAccountId, setAccountId] = useState<string | null>(existing?.accountId ?? initial.accountId ?? null);
  const [date, setDate] = useState(existing?.occurredOn ?? (initial.date && isLocalDate(initial.date) && initial.date <= day ? initial.date : day));
  const [note, setNote] = useState(existing?.note ?? initial.note ?? '');
  const [editedTags, setTags] = useState<string | null>(null);
  // «Pagar a meses» (credit card expenses only): how many payments, and the account they come out of.
  const [months, setMonths] = useState<number | null>(null);
  const [payFrom, setPayFrom] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accountId = useMemo(() => {
    if (pickedAccountId || !data) return pickedAccountId;
    const accounts = data.snapshot.accounts.filter((a) => a.archivedAt === null && a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT');
    return data.settings.defaultAccountId ?? accounts.find((a) => a.includeInLiquidity)?.id ?? accounts[0]?.id ?? null;
  }, [pickedAccountId, data]);

  const existingTags = useMemo(
    () => (existing && data ? existing.tagIds.map((id) => data.snapshot.tags.find((t) => t.id === id)?.name).filter(Boolean).map((n) => `#${n}`).join(' ') : ''),
    [existing, data],
  );
  const tags = editedTags ?? existingTags;

  // Merchant memory first (spec §24), then the built-in keyword rules (Costco → Supermercado).
  // Once the person picks a category, their choice wins.
  const suggestedCategoryId = useMemo(() => {
    if (!data || categoryTouched || merchant.trim().length < 2) return null;
    // Expenses: the same rule Gasto rápido and Shortcuts use.
    if (kind === 'EXPENSE') {
      return suggestExpenseCategory(merchant, data.snapshot, { today: day, baseCurrency: session.workspace.baseCurrency });
    }
    const remembered = rememberedCategory(merchant, data.snapshot.transactions);
    const [entry] = rules.parse(`1 ${merchant}`, {
      today: day,
      baseCurrency: session.workspace.baseCurrency,
      categories: data.snapshot.categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
      assets: [],
    }).entries;
    const fromRules = entry?.kind === 'transaction' && entry.type === (kind === 'INCOME' ? 'INCOME' : 'EXPENSE') ? entry.categoryId : null;
    return remembered ?? fromRules;
  }, [merchant, data, categoryTouched, day, kind, session.workspace.baseCurrency]);
  const categoryId = categoryTouched ? pickedCategoryId : suggestedCategoryId;

  const frequent = useMemo(() => {
    if (!data) return [];
    const since = addDays(day, -90);
    const counts = new Map<string, number>();
    for (const t of data.snapshot.transactions) {
      if (t.deletedAt === null && t.categoryId && t.occurredOn >= since && t.type === (kind === 'INCOME' ? 'INCOME' : 'EXPENSE')) {
        counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);
      }
    }
    return [...counts].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  }, [data, day, kind]);

  // UX-004: a failed load says so (and the draft stays in the form state) instead of an endless spinner.
  if (!data) return <Screen back title="…">{loadError ? <LoadFailed onRetry={reload} /> : <Loading />}</Screen>;
  const account = data.snapshot.accounts.find((a) => a.id === accountId);
  const type = kind === 'INCOME' ? 'INCOME' : refund ? 'REFUND' : 'EXPENSE';
  const title = existing ? 'Editar movimiento' : kind === 'INCOME' ? 'Ingreso' : refund ? 'Reembolso' : 'Gasto';

  const onCard = type === 'EXPENSE' && !existing && account?.type === 'CREDIT_CARD';
  const payers = account ? data.snapshot.accounts.filter((a) => a.purpose === null && a.currency === account.currency && a.type !== 'CREDIT_CARD' && a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT' && a.archivedAt === null) : [];
  const payer = payFrom && payers.some((a) => a.id === payFrom) ? payFrom : (payers.find((a) => a.includeInLiquidity)?.id ?? payers[0]?.id ?? null);
  const plan = (() => {
    if (!onCard || !months || !account || !amount) return null;
    try {
      const total = parseMoney(amount, account.currency).amountMinor;
      return total > 0n ? { each: installmentAmountMinor(total, months), first: firstInstallmentOn(account, date) } : null;
    } catch {
      return null;
    }
  })();

  const duplicates = (() => {
    if (existing || !account || !amount) return [];
    try {
      const minor = parseMoney(amount, account.currency).amountMinor;
      return findPossibleDuplicates({ type, amountMinor: minor, accountId: account.id, occurredOn: date, merchantName: merchant.trim() || null }, data.snapshot.transactions);
    } catch {
      return [];
    }
  })();

  const save = async () => {
    if (!accountId) return setError('Elige una cuenta');
    setBusy(true);
    setError(null);
    try {
      const s = session.services.transactions;
      const common = {
        amount,
        accountId,
        categoryId,
        merchantName: merchant.trim() || null,
        note: note.trim() || null,
        occurredOn: date,
        tags: parseTags(tags),
      };
      if (existing) {
        await s.updateTransaction(session.ctx, existing.id, common);
        toast({ message: 'Movimiento actualizado' });
      } else {
        // Only sources a form may legitimately carry (e.g. a scanned receipt).
        const source = initial.source === 'RECEIPT' || initial.source === 'AI_TEXT' || initial.source === 'AI_VOICE' ? initial.source : undefined;
        if (onCard && months && !payer) return setError('Elige la cuenta de donde saldrán las mensualidades');
        const tx = await (type === 'INCOME' ? s.recordIncome : type === 'REFUND' ? s.recordRefund : s.recordExpense).call(s, session.ctx, { ...common, ...(source ? { source } : {}) });
        let scheduled = false;
        let warning: string | null = null;
        if (onCard && months && payer) {
          try {
            await session.services.recurring.createInstallmentPlan(session.ctx, { name: merchant.trim() || 'Compra', cardAccountId: accountId, fromAccountId: payer, amount, months, purchaseOn: date });
            scheduled = true;
          } catch (e) {
            // The purchase is recorded (saving again would duplicate it): say what is missing and leave the form.
            warning = `Gasto registrado, pero no se pudieron programar las mensualidades: ${errorMessage(e)}`;
          }
        }
        toast({
          message: warning ?? `${type === 'INCOME' ? 'Ingreso' : type === 'REFUND' ? 'Reembolso' : 'Gasto'} registrado${scheduled ? ` a ${months} meses` : ''}`,
          action: {
            label: 'Deshacer',
            onPress: () => void s.deleteTransaction(session.ctx, tx.id).then(session.refresh),
          },
        });
      }
      hapticSuccess();
      session.refresh();
      goBack();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      back
      title={title}
      footer={
        duplicates.length > 0 ? (
          // Visible right where the person taps, never below the fold: repeating a
          // purchase (two coffees today) is normal and must stay one tap away.
          <View style={{ gap: 8 }}>
            <Text variant="caption" tone="warning">
              Ya registraste un movimiento igual {date === day ? 'hoy' : 'ese día'} (mismo monto, comercio y cuenta). ¿Es otro?
            </Text>
            <Row gap={8}>
              <Button kind="secondary" label="Es el mismo" style={{ flex: 1 }} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
              <Button label="Registrar otro" busy={busy} disabled={!amount} style={{ flex: 1 }} onPress={save} />
            </Row>
          </View>
        ) : (
          <Button label="Guardar" busy={busy} disabled={!amount} onPress={save} />
        )
      }
    >
      <MoneyInput value={amount} onChange={setAmount} autoFocus={!existing} currency={account && account.currency !== session.workspace.baseCurrency ? account.currency : undefined} />
      {kind === 'EXPENSE' && !existing ? (
        <ChipGroup>
          <Chip label="Gasto" selected={!refund} onPress={() => setRefund(false)} />
          <Chip label="Reembolso" selected={refund} onPress={() => setRefund(true)} />
        </ChipGroup>
      ) : null}
      <Field label="Comercio o descripción" hint="Opcional">
        <Input value={merchant} onChangeText={setMerchant} placeholder={kind === 'INCOME' ? 'Nómina, cliente…' : 'Costco, Uber, Starbucks…'} autoCapitalize="words" />
      </Field>
      <Field label="Categoría">
        <CategoryPicker
          categories={data.snapshot.categories}
          kind={kind === 'INCOME' ? 'INCOME' : 'EXPENSE'}
          value={categoryId}
          frequent={frequent}
          onChange={(id) => {
            setCategoryTouched(true);
            setCategoryId(id);
          }}
        />
      </Field>
      <Field label="Cuenta">
        <AccountPicker accounts={data.snapshot.accounts} value={accountId} onChange={setAccountId} />
      </Field>
      {onCard ? (
        <Field label="Pagar a meses" hint={plan ? `${months} pagos de ${formatMinor(plan.each, account!.currency)} · el primero el ${formatLongDate(plan.first)}` : 'Registras la compra completa y Siena programa las mensualidades.'}>
          <ChipGroup>
            <Chip label="De contado" selected={months === null} onPress={() => setMonths(null)} />
            {MONTH_OPTIONS.map((m) => (
              <Chip key={m} label={`${m} meses`} selected={months === m} onPress={() => setMonths(m)} />
            ))}
          </ChipGroup>
        </Field>
      ) : null}
      {onCard && months ? (
        <Field label="Las mensualidades salen de">
          {payers.length > 0 ? <AccountPicker accounts={payers} value={payer} onChange={setPayFrom} /> : <Text tone="muted" variant="caption">No tienes una cuenta en {account!.currency} de donde pagar.</Text>}
        </Field>
      ) : null}
      <Field label="Fecha">
        <DatePicker value={date} onChange={setDate} today={day} />
      </Field>
      <Field label="Etiquetas" hint="Separadas por espacio: #ViajeCancun #Trabajo">
        <Input value={tags} onChangeText={setTags} placeholder="#Etiqueta" autoCapitalize="none" />
      </Field>
      <Field label="Notas">
        <Input value={note} onChangeText={setNote} placeholder="Opcional" multiline />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
