import { Select } from '../../ui/select';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { errorMessage } from '../../data/errors';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { AccountPicker, DatePicker } from '../../features/pickers';
import { hapticSuccess, useToast } from '../../ui/feedback';
import { MoneyInput } from '../../ui/money';
import { Banner, Button, Field, LoadFailed, Loading, Screen, Text } from '../../ui/primitives';

/** Dividends are investment income, kept apart from salary (spec §84). */
export default function Dividend() {
  const session = useReady();
  const toast = useToast();
  const params = useLocalSearchParams<{ symbol?: string }>();
  const day = today();
  const { data, error: dataError, reload: reloadData } = useData((s) => s.services.finance.snapshot(s.ctx));
  const [symbol, setSymbol] = useState(params.symbol ?? '');
  const [amount, setAmount] = useState('');
  const [tax, setTax] = useState('');
  const [pickedAccountId, setAccountId] = useState<string | null>(null);
  const [date, setDate] = useState(day);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const brokers = (data?.accounts ?? []).filter((a) => a.type === 'BROKERAGE' || a.type === 'INVESTMENT');
  const accountId = pickedAccountId ?? brokers[0]?.id ?? null;
  if (!data) return <Screen back title="Dividendo">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const account = brokers.find((a) => a.id === accountId);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await session.services.investments.recordDividend(session.ctx, { accountId: accountId ?? '', symbol, amount, withholdingTax: tax || '0', occurredOn: date });
      hapticSuccess();
      toast({ message: `Dividendo de ${symbol} registrado` });
      session.refresh();
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen back title="Dividendo" footer={<Button label="Registrar dividendo" busy={busy} disabled={!symbol || !amount} onPress={save} />}>
      <MoneyInput value={amount} onChange={setAmount} autoFocus currency={account?.currency} accessibilityLabel="Dividendo bruto" />
      <Field label="Activo">
        <Select label="Activo" placeholder="Elegir activo…" value={symbol} onChange={(v) => v && setSymbol(v)} options={data.assets.map((a) => ({ id: a.symbol, label: a.symbol }))} />
        {data.assets.length === 0 ? <Text tone="muted" variant="caption">Registra primero una compra.</Text> : null}
      </Field>
      <Field label="Retención de impuestos" hint="Opcional. El dividendo neto es bruto menos retención.">
        <MoneyInput value={tax} onChange={setTax} currency={account?.currency} accessibilityLabel="Retención" />
      </Field>
      {brokers.length > 1 ? (
        <Field label="Cuenta">
          <AccountPicker accounts={brokers} value={accountId} onChange={setAccountId} />
        </Field>
      ) : null}
      <Field label="Fecha">
        <DatePicker value={date} onChange={setDate} today={day} />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
