import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../../data/errors';
import { useData, useReady } from '../../data/session';
import { Banner, Button, Card, Divider, ListItem, LoadFailed, Loading, Screen, SectionTitle, Text } from '../../ui/primitives';

/** Your spaces: Personal plus the ones you share (household, trips…). */
export default function Spaces() {
  const session = useReady();
  const { data, error: dataError, reload: reloadData } = useData(() => session.listWorkspaces(), [session.workspace.id]);
  const [error, setError] = useState<string | null>(null);
  if (!data) return <Screen back title="Espacios">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;

  const open = async (id: string) => {
    setError(null);
    try {
      if (id !== session.workspace.id) await session.switchWorkspace(id);
      router.dismissTo('/');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen back title="Espacios">
      <Text tone="muted">Cada espacio tiene sus propias cuentas, movimientos y presupuestos. Comparte uno con tu pareja o familia para llevar los gastos de la casa juntos.</Text>
      <SectionTitle title="Tus espacios" />
      <Card>
        {data.map((w, i) => (
          <View key={w.id}>
            {i > 0 ? <Divider /> : null}
            <ListItem
              title={w.name}
              subtitle={`${w.kind === 'SHARED' ? 'Compartido' : 'Personal'} · ${w.baseCurrency}${w.id === session.workspace.id ? ' · abierto ahora' : ''}`}
              onPress={() => void open(w.id)}
              right={w.kind === 'SHARED' ? <Button kind="ghost" label="Detalles" onPress={() => router.push(`/spaces/${w.id}`)} /> : undefined}
            />
          </View>
        ))}
      </Card>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button icon="plus" label="Crear espacio compartido" onPress={() => router.push('/spaces/new')} />
      <Button kind="secondary" label="Unirme con una invitación" onPress={() => router.push('/spaces/join')} />
    </Screen>
  );
}
