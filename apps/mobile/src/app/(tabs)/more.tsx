import { router } from 'expo-router';
import { Linking, View } from 'react-native';
import { DEV_INSTAGRAM } from '../../features/legal';
import { useTour } from '../../features/tour';
import { AiLockBadge } from '../../features/ai-lock';
import { aiLockMessage, useAiPaused } from '../../features/ai-status';
import { useIsAdmin } from '../../features/shortcuts-relay';
import { useToast } from '../../ui/feedback';
import type { IconName } from '../../ui/Icon';
import { Icon } from '../../ui/Icon';
import { Card, Divider, ListItem, Screen, SectionTitle, Text } from '../../ui/primitives';
import { usePalette } from '../../ui/theme';

const ITEMS: { label: string; icon: IconName; href?: string; soon?: string }[] = [
  { label: 'Inversiones', icon: 'trend', href: '/investments' },
  { label: 'Pregúntale a Siena', icon: 'spark', href: '/assistant' },
  { label: 'Siena+', icon: 'spark', href: '/siena-plus' },
  { label: 'Uso de IA', icon: 'spark', href: '/ai-usage' },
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
  const tour = useTour();
  const aiPaused = useAiPaused();
  const toast = useToast();
  const isAdmin = useIsAdmin();
  return (
    <Screen title="Más">
      {isAdmin ? (
        <Card>
          <ListItem
            title="Administración"
            subtitle="Usuarios, solicitudes, IA y Siena+"
            leading={<Icon name="shield" color={p.accentInk} />}
            onPress={() => router.push('/admin' as never)}
          />
        </Card>
      ) : null}
      <Card>
        {ITEMS.map((item, i) => {
          // The assistant spends real AI: dimmed with a lock while an admin has the AI paused.
          const locked = aiPaused && item.href === '/assistant';
          return (
          <View key={item.label} style={locked ? { opacity: 0.5 } : undefined}>
            {i > 0 ? <Divider /> : null}
            <ListItem
              title={item.label}
              subtitle={item.soon ? `Próximamente · ${item.soon}` : locked ? 'En pausa temporalmente' : null}
              disabled={!!item.soon}
              leading={<Icon name={item.icon} color={item.soon || locked ? p.textFaint : p.accentInk} />}
              right={locked ? <AiLockBadge /> : undefined}
              onPress={locked ? () => toast({ message: aiLockMessage() }) : item.href ? () => router.push(item.href as never) : undefined}
            />
          </View>
          );
        })}
      </Card>
      <Card>
        <ListItem
          title="Enviar comentario"
          subtitle="Reporta un fallo o sugiere una mejora"
          leading={<Icon name="doc" color={p.accentInk} />}
          onPress={() => router.push('/feedback' as never)}
        />
        <Divider />
        <ListItem
          title="Conoce Siena"
          subtitle="Recorrido rápido por la pantalla de inicio"
          leading={<Icon name="spark" color={p.accentInk} />}
          onPress={() => {
            router.navigate('/' as never);
            tour?.replay();
          }}
        />
      </Card>
      <SectionTitle title="Legal" />
      <Card>
        <ListItem title="Términos de servicio" leading={<Icon name="doc" color={p.accentInk} />} onPress={() => router.push('/legal/terms' as never)} />
        <Divider />
        <ListItem title="Política de privacidad" leading={<Icon name="shield" color={p.accentInk} />} onPress={() => router.push('/legal/privacy' as never)} />
      </Card>
      <Card>
        <ListItem
          title="Connect with the Dev"
          subtitle="@reynol_1"
          accessibilityLabel="Connect with the Dev: Instagram @reynol_1"
          leading={<Icon name="instagram" color={p.accentInk} />}
          onPress={() => void Linking.openURL(DEV_INSTAGRAM)}
        />
      </Card>
      <Text variant="caption" tone="faint" style={{ textAlign: 'center' }}>Siena · Tus datos se guardan en tu cuenta y en tus dispositivos.</Text>
    </Screen>
  );
}
