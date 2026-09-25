import { router } from 'expo-router';
import { Button, Screen, Text } from '../ui/primitives';

export default function NotFound() {
  return (
    <Screen back title="No encontrado">
      <Text tone="muted">Esta pantalla no existe.</Text>
      <Button label="Ir al inicio" onPress={() => router.replace('/')} />
    </Screen>
  );
}
