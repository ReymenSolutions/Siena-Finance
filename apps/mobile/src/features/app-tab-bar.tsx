import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { IconName } from '../ui/Icon';
import { Icon } from '../ui/Icon';
import { pressMotion } from '../ui/motion';
import { Text } from '../ui/primitives';
import { usePalette } from '../ui/theme';
import { AddMenu } from './add-menu';
import type { TourTargetId } from './tour';
import { TourTarget } from './tour';

export const TABS: Record<string, { label: string; icon: IconName }> = {
  index: { label: 'Inicio', icon: 'home' },
  movements: { label: 'Movimientos', icon: 'list' },
  budget: { label: 'Presupuesto', icon: 'pie' },
  more: { label: 'Más', icon: 'grid' },
};

/**
 * The bottom bar: Inicio, Movimientos, «+», Presupuesto, Más. One component for the tab screens and for the sections
 * opened from them (Inversiones, Cuentas, Deudas…), so it never disappears while moving through the app.
 */
export function AppTabBar({ active, onSelect, tour = true }: { active: string | null; onSelect: (name: string, focused: boolean) => void; tour?: boolean }) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const [menu, setMenu] = useState(false);
  const item = (name: string) => {
    const focused = active === name;
    const tab = TABS[name]!;
    const color = focused ? p.accentInk : p.textMuted;
    const button = (
      <Pressable
        accessibilityRole="tab"
        aria-selected={focused}
        accessibilityLabel={tab.label}
        onPress={() => onSelect(name, focused)}
        style={({ pressed }) => ({ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, gap: 2, ...pressMotion(pressed, { scale: 0.92 }) })}
      >
        <Icon name={tab.icon} color={color} />
        <Text variant="caption" style={{ color, fontSize: 11 }}>{tab.label}</Text>
      </Pressable>
    );
    const target: TourTargetId | null = name === 'movements' || name === 'budget' || name === 'more' ? name : null;
    return (
      <View key={name} style={{ flex: 1 }}>
        {tour && target ? <TourTarget id={target}>{button}</TourTarget> : button}
      </View>
    );
  };
  const plus = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Registrar movimiento"
      onPress={() => setMenu(true)}
      style={({ pressed }) => ({
        width: 58,
        height: 58,
        borderRadius: 29,
        backgroundColor: pressed ? p.accentPressed : p.accent,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.18,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 6,
      })}
    >
      <Icon name="plus" color={p.accentText} size={28} strokeWidth={2.4} />
    </Pressable>
  );
  return (
    <>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: p.surface,
          borderTopWidth: 1,
          borderTopColor: p.border,
          paddingBottom: Math.max(insets.bottom, 8),
          paddingHorizontal: 8,
        }}
      >
        {item('index')}
        {item('movements')}
        <View style={{ flex: 1, alignItems: 'center' }}>
          {tour ? <TourTarget id="add" style={{ marginTop: -22 }}>{plus}</TourTarget> : <View style={{ marginTop: -22 }}>{plus}</View>}
        </View>
        {item('budget')}
        {item('more')}
      </View>
      <AddMenu visible={menu} onClose={() => setMenu(false)} />
    </>
  );
}
