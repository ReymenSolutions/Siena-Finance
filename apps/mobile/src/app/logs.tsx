import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatLongDate, formatTimeAgo } from '../data/format';
import { useData } from '../data/session';
import type { LogCategory, LogLine, LogSeverity, MaintenanceOutcome } from '../features/logs-admin';
import { CATEGORY_LABELS, digest, fetchLogStats, fetchLogs, formatBytes, runLogMaintenance } from '../features/logs-admin';
import { ConfirmSheet, Sheet, useToast } from '../ui/feedback';
import { Banner, Button, Card, Chip, ChipGroup, Divider, Input, ListItem, LoadFailed, Loading, Screen, SectionTitle, Text } from '../ui/primitives';
import { space, usePalette } from '../ui/theme';

const CATEGORIES = Object.keys(CATEGORY_LABELS) as LogCategory[];
const SEVERITY_LABEL: Record<LogSeverity, string> = { DEBUG: 'Depuración', INFO: 'Info', WARN: 'Aviso', ERROR: 'Error', FATAL: 'Crítico' };

/**
 * «Registros»: errors, API, AI agent, automations, security and audit, with the retention and the cleanup. Only
 * administrators reach it (the server refuses anyone else). Nothing here shows anyone's finances.
 */
export default function Logs() {
  const p = usePalette();
  const toast = useToast();
  // Which copy button was just pressed: its label confirms it (a toast would hide behind the open sheet).
  const [copied, setCopied] = useState<'record' | 'errors' | null>(null);
  const flashCopied = (what: 'record' | 'errors') => {
    setCopied(what);
    setTimeout(() => setCopied((c) => (c === what ? null : c)), 2500);
  };
  const [category, setCategory] = useState<LogCategory | null>(null);
  const [severity, setSeverity] = useState<LogSeverity | null>('WARN');
  const [extra, setExtra] = useState<LogLine[]>([]);
  // Search: `text` is what is typed; `q` is what is searched after a short pause.
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
      setExtra([]);
    }, 350);
    return () => clearTimeout(t);
  }, [text]);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState<LogLine | null>(null);
  const [outcome, setOutcome] = useState<MaintenanceOutcome | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data, error: dataError, reload: reloadData } = useData(async () => {
    const [stats, lines] = await Promise.all([fetchLogStats(), fetchLogs({ category, severity, q })]);
    return { stats, lines };
  }, [category, severity, q, version]);

  const tone = (s: LogSeverity) => (s === 'ERROR' || s === 'FATAL' ? p.negative : s === 'WARN' ? p.warning : p.textMuted);
  const lines = data ? [...data.lines, ...extra] : [];

  const maintenance = async (dryRun: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const r = await runLogMaintenance(dryRun);
      setOutcome(r);
      if (!dryRun) setVersion((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const copyErrors = async () => {
    try {
      const recent = await fetchLogs({ severity: 'ERROR', limit: 50 });
      await Clipboard.setStringAsync(recent.length ? digest(recent) : 'Siena — sin errores recientes.');
      toast({ message: recent.length ? `Copiados ${recent.length} errores` : 'No hay errores recientes' });
      flashCopied('errors');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const more = async () => {
    const last = lines[lines.length - 1];
    if (!last) return;
    try {
      setExtra([...extra, ...(await fetchLogs({ category, severity, q, before: last.id }))]);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  if (!data) return <Screen back title="Registros">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const { stats } = data;
  const errors = stats.categories.reduce((n, c) => n + c.errors24h, 0);
  const removed = (o: MaintenanceOutcome) => Object.values(o.deleted).reduce((a, b) => a + (b ?? 0), 0);

  return (
    <Screen back title="Registros">
      <Card>
        <Text variant="label" tone="muted">Últimas 24 horas</Text>
        <Text variant="title" tone={errors > 0 ? 'negative' : 'default'}>{errors} {errors === 1 ? 'aviso o error' : 'avisos y errores'}</Text>
        <Text variant="caption" tone="muted">
          {stats.total} {stats.total === 1 ? 'registro' : 'registros'} · ≈ {formatBytes(stats.categories.reduce((n, c) => n + c.approxBytes, 0))} · base de datos {formatBytes(stats.databaseBytes)}
        </Text>
        <Text variant="caption" tone="muted">
          Última limpieza: {stats.lastRun ? `${formatTimeAgo(stats.lastRun.startedAt)} (${stats.lastRun.dryRun ? 'simulada' : stats.lastRun.result === 'OK' ? 'correcta' : stats.lastRun.result === 'SKIPPED' ? 'omitida' : 'con error'})` : 'aún no'} · Próxima: {stats.nextRunAt ? formatLongDate(stats.nextRunAt.slice(0, 10) as never) : 'al arrancar el servidor'}
        </Text>
        {stats.waiting > 0 ? <Banner tone="warning">{stats.waiting} registros esperan para escribirse.</Banner> : null}
      </Card>

      <Button icon="doc" kind="secondary" label={copied === 'errors' ? 'Copiado al portapapeles' : 'Copiar errores recientes'} onPress={() => void copyErrors()} />
      <Text variant="caption" tone="faint">Copia un resumen sin datos sensibles que puedes pegarle a Claude para que revise y corrija fallos.</Text>

      <SectionTitle title="Buscar" />
      <Input value={text} onChangeText={setText} placeholder="Una palabra: timeout, 503, /agent, un Request ID…" autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search" accessibilityLabel="Buscar en los registros" />
      <SectionTitle title="Filtrar" />
      <ChipGroup>
        <Chip label="Todas" selected={category === null} onPress={() => (setCategory(null), setExtra([]))} />
        {CATEGORIES.map((c) => (
          <Chip key={c} label={CATEGORY_LABELS[c]} selected={category === c} onPress={() => (setCategory(c), setExtra([]))} />
        ))}
      </ChipGroup>
      <ChipGroup>
        <Chip label="Todo" selected={severity === null} onPress={() => (setSeverity(null), setExtra([]))} />
        <Chip label="Avisos y errores" selected={severity === 'WARN'} onPress={() => (setSeverity('WARN'), setExtra([]))} />
        <Chip label="Solo errores" selected={severity === 'ERROR'} onPress={() => (setSeverity('ERROR'), setExtra([]))} />
      </ChipGroup>

      <Card>
        {lines.length === 0 ? <Text tone="muted">{q ? `Sin resultados para «${q}»${severity ? ' con este filtro. Prueba «Todo» para incluir también los registros informativos.' : '.'}` : 'Sin registros con este filtro.'}</Text> : null}
        {lines.map((l, i) => (
          <View key={l.id}>
            {i > 0 ? <Divider /> : null}
            <ListItem
              title={l.message}
              subtitle={`${new Date(l.ts).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'medium' })} · ${CATEGORY_LABELS[l.category]} · ${l.event}${l.status ? ` · ${l.status}` : ''}`}
              right={<Text variant="caption" style={{ color: tone(l.severity) }}>{SEVERITY_LABEL[l.severity]}</Text>}
              onPress={() => setOpen(l)}
            />
          </View>
        ))}
      </Card>
      {lines.length >= 50 ? <Button kind="ghost" label="Ver más" onPress={() => void more()} /> : null}

      <SectionTitle title="Por categoría y retención" />
      <Card>
        {stats.categories.map((c, i) => (
          <View key={c.category}>
            {i > 0 ? <Divider /> : null}
            <ListItem
              title={CATEGORY_LABELS[c.category]}
              subtitle={`${c.count} ${c.count === 1 ? 'registro' : 'registros'} · ${formatBytes(c.approxBytes)} · ${c.retentionDays ? `se conservan ${c.retentionDays} días` : 'sin vencimiento automático'}${c.errors24h ? ` · ${c.errors24h} hoy` : ''}`}
            />
          </View>
        ))}
      </Card>
      {stats.holds.length > 0 ? <Banner tone="accent">{stats.holds.length} retención(es) legal(es) activa(s): lo que cubren no se elimina.</Banner> : null}

      <SectionTitle title="Limpieza" />
      <Card>
        <Text tone="muted">Elimina solo registros técnicos vencidos (nunca movimientos, inversiones ni análisis guardados) y se ejecuta sola cada 6 horas.</Text>
        <Button kind="secondary" label="Simular limpieza" busy={busy} onPress={() => void maintenance(true)} />
        <Button kind="secondary" label="Ejecutar limpieza ahora" busy={busy} onPress={() => setConfirm(true)} />
        {outcome ? (
          <Banner tone={outcome.result === 'ERROR' ? 'negative' : 'accent'}>
            {outcome.result === 'SKIPPED'
              ? 'Ya hay otra limpieza en curso.'
              : outcome.result === 'ERROR'
                ? `La limpieza falló: ${outcome.error ?? 'error'}. No se perdió nada; se reintenta sola.`
                : `${outcome.dryRun ? 'Se eliminarían' : 'Se eliminaron'} ${removed(outcome)} registros${removed(outcome) ? ` (${Object.entries(outcome.deleted).map(([k, v]) => `${CATEGORY_LABELS[k as LogCategory]}: ${v}`).join(', ')})` : ''}${outcome.held ? ` · ${outcome.held} conservados por retención legal` : ''}.`}
          </Banner>
        ) : null}
      </Card>
      {error ? <Banner tone="negative">{error}</Banner> : null}

      <Sheet visible={open !== null} onClose={() => setOpen(null)} title={open ? `${SEVERITY_LABEL[open.severity]} · ${CATEGORY_LABELS[open.category]}` : undefined}>
        {open ? (
          <>
            <Text>{open.message}</Text>
            <Text variant="caption" tone="muted">{new Date(open.ts).toLocaleString('es-MX')} · {open.event}{open.status ? ` · HTTP ${open.status}` : ''}{open.durationMs !== null ? ` · ${open.durationMs} ms` : ''}</Text>
            {open.requestId ? <Text variant="caption" tone="muted">Request ID: {open.requestId}</Text> : null}
            {open.userRef ? <Text variant="caption" tone="muted">Cuenta (seudónimo): {open.userRef}</Text> : null}
            {open.context ? <Text variant="caption" style={{ fontFamily: 'monospace' }}>{JSON.stringify(open.context, null, 2)}</Text> : null}
            <Button kind={copied === 'record' ? 'primary' : 'secondary'} icon={copied === 'record' ? 'check' : undefined} label={copied === 'record' ? 'Copiado al portapapeles' : 'Copiar este registro'} onPress={() => void Clipboard.setStringAsync(digest([open])).then(() => flashCopied('record'))} />
          </>
        ) : null}
      </Sheet>
      <ConfirmSheet
        visible={confirm}
        title="¿Ejecutar la limpieza?"
        message="Se eliminan los registros técnicos que ya cumplieron su plazo de retención. Primero puedes simularla. No se toca ningún dato financiero ni la auditoría."
        confirmLabel="Ejecutar limpieza"
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          void maintenance(false);
        }}
      />
      <View style={{ height: space.lg }} />
    </Screen>
  );
}
