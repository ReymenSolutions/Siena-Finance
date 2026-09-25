import type { BottomTabBarProps } from 'expo-router/js-tabs';
import Tabs from 'expo-router/js-tabs';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AddMenu } from '../../features/add-menu';
import type { IconName } from '../../ui/Icon';
import { Icon } from '../../ui/Icon';
import { Text } from '../../ui/primitives';
import { usePalette } from '../../ui/theme';

const TABS: Record<string, { label: string; icon: IconName }> = {
  index: { label: 'Inicio', icon: 'home' },
  movements: { label: 'Movimientos', icon: 'list' },
  budget: { label: 'Presupuesto', icon: 'pie' },
  more: { label: 'Más', icon: 'grid' },
};

function TabBar({ state, navigation }: BottomTabBarProps) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const [menu, setMenu] = useState(false);
  const routes = state.routes.filter((r) => TABS[r.name]);
  const item = (name: string) => {
    const index = state.routes.findIndex((r) => r.name === name);
    const focused = state.index === index;
    const tab = TABS[name]!;
    const color = focused ? p.accent : p.textMuted;
    return (
      <Pressable
        key={name}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={tab.label}
        onPress={() => navigation.navigate(name)}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, gap: 2 }}
      >
        <Icon name={tab.icon} color={color} />
        <Text variant="caption" style={{ color, fontSize: 11 }}>{tab.label}</Text>
      </Pressable>
    );
  };
  const [first, second, third, fourth] = routes.map((r) => r.name);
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
        {first ? item(first) : null}
        {second ? item(second) : null}
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Registrar movimiento"
            onPress={() => setMenu(true)}
            style={({ pressed }) => ({
              width: 58,
              height: 58,
              borderRadius: 29,
              backgroundColor: p.accent,
              alignItems: 'center',
              justifyContent: 'center',
              marginTop: -22,
              opacity: pressed ? 0.85 : 1,
              shadowColor: '#000',
              shadowOpacity: 0.18,
              shadowRadius: 10,
              shadowOffset: { width: 0, height: 4 },
              elevation: 6,
            })}
          >
            <Icon name="plus" color={p.accentText} size={28} strokeWidth={2.4} />
          </Pressable>
        </View>
        {third ? item(third) : null}
        {fourth ? item(fourth) : null}
      </View>
      <AddMenu visible={menu} onClose={() => setMenu(false)} />
    </>
  );
}

export default function TabsLayout() {
  const p = usePalette();
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: p.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="movements" />
      <Tabs.Screen name="budget" />
      <Tabs.Screen name="more" />
    </Tabs>
  );
}
