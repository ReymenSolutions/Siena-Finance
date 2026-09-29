import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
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
/** Where the content rests while refreshing. */
const HOLD = 52;
/** The farthest the content follows the finger. */
const MAX = 140;
/** Least time the spinner shows, so a fast refresh does not flash. */
const MIN_SPIN_MS = 450;

/** iOS-like rubber band: follows the finger at first, then resists more and more. */
const rubber = (dy: number) => {
  const c = (dy * 0.7) / MAX;
  return MAX * (1 - 1 / (c + 1));
};

/**
 * Props for a ScrollView plus how to wrap it. On the web the content slides with
 * a transform (no layout on every frame) and only the indicator re-renders.
 */
export function usePullToRefresh(): { wrap: (scroll: ReactNode) => ReactNode; scrollProps: Partial<ScrollViewProps> } {
  const refresh = useContext(PullRefreshContext);
  const p = usePalette();
  const [refreshing, setRefreshing] = useState(false);
  const [offset] = useState(() => new Animated.Value(0));
  const busy = useRef(false);
  const top = useRef(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const pulled = useRef(0);

  const settle = useCallback(
    (toValue: number) => Animated.spring(offset, { toValue, useNativeDriver: false, tension: 120, friction: 14, overshootClamping: true }).start(),
    [offset],
  );

  const run = useCallback(async () => {
    if (!refresh || busy.current) return;
    busy.current = true;
    setRefreshing(true);
    settle(HOLD);
    const began = Date.now();
    try {
      await refresh();
    } catch {
      // Each part reports its own problems; the gesture just ends.
    } finally {
      await new Promise((r) => setTimeout(r, Math.max(0, MIN_SPIN_MS - (Date.now() - began))));
      busy.current = false;
      setRefreshing(false);
      settle(0);
    }
  }, [refresh, settle]);

  if (!refresh) return { wrap: (scroll) => scroll, scrollProps: {} };

  // iOS and Android apps: the system control, in the accent colour.
  if (Platform.OS !== 'web') {
    return {
      wrap: (scroll) => scroll,
      scrollProps: { refreshControl: <RefreshControl refreshing={refreshing} onRefresh={() => void run()} tintColor={p.accentInk} colors={[p.accentInk]} /> },
    };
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
      start.current = !busy.current && top.current <= 0 && t ? { x: t.pageX, y: t.pageY } : null;
      pulled.current = 0;
      if (start.current) offset.stopAnimation();
    },
    onTouchMove: (e: Touches) => {
      const t = e.nativeEvent.touches[0];
      if (!start.current || !t) return;
      const dy = t.pageY - start.current.y;
      const dx = Math.abs(t.pageX - start.current.x);
      // Scrolling up, swiping a row sideways, or the list moved: not a pull.
      if (dy <= 0 || dx > dy || top.current > 0) {
        if (pulled.current > 0) settle(0);
        pulled.current = 0;
        return;
      }
      pulled.current = rubber(dy);
      offset.setValue(pulled.current);
    },
    onTouchEnd: () => {
      if (!start.current) return;
      start.current = null;
      if (pulled.current >= THRESHOLD) void run();
      else settle(0);
      pulled.current = 0;
    },
    // No rubber band on the scrolling area: ours is the feedback.
    style: { overscrollBehaviorY: 'none' } as unknown as ViewStyle,
  };

  const wrap = (scroll: ReactNode) => (
    <View style={{ flex: 1, overflow: 'hidden' }}>
      <PullIndicator offset={offset} refreshing={refreshing} color={p.accentInk} />
      <Animated.View style={{ flex: 1, transform: [{ translateY: offset }] }}>{scroll}</Animated.View>
    </View>
  );
  return { wrap, scrollProps };
}

/** The arrow (turning as you reach the point) or spinner, and its message. Re-renders on its own. */
function PullIndicator({ offset, refreshing, color }: { offset: Animated.Value; refreshing: boolean; color: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const id = offset.addListener(({ value }) => setArmed((was) => (was === value >= THRESHOLD ? was : value >= THRESHOLD)));
    return () => offset.removeListener(id);
  }, [offset]);
  const rotate = offset.interpolate({ inputRange: [THRESHOLD - 20, THRESHOLD], outputRange: ['0deg', '180deg'], extrapolate: 'clamp' });
  const opacity = offset.interpolate({ inputRange: [8, 40], outputRange: [0, 1], extrapolate: 'clamp' });
  // Rides just above the content's top edge.
  const translateY = Animated.subtract(offset, HOLD);
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, height: HOLD, alignItems: 'center', justifyContent: 'center', opacity, transform: [{ translateY }] }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {refreshing ? (
          <ActivityIndicator color={color} />
        ) : (
          <Animated.View style={{ transform: [{ rotate }] }}>
            <Icon name="down" color={color} size={18} />
          </Animated.View>
        )}
        <Text variant="caption" tone="accent" style={{ fontWeight: '600' }}>
          {refreshing ? 'Actualizando…' : armed ? 'Suelta para actualizar' : 'Desliza para actualizar'}
        </Text>
      </View>
    </Animated.View>
  );
}
