import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Sheet } from '../ui/feedback';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

const ACTIONS: { label: string; glyph: string; href?: string; soon?: string }[] = [
  { label: 'Gasto', glyph: '−', href: '/expense/new' },
  { label: 'Ingreso', glyph: '+', href: '/income/new' },
  { label: 'Transferencia', glyph: '⇄', href: '/transfer/new' },
  { label: 'Compra de acción', glyph: '▲', href: '/investment/buy' },
  { label: 'Venta de acción', glyph: '↗', href: '/investment/sell' },
  { label: 'Registro rápido', glyph: 'bolt', href: '/quick' },
  { label: 'Frecuente', glyph: '★', href: '/frequent' },
  { label: 'Hablar con Siena', glyph: '🎙', soon: 'Alpha 0.2' },
  { label: 'Escanear recibo', glyph: '⌗', soon: 'Alpha 0.2' },
];

/** The central "+" (spec §7). Voice and receipts are shown but clearly not available yet (spec §132). */
export function AddMenu({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const p = usePalette();
  return (
    <Sheet visible={visible} onClose={onClose} title="Registrar">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {ACTIONS.map((a) => (
          <Pressable
            key={a.label}
            accessibilityRole="button"
            accessibilityLabel={a.soon ? `${a.label}, disponible en ${a.soon}` : a.label}
            accessibilityState={{ disabled: !!a.soon }}
            disabled={!!a.soon}
            onPress={() => {
              onClose();
              if (a.href) router.push(a.href as never);
            }}
            style={({ pressed }) => ({
              width: '31.5%',
              minHeight: 92,
              borderRadius: radius.md,
              backgroundColor: p.surface,
              borderWidth: 1,
              borderColor: p.border,
              padding: space.sm + 2,
              justifyContent: 'space-between',
              opacity: a.soon ? 0.45 : pressed ? 0.75 : 1,
            })}
          >
            {a.glyph === 'bolt' ? <Icon name="bolt" size={26} color={p.highlight} /> : <Text variant="title" tone="accent">{a.glyph}</Text>}
            <View>
              <Text variant="label" numberOfLines={2} style={{ fontSize: 12 }}>{a.label}</Text>
              {a.soon ? <Text variant="caption" tone="faint">{a.soon}</Text> : null}
            </View>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}
