import { serializeBackup } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { errorMessage } from '../data/errors';
import { formatTimeAgo } from '../data/format';
import { useData, useReady } from '../data/session';
import { shareTextFile } from '../features/share-file';
import { isPaired } from '../features/shortcuts-relay';
import type { SyncResult, VersionMeta } from '../features/sync';
import { disableSync, downloadVersion, hasSyncKey, remoteVault, setUpSync, syncNow, syncState, vaultHistory } from '../features/sync';
import { ConfirmSheet, hapticSuccess, useToast } from '../ui/feedback';
import { Banner, Button, Card, Field, Input, ListItem, LoadFailed, Loading, Screen, SectionTitle, Text } from '../ui/primitives';

/**
 * «Sincronización» (Alpha 0.5): the same data on your phone, iPad and web,
 * encrypted end to end through your own Siena server.
 */
export default function SyncScreen() {
  const session = useReady();
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const shared = session.workspace.kind === 'SHARED';
  const { data, error: loadError, reload: reloadData } = useData(async () => {
    if (shared) return { paired: true, remote: null, hasKey: false, history: [] as VersionMeta[] };
    const paired = await isPaired();
    if (!paired) return { paired, remote: null, hasKey: false, history: [] as VersionMeta[] };
    const ws = session.ctx.workspaceId;
    const [remote, hasKey] = await Promise.all([remoteVault(ws), hasSyncKey(ws)]);
    const history = hasKey && syncState(ws).enabled ? await vaultHistory(ws) : [];
    return { paired, remote, hasKey, history };
  }, [version]);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState<'setup' | 'sync' | number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [confirm, setConfirm] = useState(false);
  const state = syncState(session.ctx.workspaceId);

  if (loadError) {
    return (
      <Screen back title="Sincronización">
        <Banner tone="negative">{errorMessage(loadError, 'No pudimos conectar con tu servidor.')}</Banner>
      </Screen>
    );
  }
  if (!data) return <Screen back title="Sincronización">{loadError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;

  if (shared) {
    return (
      <Screen back title="Sincronización">
        <Card>
          <Text>«{session.workspace.name}» es un espacio compartido: se sincroniza solo con las personas que invitaste.</Text>
          <Button label="Ver el espacio" onPress={() => router.replace(`/spaces/${session.workspace.id}`)} />
        </Card>
      </Screen>
    );
  }

  if (!data.paired) {
    return (
      <Screen back title="Sincronización">
        <Card>
          <Text>Conecta primero este dispositivo a tu Servidor Siena.</Text>
          <Text variant="caption" tone="muted">La sincronización usa tu propio servidor. Tus datos viajan cifrados y el servidor no puede leerlos.</Text>
          <Button label="Ir a Servidor Siena" onPress={() => router.replace('/server')} />
        </Card>
      </Screen>
    );
  }

  const joining = data.remote !== null;
  const active = state.enabled && data.hasKey;

  const run = async (kind: 'setup' | 'sync') => {
    setBusy(kind);
    setError(null);
    try {
      const r = kind === 'setup' ? await setUpSync(session.services, session.ctx, pass) : await syncNow(session.services, session.ctx, { force: true });
      setPass('');
      setPass2('');
      setResult(r);
      if (r && r.received > 0) session.refresh();
      hapticSuccess();
      toast({ message: kind === 'setup' ? 'Sincronización activada' : 'Sincronizado' });
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const saveVersion = async (v: VersionMeta) => {
    setBusy(v.version);
    setError(null);
    try {
      const backup = await downloadVersion(session.ctx.workspaceId, v.version);
      await shareTextFile(`siena-sync-v${v.version}.json`, serializeBackup(backup), 'application/json');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  if (!active) {
    const mismatch = !joining && pass2.length > 0 && pass !== pass2;
    return (
      <Screen back title="Sincronización">
        <Card>
          <Text variant="label" tone="muted">{joining ? 'Unir este dispositivo' : 'Activar en este dispositivo'}</Text>
          <Text>
            {joining
              ? `Tu servidor ya tiene datos sincronizados (desde ${data.remote!.deviceName}). Escribe la misma frase secreta que usaste allí.`
              : 'Elige una frase secreta. Con ella se cifran tus datos antes de salir del teléfono.'}
          </Text>
          <Text variant="caption" tone="muted">
            Tu servidor solo guarda datos cifrados. Nadie puede recuperar la frase: si la olvidas, tendrás que empezar la sincronización de cero (tus datos locales no se pierden).
          </Text>
        </Card>
        <Field label="Frase secreta" hint="Al menos 10 caracteres. Mejor varias palabras.">
          <Input value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" autoCorrect={false} accessibilityLabel="Frase secreta" />
        </Field>
        {!joining ? (
          <Field label="Repite la frase">
            <Input value={pass2} onChangeText={setPass2} secureTextEntry autoCapitalize="none" autoCorrect={false} accessibilityLabel="Repite la frase" />
          </Field>
        ) : null}
        {mismatch ? <Banner tone="warning">Las frases no coinciden.</Banner> : null}
        {joining ? (
          <Text variant="caption" tone="muted">Al unirte, tus datos de este dispositivo y los del servidor se combinan. Si en ambos editaste lo mismo, gana el cambio más reciente.</Text>
        ) : null}
        {error ? <Banner tone="negative">{error}</Banner> : null}
        <Button
          label={joining ? 'Unir y sincronizar' : 'Activar sincronización'}
          busy={busy === 'setup'}
          disabled={pass.length < 10 || (!joining && pass !== pass2)}
          onPress={() => void run('setup')}
        />
        {busy === 'setup' ? <Text variant="caption" tone="muted">Protegiendo tu llave… esto puede tardar unos segundos.</Text> : null}
      </Screen>
    );
  }

  const last = result?.at ?? state.lastSyncAt;
  return (
    <Screen back title="Sincronización">
      <Card>
        <Text variant="label" tone="muted">Activa · cifrado de extremo a extremo</Text>
        <Text>{last ? `Última sincronización: ${formatTimeAgo(last).toLowerCase()}` : 'Aún no se ha sincronizado.'}</Text>
        {data.remote ? <Text variant="caption" tone="muted">Versión {data.remote.version} · subida desde {data.remote.deviceName}</Text> : null}
        {result ? (
          <Text variant="caption" tone="muted">
            {result.received > 0 ? `${result.received} cambios recibidos de otros dispositivos. ` : 'Sin cambios de otros dispositivos. '}
            {result.uploaded ? 'Tus cambios se subieron.' : 'Nada nuevo que subir.'}
          </Text>
        ) : null}
        <Text variant="caption" tone="muted">Mientras Siena está abierta se sincroniza sola: sube tus cambios a los pocos segundos y revisa cada 30 segundos si otro dispositivo cambió algo.</Text>
        {error ? <Banner tone="negative">{error}</Banner> : null}
        <Button label="Sincronizar ahora" busy={busy === 'sync'} onPress={() => void run('sync')} />
      </Card>
      {data.history.length > 0 ? (
        <>
          <SectionTitle title="Versiones guardadas" />
          <Card>
            <Text variant="caption" tone="muted">Tu servidor guarda las 10 versiones más recientes. Puedes descargar una como archivo de respaldo y restaurarla desde Copia de seguridad.</Text>
            {data.history.map((v) => (
              <ListItem
                key={v.version}
                title={`Versión ${v.version} · ${v.deviceName}`}
                subtitle={`${formatTimeAgo(v.createdAt)} · ${Math.max(1, Math.round(v.size / 1024))} KB${busy === v.version ? ' · descargando…' : ''}`}
                onPress={() => void saveVersion(v)}
              />
            ))}
          </Card>
        </>
      ) : null}
      <Button kind="ghost" label="Desactivar en este dispositivo" onPress={() => setConfirm(true)} />
      <ConfirmSheet
        visible={confirm}
        title="¿Desactivar la sincronización?"
        message="Este dispositivo deja de sincronizar y olvida su llave. Tus datos locales y los del servidor se conservan."
        confirmLabel="Desactivar"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          await disableSync(session.ctx.workspaceId);
          setResult(null);
          setVersion((v) => v + 1);
        }}
      />
    </Screen>
  );
}
