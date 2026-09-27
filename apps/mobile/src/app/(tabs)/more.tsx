import { router } from 'expo-router';
import { View } from 'react-native';
import type { IconName } from '../../ui/Icon';
import { Icon } from '../../ui/Icon';
import { Card, Divider, ListItem, Screen, Text } from '../../ui/primitives';
import { usePalette } from '../../ui/theme';

const ITEMS: { label: string; icon: IconName; href?: string; soon?: string }[] = [
  { label: 'Inversiones', icon: 'trend', href: '/investments' },
  { label: 'Pregúntale a Siena', icon: 'spark', href: '/assistant' },
  { label: 'Espacios compartidos', icon: 'users', href: '/spaces' },
  { label: 'Deudas · Me deben y Debo', icon: 'wallet', href: '/debts' },
  { label: 'Metas', icon: 'spark', href: '/goals' },
  { label: 'Calendario', icon: 'list', href: '/calendar' },
  { label: 'Estadísticas', icon: 'chart', href: '/stats' },
  { label: 'Cuentas', icon: 'wallet', href: '/accounts' },
  { label: 'Recurrentes y suscripciones', icon: 'repeat', href: '/recurring' },
  { label: 'Categorías', icon: 'grid', href: '/categories' },
  { label: 'Reglas de categorización', icon: 'spark', href: '/rules' },
  { label: 'Etiquetas', icon: 'tag', href: '/tags' },
  { label: 'Importar estado de cuenta', icon: 'download', href: '/import-statement' },
  { label: 'Exportar CSV y PDF', icon: 'download', href: '/export' },
  { label: 'Copia de seguridad', icon: 'lock', href: '/backup' },
  { label: 'Configuración', icon: 'gear', href: '/settings' },
];

export default function More() {
  const p = usePalette();
  return (
    <Screen title="Más">
      <Card>
        {ITEMS.map((item, i) => (
          <View key={item.label}>
            {i > 0 ? <Divider /> : null}
            <ListItem
              title={item.label}
              subtitle={item.soon ? `Próximamente · ${item.soon}` : null}
              disabled={!!item.soon}
              leading={<Icon name={item.icon} color={item.soon ? p.textFaint : p.accentInk} />}
              onPress={item.href ? () => router.push(item.href as never) : undefined}
            />
          </View>
        ))}
      </Card>
      <Text variant="caption" tone="faint">Siena Alpha 0.4 · Tus datos viven en este dispositivo.</Text>
    </Screen>
  );
}
