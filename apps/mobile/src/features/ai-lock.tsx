import { View } from 'react-native';
import { Icon } from '../ui/Icon';
import { aiLockReason } from './ai-status';
import { Button, Card, Row, Text } from '../ui/primitives';
import { space, usePalette } from '../ui/theme';

/** The small lock on an AI feature while the administrator has the AI paused. */
export function AiLockBadge({ size = 22 }: { size?: number }) {
  const p = usePalette();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: p.surface2, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name="lock" size={size * 0.6} color={p.textMuted} />
    </View>
  );
}

/** In place of an AI screen while it is paused (or blocked for this account). */
export function AiPausedCard({ onBack }: { onBack?: () => void }) {
  const p = usePalette();
  const blocked = aiLockReason() === 'blocked';
  return (
    <Card>
      <Row gap={space.md}>
        <Icon name="lock" color={p.textMuted} />
        <Text variant="heading">{blocked ? 'IA desactivada para tu cuenta' : 'La IA está en pausa'}</Text>
      </Row>
      <Text tone="muted">
        {blocked ? 'Quien administra tu servidor desactivó las funciones con IA para tu cuenta.' : 'Quien administra tu servidor pausó temporalmente las funciones con IA.'} Todo lo demás de Siena sigue
        funcionando: puedes registrar a mano, con Gasto rápido o Frecuentes.
      </Text>
      {onBack ? <Button kind="secondary" label="Volver" onPress={onBack} /> : null}
    </Card>
  );
}
