import { addMonths, filterTransactions, investmentsToCsv, startOfMonth, transactionsToCsv } from '@siena/domain';
import { useState } from 'react';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { today } from '../features/lookups';
import { shareTextFile } from '../features/share-file';
import { useToast } from '../ui/feedback';
import { Banner, Button, Card, Chip, ChipGroup, Field, Loading, Screen, Text } from '../ui/primitives';

type Range = 'month' | '3m' | 'year' | 'all';

/** CSV export with date/account filters (spec §57). Files are generated on the device. */
export default function Export() {
  const session = useReady();
  const toast = useToast();
  const day = today();
  const [range, setRange] = useState<Range>('month');
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { data } = useData((s) => s.services.finance.snapshot(s.ctx));
  if (!data) return <Screen back title="Exportar"><Loading /></Screen>;
  const from = range === 'month' ? startOfMonth(day) : range === '3m' ? startOfMonth(addMonths(day, -2)) : range === 'year' ? `${day.slice(0, 4)}-01-01` : undefined;
  const txs = filterTransactions(data.transactions, { from, accountIds: accountIds as never }, data);
  const inv = data.investmentTransactions.filter((t) => (!from || t.occurredOn >= from) && (accountIds.length === 0 || accountIds.includes(t.accountId)));

  const run = async (what: 'tx' | 'inv') => {
    setError(null);
    try {
      const stamp = day.replace(/-/g, '');
      if (what === 'tx') await shareTextFile(`siena-movimientos-${stamp}.csv`, transactionsToCsv([...txs].reverse(), data, session.workspace.baseCurrency));
      else await shareTextFile(`siena-inversiones-${stamp}.csv`, investmentsToCsv(inv, data));
      toast({ message: 'Archivo generado' });
    } catch (e) {
      setError(errorMessage(e, 'No pudimos generar el archivo.'));
    }
  };

  return (
    <Screen back title="Exportar">
      <Field label="Periodo">
        <ChipGroup>
          {([['month', 'Este mes'], ['3m', 'Últimos 3 meses'], ['year', 'Este año'], ['all', 'Todo']] as const).map(([v, l]) => (
            <Chip key={v} label={l} selected={range === v} onPress={() => setRange(v)} />
          ))}
        </ChipGroup>
      </Field>
      <Field label="Cuentas" hint="Sin selección se exportan todas.">
        <ChipGroup>
          {data.accounts.map((a) => (
            <Chip key={a.id} label={a.name} selected={accountIds.includes(a.id)} onPress={() => setAccountIds((s) => (s.includes(a.id) ? s.filter((x) => x !== a.id) : [...s, a.id]))} />
          ))}
        </ChipGroup>
      </Field>
      <Card>
        <Text variant="heading">Movimientos (CSV)</Text>
        <Text tone="muted">{txs.length} movimientos con fecha, tipo, monto, cuenta, categoría, comercio, etiquetas y notas.</Text>
        <Button icon="download" label="Exportar movimientos" disabled={txs.length === 0} onPress={() => void run('tx')} />
      </Card>
      <Card>
        <Text variant="heading">Inversiones (CSV)</Text>
        <Text tone="muted">{inv.length} operaciones de compra, venta, dividendos, comisiones y splits.</Text>
        <Button icon="download" kind="secondary" label="Exportar inversiones" disabled={inv.length === 0} onPress={() => void run('inv')} />
      </Card>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Text variant="caption" tone="faint">Resumen en PDF y backup JSON llegarán en una versión posterior.</Text>
    </Screen>
  );
}
