import type { StatementMapping, StatementPreviewItem } from '@siena/domain';
import { detectMapping, readStatement, readStatementFile } from '@siena/domain';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatShortDate } from '../data/format';
import { useData, useReady } from '../data/session';
import { goBack } from '../features/navigation';
import { AccountPicker, CategoryPicker } from '../features/pickers';
import { aiStatement, useAiAvailable } from '../features/ai';
import { AiLockBadge } from '../features/ai-lock';
import { aiLockMessage, useAiPaused } from '../features/ai-status';
import { today } from '../features/lookups';
import { pickFile, toBase64 } from '../features/pick-file';
import { hapticSuccess, Sheet, useToast } from '../ui/feedback';
import { Icon } from '../ui/Icon';
import { Amount } from '../ui/money';
import { Banner, Button, Card, Chip, ChipGroup, Divider, Field, LoadFailed, Loading, Row, Screen, SectionTitle, Segmented, Text, Toggle } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

const SHOWN = 300;
/** A PDF sent to the AI: up to ~3.6 MB (statements are usually far smaller). */
const MAX_PDF_BYTES = 3_600_000;
/** What the AI's movements look like as a table: ISO dates and amounts already signed. */
const AI_MAPPING: StatementMapping = { headerRow: 0, date: 0, description: 1, amount: 2, debit: null, credit: null, dateOrder: 'YMD', decimalComma: false, positiveIsExpense: false };
const FILE_TYPES = [
  'application/pdf',
  'text/csv',
  'text/comma-separated-values',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/x-ofx',
  'text/plain',
  '*/*',
];

/**
 * «Importar estado de cuenta»: the file the bank's app or website downloads —
 * PDF (read by Siena's AI), Excel, CSV or OFX — then check which column is
 * which, review every movement (category, duplicates) and save the ones you
 * keep. Nothing is saved before «Importar».
 */
export default function ImportStatement() {
  const params = useLocalSearchParams<{ account?: string }>();
  const session = useReady();
  const toast = useToast();
  const p = usePalette();
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snap = await s.services.finance.snapshot(s.ctx);
    return { accounts: snap.accounts.filter((a) => a.purpose === null && a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT'), categories: snap.categories };
  });
  const [accountId, setAccountId] = useState<string | null>(params.account ?? null);
  const [file, setFile] = useState<{ name: string; rows: string[][]; fromAi?: boolean } | null>(null);
  /** A PDF waiting to be read by the AI (it costs uses, so only when asked). */
  const [pdf, setPdf] = useState<{ name: string; base64: string } | null>(null);
  const aiAvailable = useAiAvailable();
  const aiPaused = useAiPaused();
  const [mapping, setMapping] = useState<StatementMapping | null>(null);
  const [preview, setPreview] = useState<{ items: StatementPreviewItem[]; problems: { line: number; message: string }[] } | null>(null);
  const [included, setIncluded] = useState<Set<string>>(new Set());
  const [categories, setCategories] = useState<Map<string, string | null>>(new Map());
  const [editing, setEditing] = useState<StatementPreviewItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data) return <Screen back title="Importar estado de cuenta">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const account = data.accounts.find((a) => a.id === accountId) ?? null;
  const isCard = account?.type === 'CREDIT_CARD';

  const choose = async () => {
    setError(null);
    try {
      const picked = await pickFile(FILE_TYPES);
      if (!picked) return;
      const read = readStatementFile(picked.bytes);
      setPreview(null);
      setPdf(null);
      setFile(null);
      setMapping(null);
      if (read.kind === 'unsupported') return setError(read.message);
      if (read.kind === 'pdf') {
        if (read.encrypted) {
          return setError(
            'Este PDF tiene contraseña y no se puede leer. En el iPhone: ábrelo, toca Compartir → Imprimir, y en la vista previa vuelve a tocar Compartir → Guardar en Archivos; esa copia ya no tiene contraseña. O descarga los movimientos en Excel o CSV.',
          );
        }
        if (picked.bytes.length > MAX_PDF_BYTES) return setError('El PDF es muy pesado (máximo 3.5 MB). Descarga solo el periodo que quieres importar, o los movimientos en Excel o CSV.');
        setPdf({ name: picked.name, base64: toBase64(picked.bytes) });
        return;
      }
      const detected = detectMapping(read.rows);
      setFile({ name: picked.name, rows: read.rows });
      if (!detected) {
        setError('No encontramos las columnas de fecha y monto en este archivo. Prueba con el PDF del estado de cuenta o con los movimientos en Excel o CSV.');
        return;
      }
      // Credit card exports usually list purchases as positive amounts (OFX already comes signed).
      setMapping({ ...detected, positiveIsExpense: read.format !== 'OFX' && detected.amount !== null && isCard });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos leer el archivo');
    }
  };

  /** The PDF goes to Siena's AI, which lists its movements; then the usual review. */
  const readPdf = async () => {
    if (!account || !pdf) return;
    setBusy(true);
    setError(null);
    try {
      const r = await aiStatement(pdf.base64, { today: today(), accountKind: isCard ? 'CREDIT_CARD' : 'BANK', currency: account.currency });
      if (!r.isStatement || r.rows.length === 0) throw new Error('No encontramos movimientos en este PDF. ¿Es tu estado de cuenta? También puedes importar los movimientos en Excel o CSV.');
      const rows = [['Fecha', 'Descripción', 'Importe'], ...r.rows.map((x) => [x.date, x.description, x.amount])];
      setFile({ name: pdf.name, rows, fromAi: true });
      setMapping(AI_MAPPING);
      setPdf(null);
      await reviewRows(rows, AI_MAPPING);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const review = async () => {
    if (!file || !mapping) return;
    setBusy(true);
    setError(null);
    try {
      await reviewRows(file.rows, mapping);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const reviewRows = async (rows: string[][], columns: StatementMapping) => {
    if (!account) return;
    const parsed = readStatement(rows, columns, account.currency);
    if (parsed.rows.length === 0) throw new Error('No encontramos movimientos con esas columnas. Revisa la columna de fecha y la de monto.');
    const items = await session.services.statements.preview(session.ctx, account.id, parsed.rows);
    setPreview({ items, problems: parsed.problems });
    setIncluded(new Set(items.filter((i) => i.status === 'NEW').map((i) => i.id)));
    setCategories(new Map(items.map((i) => [i.id, i.categoryId])));
  };

  const save = async () => {
    if (!account || !preview) return;
    setBusy(true);
    setError(null);
    try {
      const chosen = preview.items.filter((i) => included.has(i.id)).map((i) => ({ row: i.row, id: i.id, categoryId: categories.get(i.id) ?? null }));
      const r = await session.services.statements.commit(session.ctx, account.id, chosen);
      hapticSuccess();
      toast({ message: `${r.created} ${r.created === 1 ? 'movimiento importado' : 'movimientos importados'}${r.skipped ? ` · ${r.skipped} ya estaban` : ''}` });
      session.refresh();
      goBack();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const header = file?.rows[mapping?.headerRow ?? 0] ?? [];
  const columnPicker = (label: string, key: 'date' | 'description' | 'amount' | 'debit' | 'credit', optional = false) =>
    mapping ? (
      <Field label={label}>
        <ChipGroup>
          {optional ? <Chip label="Ninguna" selected={mapping[key] === null} onPress={() => setMapping({ ...mapping, [key]: null })} /> : null}
          {header.map((h, i) => (
            <Chip key={`${key}${i}`} label={h || `Columna ${i + 1}`} selected={mapping[key] === i} onPress={() => (setMapping({ ...mapping, [key]: i }), setPreview(null))} />
          ))}
        </ChipGroup>
      </Field>
    ) : null;

  const counts = preview
    ? { new: preview.items.filter((i) => i.status === 'NEW').length, dup: preview.items.filter((i) => i.status === 'DUPLICATE').length, done: preview.items.filter((i) => i.status === 'IMPORTED').length }
    : null;
  const toggle = (i: StatementPreviewItem) => {
    if (i.status === 'IMPORTED') return;
    const next = new Set(included);
    if (next.has(i.id)) next.delete(i.id);
    else next.add(i.id);
    setIncluded(next);
  };
  const categoryLabel = (id: string | null | undefined) => {
    const c = data.categories.find((x) => x.id === id);
    return c ? `${c.icon} ${c.name}` : 'Sin categoría';
  };
  const describe = (i: StatementPreviewItem) =>
    i.status === 'IMPORTED'
      ? 'Ya importado'
      : i.status === 'DUPLICATE'
        ? `¿Duplicado? Ya tienes ${i.duplicateOf?.merchantName ?? 'un movimiento igual'} del ${formatShortDate(i.duplicateOf!.occurredOn)}`
        : i.type === 'EXPENSE'
          ? categoryLabel(categories.get(i.id))
          : 'Ingreso';

  return (
    <Screen
      back
      title="Importar estado de cuenta"
      footer={
        preview ? (
          <Button label={included.size === 0 ? 'Nada que importar' : `Importar ${included.size} ${included.size === 1 ? 'movimiento' : 'movimientos'}`} busy={busy} disabled={included.size === 0} onPress={save} />
        ) : pdf && account ? (
          <Button
            icon="spark"
            label={busy ? 'Leyendo el PDF…' : 'Leer PDF con IA'}
            busy={busy}
            disabled={aiPaused || aiAvailable !== true}
            onPress={() => void readPdf()}
          />
        ) : file && mapping && account ? (
          <Button label="Revisar movimientos" busy={busy} onPress={review} />
        ) : undefined
      }
    >
      <Text tone="muted">
        Elige el archivo que descargaste de la app o la banca en línea de tu banco: el estado de cuenta en PDF, o los movimientos en Excel, CSV u OFX. Revisas todo antes de guardar y Siena detecta lo que ya tenías.
      </Text>
      <Field label="Cuenta">
        <AccountPicker accounts={data.accounts} value={accountId} onChange={(id) => (setAccountId(id), setPreview(null))} />
      </Field>
      <Button kind={file || pdf ? 'secondary' : 'primary'} icon="download" label={file || pdf ? `Archivo: ${(file ?? pdf)!.name}` : 'Elegir archivo'} disabled={!account || busy} onPress={choose} />
      {error ? <Banner tone="negative">{error}</Banner> : null}

      {pdf ? (
        <Card>
          <Row gap={space.sm}>
            <Icon name="spark" color={p.accentInk} />
            <Text variant="heading" style={{ flex: 1 }}>
              Estado de cuenta en PDF
            </Text>
            {aiPaused ? <AiLockBadge /> : null}
          </Row>
          {aiPaused ? (
            <Text tone="muted">{aiLockMessage()} Mientras, puedes importar los movimientos en Excel o CSV.</Text>
          ) : aiAvailable === false ? (
            <>
              <Text tone="muted">Para leer un PDF, Siena usa su IA: conecta tu servidor Siena y activa «IA en la nube». O importa los movimientos en Excel o CSV.</Text>
              <Button kind="secondary" label="Ir a Servidor Siena" onPress={() => router.push('/server')} />
            </>
          ) : (
            <Text tone="muted">
              Siena IA lee los movimientos del PDF{busy ? ' (puede tardar hasta un minuto)' : ''}; cuesta 5 usos de IA de tu mes. El archivo se procesa en tu servidor y no se guarda.
            </Text>
          )}
        </Card>
      ) : null}
      {file?.fromAi && !preview ? <Banner tone="accent">Movimientos leídos con IA de {file.name}.</Banner> : null}

      {mapping && !preview && !file?.fromAi ? (
        <>
          <SectionTitle title="Columnas" />
          <Card>
            {columnPicker('Fecha', 'date')}
            {columnPicker('Descripción', 'description')}
            <Segmented
              options={[{ value: 'one', label: 'Una columna de monto' }, { value: 'two', label: 'Cargo y abono' }]}
              value={mapping.amount !== null ? 'one' : 'two'}
              onChange={(v) => setMapping(v === 'one' ? { ...mapping, amount: mapping.debit ?? mapping.credit ?? 0, debit: null, credit: null } : { ...mapping, amount: null, debit: mapping.amount ?? 0, credit: null })}
            />
            {mapping.amount !== null ? (
              <>
                {columnPicker('Monto', 'amount')}
                <Row style={{ justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Text>Los gastos vienen en positivo</Text>
                    <Text variant="caption" tone="muted">Así lo hacen casi todas las tarjetas de crédito. En cuentas de débito los gastos suelen venir con signo menos.</Text>
                  </View>
                  <Toggle value={mapping.positiveIsExpense} onValueChange={(v) => setMapping({ ...mapping, positiveIsExpense: v })} accessibilityLabel="Los gastos vienen en positivo" />
                </Row>
              </>
            ) : (
              <>
                {columnPicker('Cargos (salidas)', 'debit', true)}
                {columnPicker('Abonos (entradas)', 'credit', true)}
              </>
            )}
            <Field label="Formato de fecha">
              <Segmented
                options={[{ value: 'DMY', label: 'Día/mes/año' }, { value: 'MDY', label: 'Mes/día/año' }, { value: 'YMD', label: 'Año-mes-día' }]}
                value={mapping.dateOrder}
                onChange={(v) => setMapping({ ...mapping, dateOrder: v })}
              />
            </Field>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ flex: 1 }}>Decimales con coma (1.234,56)</Text>
              <Toggle value={mapping.decimalComma} onValueChange={(v) => setMapping({ ...mapping, decimalComma: v })} accessibilityLabel="Decimales con coma" />
            </Row>
          </Card>
        </>
      ) : null}

      {preview && counts ? (
        <>
          <Banner tone="accent">
            {counts.new} {counts.new === 1 ? 'nuevo' : 'nuevos'}
            {counts.dup ? ` · ${counts.dup} ${counts.dup === 1 ? 'posible duplicado (sin marcar)' : 'posibles duplicados (sin marcar)'}` : ''}
            {counts.done ? ` · ${counts.done} ya ${counts.done === 1 ? 'importado' : 'importados'}` : ''}
          </Banner>
          {preview.problems.length > 0 ? (
            <Banner tone="warning">
              {preview.problems.length} {preview.problems.length === 1 ? 'línea no se pudo leer' : 'líneas no se pudieron leer'}: {preview.problems.slice(0, 3).map((x) => `línea ${x.line} (${x.message})`).join(', ')}
              {preview.problems.length > 3 ? '…' : ''}
            </Banner>
          ) : null}
          <Row gap={space.sm}>
            <Button kind="ghost" label="Marcar todo" onPress={() => setIncluded(new Set(preview.items.filter((i) => i.status !== 'IMPORTED').map((i) => i.id)))} style={{ flex: 1 }} />
            <Button kind="ghost" label="Desmarcar todo" onPress={() => setIncluded(new Set())} style={{ flex: 1 }} />
          </Row>
          <Card>
            {preview.items.slice(0, SHOWN).map((i, n) => {
              const on = included.has(i.id);
              return (
                <View key={i.id}>
                  {n > 0 ? <Divider /> : null}
                  <Row gap={space.sm} style={{ alignItems: 'center', opacity: i.status === 'IMPORTED' ? 0.5 : 1 }}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on, disabled: i.status === 'IMPORTED' }}
                      accessibilityLabel={`Importar ${i.row.description}`}
                      hitSlop={8}
                      onPress={() => toggle(i)}
                      style={{ width: 26, height: 26, borderRadius: radius.sm, borderWidth: 2, borderColor: on ? p.accent : p.border, backgroundColor: on ? p.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}
                    >
                      {on ? <Icon name="check" size={16} color={p.accentInk} strokeWidth={2.6} /> : null}
                    </Pressable>
                    <Pressable style={{ flex: 1, paddingVertical: 10 }} disabled={i.type !== 'EXPENSE' || i.status === 'IMPORTED'} onPress={() => setEditing(i)} accessibilityLabel={`Categoría de ${i.row.description}`}>
                      <Text numberOfLines={1}>{i.row.description || 'Sin descripción'}</Text>
                      <Text variant="caption" tone={i.status === 'DUPLICATE' ? 'warning' : 'muted'} numberOfLines={2}>
                        {formatShortDate(i.row.date)} · {describe(i)}
                      </Text>
                    </Pressable>
                    <Amount minor={i.row.amountMinor} currency={account!.currency} signed />
                  </Row>
                </View>
              );
            })}
          </Card>
          {preview.items.length > SHOWN ? <Text variant="caption" tone="muted">Y {preview.items.length - SHOWN} más (se importan igual si están marcados).</Text> : null}
          {file?.fromAi ? null : <Button kind="ghost" label="Cambiar columnas" onPress={() => setPreview(null)} />}
        </>
      ) : null}

      <Sheet visible={editing !== null} onClose={() => setEditing(null)} title={editing ? editing.row.description : ''}>
        {editing ? (
          <CategoryPicker
            categories={data.categories}
            kind="EXPENSE"
            value={categories.get(editing.id) ?? null}
            onChange={(id) => {
              setCategories(new Map(categories).set(editing.id, id));
              setEditing(null);
            }}
          />
        ) : null}
      </Sheet>
    </Screen>
  );
}
