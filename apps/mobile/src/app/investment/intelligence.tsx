import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useReady } from '../../data/session';
import { openSienaAgent } from '../../features/siena-agent';
import type { IconName } from '../../ui/Icon';
import { Icon } from '../../ui/Icon';
import { Banner, Button, Card, Divider, ListItem, Screen, Text } from '../../ui/primitives';
import { usePalette } from '../../ui/theme';

interface Tool {
  readonly icon: IconName;
  readonly title: string;
  readonly about: string;
  readonly path: string;
}

/** The tools, grouped by what a person wants to do (not by what the engine behind them is called). */
const GROUPS: readonly { readonly title: string; readonly tools: readonly Tool[] }[] = [
  {
    title: 'Revisar lo que tengo',
    tools: [
      { icon: 'pie', title: 'Mi portafolio', about: 'Cuánto tienes, cómo está repartido y qué riesgos ves.', path: '/investment/portfolio' },
      { icon: 'doc', title: 'Mis tesis', about: 'Por qué compraste cada activo y si sigue teniendo sentido.', path: '/investment/thesis' },
    ],
  },
  {
    title: 'Encontrar y estudiar',
    tools: [
      { icon: 'search', title: 'Investigar una acción', about: 'Datos, historial y evidencia de un activo.', path: '/investment/research' },
      { icon: 'spark', title: 'Buscar oportunidades', about: 'Ideas filtradas con reglas claras, sin usar IA.', path: '/investment/opportunities' },
    ],
  },
  {
    title: 'Vigilar y planear',
    tools: [
      { icon: 'bell', title: 'Alertas', about: 'Avisos cuando un precio o una condición se cumple.', path: '/investment/monitoring' },
      { icon: 'trend', title: 'Escenarios', about: 'Qué pasaría con tu portafolio si algo cambia.', path: '/investment/scenarios' },
      { icon: 'chart', title: 'Análisis avanzado', about: 'Correlaciones, distribución y comparaciones.', path: '/investment/advanced' },
      { icon: 'list', title: 'Historial de recomendaciones', about: 'Lo que Siena te sugirió antes y qué pasó después.', path: '/investment/recommendation-history' },
    ],
  },
];

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <Text variant="label" tone="muted">{title}</Text>
      {children}
    </Card>
  );
}

export default function InvestmentTools() {
  const session = useReady();
  const p = usePalette();
  if (session.workspace.kind !== 'PERSONAL') return <Screen back title="Herramientas de inversión"><Banner tone="warning">Estas herramientas están disponibles solo en tu espacio personal.</Banner></Screen>;
  return (
    <Screen back title="Herramientas de inversión">
      <Button label="Preguntar a Siena" icon="spark" onPress={() => openSienaAgent({ source: 'INVESTMENTS', workspaceId: session.workspace.id })} />
      <Text tone="muted">Elige qué quieres hacer. Todo se calcula con tus propios datos; la IA solo se usa cuando tú se lo pides a Siena.</Text>
      {GROUPS.map((g) => (
        <Group key={g.title} title={g.title}>
          {g.tools.map((t, i) => (
            <View key={t.path}>
              {i > 0 ? <Divider /> : null}
              <ListItem title={t.title} subtitle={t.about} leading={<Icon name={t.icon} color={p.accentInk} />} onPress={() => router.push(t.path as never)} />
            </View>
          ))}
        </Group>
      ))}
      <Banner>Algunos datos de mercado avanzados pueden no estar disponibles todavía. Cuando falte uno, Siena te lo dice en lugar de inventarlo.</Banner>
    </Screen>
  );
}
