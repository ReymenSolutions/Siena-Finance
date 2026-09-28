import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useRef, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewProps, ViewStyle } from 'react-native';
import { ActivityIndicator, Animated, Platform, RefreshControl, View } from 'react-native';
import { Icon } from './Icon';
import { Text } from './primitives';
import { usePalette } from './theme';

/**
 * «Desliza hacia abajo para actualizar», like GBM and most apps: from the top of
 * any scrolling screen, pull down and let go. What it refreshes is provided
 * once for the whole app (features/app-refresh.tsx).
 */
export const PullRefreshContext = createContext<(() => Promise<void>) | null>(null);

const THRESHOLD = 64;
const MAX = 110;
const RESISTANCE = 0.5;

/** Props for a ScrollView plus the indicator to put right above it. */
export function usePullToRefresh(): { indicator: ReactNode; scrollProps: Partial<ScrollViewProps> } {
  const refresh = useContext(PullRefreshContext);
  const p = usePalette();
  const [refreshing, setRefreshing] = useState(false);
  const [armed, setArmed] = useState(false);
  const [height] = useState(() => new Animated.Value(0));
  const top = useRef(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const pulled = useRef(0);

  const run = useCallback(async () => {
    if (!refresh || refreshing) return;
    setRefreshing(true);
    Animated.timing(height, { toValue: 48, duration: 120, useNativeDriver: false }).start();
    try {
      await refresh();
    } catch {
      // Each part reports its own problems; the gesture just ends.
    } finally {
      setRefreshing(false);
      setArmed(false);
      Animated.timing(height, { toValue: 0, duration: 180, useNativeDriver: false }).start();
    }
  }, [refresh, refreshing, height]);

  if (!refresh) return { indicator: null, scrollProps: {} };

  // iOS and Android apps: the system control.
  if (Platform.OS !== 'web') {
    return { indicator: null, scrollProps: { refreshControl: <RefreshControl refreshing={refreshing} onRefresh={() => void run()} tintColor={p.textMuted} /> } };
  }

  // Web (the PWA on iPhone has no such gesture of its own): follow the finger.
  type Touches = { nativeEvent: { touches: ArrayLike<{ pageX: number; pageY: number }> } };
  const scrollProps: Partial<ScrollViewProps> & Record<string, unknown> = {
    scrollEventThrottle: 16,
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      top.current = e.nativeEvent.contentOffset.y;
    },
    onTouchStart: (e: Touches) => {
      const t = e.nativeEvent.touches[0];
      start.current = !refreshing && top.current <= 0 && t ? { x: t.pageX, y: t.pageY } : null;
      pulled.current = 0;
    },
    onTouchMove: (e: Touches) => {
      const t = e.nativeEvent.touches[0];
      if (!start.current || !t) return;
      const dy = t.pageY - start.current.y;
      const dx = Math.abs(t.pageX - start.current.x);
      // Scrolling up, swiping a row sideways, or the list moved: not a pull.
      if (dy <= 0 || dx > dy || top.current > 0) {
        if (pulled.current > 0) height.setValue(0);
        pulled.current = 0;
        setArmed(false);
        return;
      }
      pulled.current = Math.min(MAX, dy * RESISTANCE);
      height.setValue(pulled.current);
      const nowArmed = pulled.current >= THRESHOLD;
      setArmed((was) => (was === nowArmed ? was : nowArmed));
    },
    onTouchEnd: () => {
      if (!start.current) return;
      start.current = null;
      if (pulled.current >= THRESHOLD) void run();
      else {
        setArmed(false);
        Animated.timing(height, { toValue: 0, duration: 160, useNativeDriver: false }).start();
      }
      pulled.current = 0;
    },
    // No rubber band on the scrolling area: the indicator is the feedback.
    style: { overscrollBehaviorY: 'none' } as unknown as ViewStyle,
  };

  const indicator = (
    <Animated.View style={{ height, overflow: 'hidden', alignItems: 'center', justifyContent: 'flex-end' }} accessibilityLiveRegion="polite">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 12 }}>
        {refreshing ? (
          <ActivityIndicator color={p.textMuted} />
        ) : (
          <View style={{ transform: [{ rotate: armed ? '180deg' : '0deg' }] }}>
            <Icon name="down" color={p.textMuted} size={18} />
          </View>
        )}
        <Text variant="caption" tone="muted">
          {refreshing ? 'Actualizando…' : armed ? 'Suelta para actualizar' : 'Desliza para actualizar'}
        </Text>
      </View>
    </Animated.View>
  );
  return { indicator, scrollProps };
}
