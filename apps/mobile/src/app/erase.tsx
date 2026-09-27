import { router } from 'expo-router';
import { useState } from 'react';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { eraseMyData } from '../features/erase';
import { isPaired } from '../features/shortcuts-relay';
import { Banner, Button, Card, Field, Input, Screen, Segmented, Text } from '../ui/primitives';

/** Deletes everything: on this device, and optionally on the Siena server too. */
export default function Erase() {
  const session = useReady();
  const { data: paired } = useData(() => isPaired(), []);
  const [scope, setScope] = useState<'device' | 'all'>('device');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await eraseMyData(session, { server: scope === 'all' });
      router.replace('/onboarding');
    } catch (e) {
      setError(errorMessage(e, 'No pudimos eliminar los datos. No se borró nada de este dispositivo.'));
      setBusy(false);
    }
  };

  return (
    <Screen back title="Eliminar mis datos" footer={<Button kind="danger" label="Eliminar definitivamente" busy={busy} disabled={confirm.trim().toUpperCase() !== 'ELIMINAR'} onPress={() => void run()} />}>
      <Banner tone="warning">Esto no se puede deshacer. Si quieres conservar una copia, primero exporta un backup desde Copia de seguridad.</Banner>
      {paired ? (
        <Segmented
          options={[{ value: 'device', label: 'Solo este dispositivo' }, { value: 'all', label: 'También el servidor' }]}
          value={scope}
          onChange={setScope}
        />
      ) : null}
      <Card>
        <Text>{scope === 'all' ? 'Se eliminará:' : 'Se eliminará de este dispositivo:'}</Text>
        <Text variant="caption" tone="muted">• Todas tus cuentas, movimientos, presupuestos, inversiones, deudas, metas y notificaciones.</Text>
        <Text variant="caption" tone="muted">• Las llaves de sincronización y la conexión con tu servidor.</Text>
        {scope === 'all' ? (
          <>
            <Text variant="caption" tone="muted">• En tu servidor: las copias cifradas, los espacios compartidos que creaste (las demás personas pierden el acceso), las integraciones de Atajos y las compras pendientes.</Text>
            <Text variant="caption" tone="muted">• Todas las sesiones: tus otros teléfonos y navegadores quedarán desconectados.</Text>
            <Text variant="caption" tone="faint">El registro de auditoría del servidor se conserva: no contiene datos financieros.</Text>
          </>
        ) : (
          <Text variant="caption" tone="faint">Tus otros dispositivos y tu servidor no cambian.</Text>
        )}
      </Card>
      <Field label="Escribe ELIMINAR para confirmar">
        <Input value={confirm} onChangeText={setConfirm} autoCapitalize="characters" autoCorrect={false} accessibilityLabel="Confirmación" />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
