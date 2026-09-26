import { router } from 'expo-router';
import { useState } from 'react';
import { errorMessage } from '../../data/errors';
import { useReady } from '../../data/session';
import { createSharedSpace } from '../../features/spaces';
import { hapticSuccess, useToast } from '../../ui/feedback';
import { Banner, Button, Card, Field, Input, Screen, Text } from '../../ui/primitives';

export default function NewSpace() {
  const session = useReady();
  const toast = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const w = await createSharedSpace(session, name.trim());
      hapticSuccess();
      toast({ message: `«${w.name}» creado` });
      router.replace(`/spaces/${w.id}?invite=1`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title="Nuevo espacio compartido" footer={<Button label="Crear espacio" busy={busy} disabled={!name.trim()} onPress={() => void create()} />}>
      <Field label="Nombre del espacio">
        <Input value={name} onChangeText={setName} autoFocus placeholder="Casa, Viaje a Japón, Departamento…" accessibilityLabel="Nombre del espacio" />
      </Field>
      <Card>
        <Text variant="label" tone="muted">Cómo funciona</Text>
        <Text variant="caption" tone="muted">
          El espacio empieza vacío, con sus propias cuentas y presupuestos, en {session.workspace.baseCurrency}. Se guarda cifrado en tu Servidor Siena: después invitas a quien quieras con un mensaje privado. Lo que registre cada quien aparece en todos los teléfonos del espacio.
        </Text>
        <Text variant="caption" tone="muted">Tus finanzas personales no se comparten.</Text>
      </Card>
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
