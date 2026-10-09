import { addMonths, endOfMonth, filterTransactions, investmentsToCsv, monthRange, startOfMonth, transactionsToCsv, workspaceToXlsx } from '@siena/domain';
import type { DateRange } from '@siena/domain';
import { useState } from 'react';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { today } from '../features/lookups';
import { buildReportHtml } from '../features/pdf-report';
import { shareBinaryFile, shareTextFile, XLSX_MIME } from '../features/share-file';
import { sharePdf } from '../features/share-pdf';
import { formatMonth } from '../data/format';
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
  const [pdfPeriod, setPdfPeriod] = useState<'month' | 'last' | 'year'>('month');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [xlsxBusy, setXlsxBusy] = useState(false);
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

  const makeXlsx = async () => {
    setXlsxBusy(true);
    setError(null);
    try {
      const label = { month: 'Este mes', '3m': 'Últimos 3 meses', year: `Año ${day.slice(0, 4)}`, all: 'Todo el historial' }[range];
      const bytes = workspaceToXlsx({
        snapshot: data,
        baseCurrency: session.workspace.baseCurrency,
        today: day,
        from,
        accountIds,
        workspaceName: session.workspace.name,
        displayName: session.user?.displayName ?? '',
        periodLabel: label,
      });
      await shareBinaryFile(`siena-${day.replace(/-/g, '')}.xlsx`, bytes, XLSX_MIME);
      toast({ message: 'Excel generado' });
    } catch (e) {
      setError(errorMessage(e, 'No pudimos generar el Excel.'));
    } finally {
      setXlsxBusy(false);
    }
  };

  const makePdf = async () => {
    setPdfBusy(true);
    setError(null);
    try {
      const pdfRange: DateRange =
        pdfPeriod === 'month' ? monthRange(day) : pdfPeriod === 'last' ? monthRange(addMonths(day, -1)) : { start: `${day.slice(0, 4)}-01-01`, end: `${day.slice(0, 4)}-12-31` };
      const [overview, snapshot] = await Promise.all([session.services.finance.overview(session.ctx, day), session.services.finance.snapshot(session.ctx)]);
      const title = pdfPeriod === 'year' ? `Resumen financiero ${day.slice(0, 4)}` : `Resumen financiero · ${formatMonth(pdfRange.start)}`;
      const html = buildReportHtml({
        title,
        range: { start: pdfRange.start, end: pdfPeriod === 'year' ? pdfRange.end : endOfMonth(pdfRange.start) },
        today: day,
        displayName: session.user?.displayName ?? '',
        baseCurrency: session.workspace.baseCurrency,
        overview,
        snapshot,
        subscriptions: session.services.finance.subscriptions(snapshot),
      });
      await sharePdf(html, title);
    } catch (e) {
      setError(errorMessage(e, 'No pudimos generar el PDF.'));
    } finally {
      setPdfBusy(false);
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
        <Text variant="heading">Excel completo (.xlsx)</Text>
        <Text tone="muted">Un libro con formato Siena: Resumen del periodo, Movimientos, Cuentas, Posiciones y Operaciones de inversión. Con filtros, encabezados fijos y montos con formato.</Text>
        <Button icon="download" label="Exportar a Excel" busy={xlsxBusy} onPress={() => void makeXlsx()} />
      </Card>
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
      <Card>
        <Text variant="heading">Resumen financiero (PDF)</Text>
        <Text tone="muted">Patrimonio, cuentas, flujo del periodo, categorías, comercios, presupuestos, inversiones y suscripciones.</Text>
        <ChipGroup>
          {([['month', 'Este mes'], ['last', 'Mes anterior'], ['year', 'Este año']] as const).map(([v, l]) => (
            <Chip key={v} label={l} selected={pdfPeriod === v} onPress={() => setPdfPeriod(v)} />
          ))}
        </ChipGroup>
        {session.prefs.privacy !== 'normal' ? <Text variant="caption" tone="warning">El PDF incluye los montos completos aunque el modo privacidad esté activo.</Text> : null}
        <Button icon="download" kind="secondary" label="Generar PDF" busy={pdfBusy} onPress={() => void makePdf()} />
      </Card>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Text variant="caption" tone="faint">Para una copia completa de tus datos usa Más → Copia de seguridad (JSON).</Text>
    </Screen>
  );
}
