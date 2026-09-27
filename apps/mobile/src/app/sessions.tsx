import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatTimeAgo } from '../data/format';
import { useData } from '../data/session';
import type { ActiveSession } from '../features/security';
import { closeSession, listSessions } from '../features/security';
import { forgetDevice, isPaired, rotateDeviceSecret } from '../features/shortcuts-relay';
import { ConfirmSheet, hapticSuccess, useToast } from '../ui/feedback';
import { Banner, Button, Card, Divider, ListItem, Loading, Screen, SectionTitle, Text } from '../ui/primitives';

/** Phones and browsers with access to your Siena server; close any of them. */
export default function Sessions() {
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const { data, error: loadError } = useData(async () => ((await isPaired()) ? await listSessions() : null), [version]);
  const [confirm, setConfirm] = useState<ActiveSession | 'logout' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const web = Platform.OS === 'web';

  if (loadError) return <Screen back title="Sesiones activas"><Banner tone="negative">{errorMessage(loadError, 'No pudimos consultar tu servidor.')}</Banner></Screen>;
  if (data === undefined) return <Screen back title="Sesiones activas"><Loading /></Screen>;
  if (data === null) {
    return (
      <Screen back title="Sesiones activas">
        <Card>
          <Text>Este dispositivo no está conectado a un Servidor Siena.</Text>
          <Button label="Ir a Servidor Siena" onPress={() => router.replace('/server')} />
        </Card>
      </Screen>
    );
  }

  const rotate = async () => {
    setBusy(true);
    setError(null);
    try {
      await rotateDeviceSecret();
      hapticSuccess();
      toast({ message: 'Credencial renovada' });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title="Sesiones activas">
      <Text tone="muted">Teléfonos y navegadores con acceso a tu servidor. Si no reconoces alguno, ciérralo: deja de funcionar al instante.</Text>
      <SectionTitle title="Con acceso ahora" />
      <Card>
        {data.map((s, i) => (
          <View key={s.id}>
            {i > 0 ? <Divider /> : null}
            <ListItem
              title={`${s.name}${s.current ? ' (este)' : ''}`}
              subtitle={`${s.kind === 'web' ? 'Navegador' : 'App'} · activo ${formatTimeAgo(s.lastSeenAt ?? s.createdAt).toLowerCase()} · desde ${formatTimeAgo(s.createdAt).toLowerCase()}`}
              right={!s.current ? <Button kind="ghost" label="Cerrar" onPress={() => setConfirm(s)} /> : undefined}
            />
          </View>
        ))}
      </Card>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      {web ? (
        <Button kind="secondary" label="Cerrar sesión en este navegador" onPress={() => setConfirm('logout')} />
      ) : (
        <Card>
          <Text variant="caption" tone="muted">Si crees que la credencial de este teléfono pudo filtrarse, renuévala: la anterior deja de servir.</Text>
          <Button kind="secondary" label="Renovar credencial de este teléfono" busy={busy} onPress={() => void rotate()} />
        </Card>
      )}
      <Text variant="caption" tone="faint">Las sesiones web caducan tras 7 días sin uso (30 días como máximo). Los teléfonos, tras 180 días sin uso.</Text>
      <ConfirmSheet
        visible={confirm !== null}
        title={confirm === 'logout' ? '¿Cerrar sesión?' : `¿Cerrar ${confirm?.name ?? ''}?`}
        message={confirm === 'logout' ? 'Tendrás que escribir tu contraseña para volver a entrar. Tus datos en este navegador se conservan.' : 'Ese dispositivo pierde el acceso a tu servidor de inmediato.'}
        confirmLabel="Cerrar"
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          const c = confirm;
          setConfirm(null);
          try {
            if (c === 'logout') {
              await forgetDevice();
              window.location.replace('/login/');
            } else if (c) {
              await closeSession(c.id);
              setVersion((v) => v + 1);
            }
          } catch (e) {
            setError(errorMessage(e));
          }
        }}
      />
    </Screen>
  );
}
