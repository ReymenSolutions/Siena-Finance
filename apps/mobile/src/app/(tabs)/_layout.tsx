import type { BottomTabBarProps } from 'expo-router/js-tabs';
import Tabs from 'expo-router/js-tabs';
import { Platform } from 'react-native';
import { AppTabBar } from '../../features/app-tab-bar';
import { tapActiveTab } from '../../ui/pull-refresh';
import { usePalette } from '../../ui/theme';

function TabBar({ state, navigation }: BottomTabBarProps) {
  // Tapping the tab you are on (as in Instagram): scrolled down → to the top; already at the top → refresh.
  const press = (name: string, focused: boolean) => {
    if (focused && tapActiveTab()) return;
    navigation.navigate(name);
  };
  return <AppTabBar active={state.routes[state.index]?.name ?? null} onSelect={press} />;
}

export default function TabsLayout() {
  const p = usePalette();
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: p.bg }, animation: Platform.OS === 'web' ? 'none' : 'fade' }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="movements" />
      <Tabs.Screen name="budget" />
      <Tabs.Screen name="more" />
    </Tabs>
  );
}
