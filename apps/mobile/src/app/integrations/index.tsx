import { router } from 'expo-router';
import { formatTimeAgo } from '../../data/format';
import { useData } from '../../data/session';
import { Card, ListItem, Loading, Screen, Text } from '../../ui/primitives';

/** Configuración → Integraciones. */
export default function Integrations() {
  const { data } = useData((s) => s.services.shortcutIntegrations.active(s.ctx));
  if (data === undefined) return <Screen back title="Integraciones"><Loading /></Screen>;
  return (
    <Screen back title="Integraciones">
      <Card>
        <ListItem
          title="iOS Shortcuts · Apple Pay & Atajos"
          subtitle={
            data
              ? `Conectado${data.lastEventAt ? ` · última compra ${formatTimeAgo(data.lastEventAt).toLowerCase()}` : ''}`
              : 'Registra automáticamente tus compras con Apple Pay'
          }
          onPress={() => router.push('/integrations/ios-shortcuts')}
        />
      </Card>
      <Text variant="caption" tone="faint">Siena no se conecta a tu banco ni lee tu cartera: solo recibe lo que tus atajos envían.</Text>
    </Screen>
  );
}
