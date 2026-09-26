import type { Backup, RestoreSummary } from '@siena/domain';
import { parseBackup } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { errorMessage } from '../data/errors';
import { formatLongDate } from '../data/format';
import { useReady } from '../data/session';
import { daysSince, describeBackup, exportBackup } from '../features/backup';
import { pickTextFile } from '../features/pick-file';
import { ConfirmSheet, hapticSuccess, useToast } from '../ui/feedback';
import { Banner, Button, Card, ListItem, Screen, Text } from '../ui/primitives';

/**
 * Backup JSON (spec §56). Data lives only on this device, so this is the way
 * to keep a copy or move to another phone/browser.
 */
export default function BackupScreen() {
  const session = useReady();
  const toast = useToast();
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [pending, setPending] = useState<{ name: string; backup: Backup } | null>(null);
  const [result, setResult] = useState<RestoreSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const days = daysSince(session.prefs.lastBackupAt);

  const doExport = async () => {
    setBusy('export');
    setError(null);
    try {
      await exportBackup(session);
      hapticSuccess();
      toast({ message: 'Backup generado' });
    } catch (e) {
      setError(errorMessage(e, 'No pudimos generar el backup. Tus datos no se modificaron.'));
    } finally {
      setBusy(null);
    }
  };

  const choose = async () => {
    setError(null);
    setResult(null);
    try {
      const file = await pickTextFile();
      if (!file) return;
      setPending({ name: file.name, backup: parseBackup(file.text) });
    } catch (e) {
      setError(errorMessage(e, 'No pudimos leer el archivo.'));
    }
  };

  const restore = async () => {
    if (!pending) return;
    const { backup } = pending;
    setPending(null);
    setBusy('import');
    setError(null);
    try {
      const summary = await session.services.backup.restoreBackup(session.ctx, backup);
      setResult(summary);
      hapticSuccess();
      session.refresh();
    } catch (e) {
      setError(errorMessage(e, 'No pudimos restaurar el backup. Tus datos no se modificaron.'));
    } finally {
      setBusy(null);
    }
  };

  const t = result?.tables;
  return (
    <Screen back title="Copia de seguridad">
      <Card>
        <Text variant="heading">Exportar backup</Text>
        <Text tone="muted">
          Un archivo JSON con todas tus cuentas, movimientos, presupuestos, recurrentes, inversiones y ajustes. Guárdalo en un lugar seguro (iCloud, Drive,
          correo): contiene tu información financiera.
        </Text>
        <Text variant="caption" tone={days === null || days > 30 ? 'warning' : 'muted'}>
          {session.prefs.lastBackupAt ? `Último backup desde este dispositivo: ${formatLongDate(session.prefs.lastBackupAt.slice(0, 10))}` : 'Aún no has hecho ningún backup desde este dispositivo.'}
        </Text>
        <Button icon="download" label="Exportar backup" busy={busy === 'export'} onPress={doExport} />
      </Card>

      <Card>
        <Text variant="heading">Restaurar desde archivo</Text>
        <Text tone="muted">
          Combina el backup con lo que ya tienes: no duplica movimientos y, si un registro cambió en los dos lados, conserva la versión más reciente. Si algo
          falla, no se modifica nada.
        </Text>
        <Button kind="secondary" label="Elegir archivo de backup" busy={busy === 'import'} onPress={choose} />
      </Card>

      <ListItem title="Sincronización cifrada" subtitle="Mantén tus datos al día en todos tus dispositivos" onPress={() => router.push('/sync')} />

      {result && t ? (
        <Banner tone="accent">
          Backup restaurado. Nuevos: {t.transactions.inserted} movimientos, {t.accounts.inserted} cuentas, {t.investmentTransactions.inserted} operaciones. Actualizados:{' '}
          {Object.values(t).reduce((n, x) => n + x.updated, 0)}. Sin cambios: {Object.values(t).reduce((n, x) => n + x.unchanged, 0)}.
          {Object.values(t).some((x) => x.keptNewer > 0) ? ` Se conservaron ${Object.values(t).reduce((n, x) => n + x.keptNewer, 0)} registro(s) más recientes de este dispositivo.` : ''}
        </Banner>
      ) : null}
      {error ? <Banner tone="negative">{error}</Banner> : null}

      <ConfirmSheet
        visible={pending !== null}
        title="¿Restaurar este backup?"
        message={
          pending
            ? `${pending.name}\nCreado el ${formatLongDate(pending.backup.exportedAt.slice(0, 10))}${pending.backup.source.displayName ? ` por ${pending.backup.source.displayName}` : ''}.\n${describeBackup(pending.backup)}.\n\nSe combinará con tus datos actuales.`
            : ''
        }
        confirmLabel="Restaurar"
        onClose={() => setPending(null)}
        onConfirm={() => void restore()}
      />
    </Screen>
  );
}
