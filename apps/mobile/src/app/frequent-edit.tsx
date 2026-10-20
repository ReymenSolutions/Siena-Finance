import { formatMinor, parseMoney, uuidv7 } from '@siena/domain';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useData, useReady } from '../data/session';
import type { CustomFrequent } from '../data/frequents';
import { useFrequentPrefs } from '../data/frequents';
import { goBack } from '../features/navigation';
import { AccountPicker, CategoryPicker } from '../features/pickers';
import { useToast } from '../ui/feedback';
import { MoneyInput } from '../ui/money';
import { Banner, Button, Field, Input, LoadFailed, Loading, Screen, Segmented, Text } from '../ui/primitives';

/**
 * Add a frecuente by hand, or edit one. Editing a detected frecuente saves
 * it as your own (with your amount and name) and hides the detected one.
 */
export default function FrequentEdit() {
  const session = useReady();
  const toast = useToast();
  const params = useLocalSearchParams<{ id?: string; autoKey?: string; type?: string; name?: string; amount?: string; accountId?: string; categoryId?: string }>();
  const [prefs, save] = useFrequentPrefs(session.workspace.id);
  const existing = params.id ? prefs.custom.find((c) => c.id === params.id) ?? null : null;
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    return { accounts: snapshot.accounts.filter((a) => a.archivedAt === null && a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT'), categories: snapshot.categories };
  });
  const [type, setType] = useState<'EXPENSE' | 'INCOME'>(existing?.type ?? (params.type === 'INCOME' ? 'INCOME' : 'EXPENSE'));
  const [name, setName] = useState(existing?.name ?? params.name ?? '');
  const [amount, setAmount] = useState(existing?.amount ?? params.amount ?? '');
  const [pickedAccount, setAccount] = useState<string | null>(existing?.accountId ?? params.accountId ?? null);
  const [categoryId, setCategory] = useState<string | null>(existing?.categoryId ?? params.categoryId ?? null);
  const [error, setError] = useState<string | null>(null);

  if (!data) return <Screen back title="Frecuente">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const accountId = pickedAccount ?? data.accounts.find((a) => a.includeInLiquidity)?.id ?? data.accounts[0]?.id ?? null;
  const account = data.accounts.find((a) => a.id === accountId);
  const editing = !!existing || !!params.autoKey;

  const submit = () => {
    if (!name.trim()) return setError('Escribe un nombre, por ejemplo «Café» o «Uber».');
    if (!account) return setError('Elige una cuenta.');
    let minor: bigint;
    try {
      minor = parseMoney(amount, account.currency).amountMinor;
    } catch {
      return setError('Escribe un monto válido.');
    }
    if (minor <= 0n) return setError('El monto debe ser mayor a cero.');
    const item: CustomFrequent = {
      id: existing?.id ?? uuidv7(),
      type,
      name: name.trim(),
      amount: formatMinor(minor, account.currency),
      accountId: account.id,
      categoryId,
    };
    save({
      custom: existing ? prefs.custom.map((c) => (c.id === existing.id ? item : c)) : [...prefs.custom, item],
      hidden: params.autoKey && !prefs.hidden.includes(params.autoKey) ? [...prefs.hidden, params.autoKey] : prefs.hidden,
    });
    toast({ message: editing ? 'Frecuente actualizado' : 'Frecuente agregado' });
    goBack();
  };

  return (
    <Screen back title={editing ? 'Editar frecuente' : 'Nuevo frecuente'} footer={<Button label="Guardar frecuente" onPress={submit} />}>
      <Segmented
        options={[
          { value: 'EXPENSE', label: 'Gasto' },
          { value: 'INCOME', label: 'Ingreso' },
        ]}
        value={type}
        onChange={(v) => (setType(v), setCategory(null))}
      />
      <Field label="Nombre" hint="Aparece en la lista y como comercio del movimiento.">
        <Input value={name} onChangeText={setName} placeholder={type === 'EXPENSE' ? 'Ej. Café, Uber, Gasolina' : 'Ej. Nómina'} accessibilityLabel="Nombre del frecuente" />
      </Field>
      <Field label="Monto">
        <MoneyInput value={amount} onChange={setAmount} currency={account?.currency} />
      </Field>
      <Field label="Cuenta">
        <AccountPicker accounts={data.accounts} value={accountId} onChange={setAccount} />
      </Field>
      <Field label="Categoría">
        <CategoryPicker categories={data.categories} kind={type} value={categoryId} onChange={setCategory} />
      </Field>
      <Text variant="caption" tone="faint">Tus frecuentes se guardan en este dispositivo. Tocar uno registra el movimiento de hoy.</Text>
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
