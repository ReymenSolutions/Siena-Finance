import type { StatementMapping, StatementPreviewItem } from '@siena/domain';
import { detectMapping, parseCsv, readStatement } from '@siena/domain';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatShortDate } from '../data/format';
import { useData, useReady } from '../data/session';
import { goBack } from '../features/navigation';
import { AccountPicker, CategoryPicker } from '../features/pickers';
import { pickTextFile } from '../features/pick-file';
import { hapticSuccess, Sheet, useToast } from '../ui/feedback';
import { Icon } from '../ui/Icon';
import { Amount } from '../ui/money';
import { Banner, Button, Card, Chip, ChipGroup, Divider, Field, Loading, Row, Screen, SectionTitle, Segmented, Text, Toggle } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

const SHOWN = 300;

/**
 * «Importar estado de cuenta»: choose a CSV exported from the bank, check
 * which column is which, review every movement (category, duplicates) and
 * save the ones you keep. Nothing is saved before «Importar».
 */
export default function ImportStatement() {
  const params = useLocalSearchParams<{ account?: string }>();
  const session = useReady();
  const toast = useToast();
  const p = usePalette();
  const { data } = useData(async (s) => {
    const snap = await s.services.finance.snapshot(s.ctx);
    return { accounts: snap.accounts.filter((a) => a.purpose === null && a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT'), categories: snap.categories };
  });
  const [accountId, setAccountId] = useState<string | null>(params.account ?? null);
  const [file, setFile] = useState<{ name: string; rows: string[][] } | null>(null);
  const [mapping, setMapping] = useState<StatementMapping | null>(null);
  const [preview, setPreview] = useState<{ items: StatementPreviewItem[]; problems: { line: number; message: string }[] } | null>(null);
  const [included, setIncluded] = useState<Set<string>>(new Set());
  const [categories, setCategories] = useState<Map<string, string | null>>(new Map());
  const [editing, setEditing] = useState<StatementPreviewItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data) return <Screen back title="Importar estado de cuenta"><Loading /></Screen>;
  const account = data.accounts.find((a) => a.id === accountId) ?? null;
  const isCard = account?.type === 'CREDIT_CARD';

  const choose = async () => {
    setError(null);
    try {
      const picked = await pickTextFile(['text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', 'text/plain', '*/*']);
      if (!picked) return;
      const rows = parseCsv(picked.text);
      const detected = detectMapping(rows);
      setFile({ name: picked.name, rows });
      setPreview(null);
      if (!detected) {
        setMapping(null);
        setError('No encontramos las columnas de fecha y monto. Exporta el estado de cuenta como CSV desde la banca en línea (no PDF).');
        return;
      }
      // Credit card exports usually list purchases as positive amounts.
      setMapping({ ...detected, positiveIsExpense: detected.amount !== null && isCard });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos leer el archivo');
    }
  };

  const review = async () => {
    if (!account || !file || !mapping) return;
    setBusy(true);
    setError(null);
    try {
      const parsed = readStatement(file.rows, mapping, account.currency);
      if (parsed.rows.length === 0) throw new Error('No encontramos movimientos con esas columnas. Revisa la columna de fecha y la de monto.');
      const items = await session.services.statements.preview(session.ctx, account.id, parsed.rows);
      setPreview({ items, problems: parsed.problems });
      setIncluded(new Set(items.filter((i) => i.status === 'NEW').map((i) => i.id)));
      setCategories(new Map(items.map((i) => [i.id, i.categoryId])));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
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
        ) : file && mapping && account ? (
          <Button label="Revisar movimientos" busy={busy} onPress={review} />
        ) : undefined
      }
    >
      <Text tone="muted">Descarga de tu banca en línea el estado de cuenta o los movimientos en formato CSV (o Excel guardado como CSV). Revisas todo antes de guardar y Siena detecta lo que ya tenías.</Text>
      <Field label="Cuenta">
        <AccountPicker accounts={data.accounts} value={accountId} onChange={(id) => (setAccountId(id), setPreview(null))} />
      </Field>
      <Button kind={file ? 'secondary' : 'primary'} icon="download" label={file ? `Archivo: ${file.name}` : 'Elegir archivo CSV'} disabled={!account} onPress={choose} />
      {error ? <Banner tone="negative">{error}</Banner> : null}

      {mapping && !preview ? (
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
          <Button kind="ghost" label="Cambiar columnas" onPress={() => setPreview(null)} />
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
