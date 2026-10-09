import { useFocusEffect } from 'expo-router';
import type { ReactNode, RefObject } from 'react';
import { createContext, useCallback, useContext, useRef, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView, ScrollViewProps, ViewStyle } from 'react-native';
import { ActivityIndicator, Animated, Platform, RefreshControl, View } from 'react-native';
import { usePalette } from './theme';

/**
 * «Desliza hacia abajo para actualizar», like GBM and most apps: from the top of
 * any scrolling screen, pull down and let go. What it refreshes is provided
 * once for the whole app (features/app-refresh.tsx).
 */
export const PullRefreshContext = createContext<(() => Promise<void>) | null>(null);

/** The screen on top tells the tab bar how to scroll it and refresh it (tapping «Inicio» again). */
interface ScrollHandle {
  atTop: () => boolean;
  toTop: () => void;
  refresh: () => void;
}
let activeHandle: ScrollHandle | null = null;
const register = (handle: ScrollHandle): (() => void) => {
  activeHandle = handle;
  return () => {
    if (activeHandle === handle) activeHandle = null;
  };
};

/**
 * Tapping the tab you are already on, as in Instagram: scrolled down → back to the top; already at the top → refresh
 * (the same spinner as pulling down). Returns false when there is nothing to scroll or refresh.
 */
export function tapActiveTab(): boolean {
  const handle = activeHandle;
  if (!handle) return false;
  if (handle.atTop()) handle.refresh();
  else handle.toTop();
  return true;
}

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
export function usePullToRefresh(scrollRef?: RefObject<ScrollView | null>): { wrap: (scroll: ReactNode) => ReactNode; scrollProps: Partial<ScrollViewProps> } {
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

  // While this screen is the one on top, the tab bar can scroll it to the top or refresh it.
  useFocusEffect(
    useCallback(
      () =>
        register({
          atTop: () => top.current <= 4,
          toTop: () => scrollRef?.current?.scrollTo({ y: 0, animated: true }),
          refresh: () => void run(),
        }),
      [run, scrollRef],
    ),
  );

  if (!refresh) return { wrap: (scroll) => scroll, scrollProps: {} };

  // iOS and Android apps: the system control, in the accent colour.
  if (Platform.OS !== 'web') {
    return {
      wrap: (scroll) => scroll,
      scrollProps: { scrollEventThrottle: 16, onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void (top.current = e.nativeEvent.contentOffset.y), refreshControl: <RefreshControl refreshing={refreshing} onRefresh={() => void run()} tintColor={p.accentInk} colors={[p.accentInk]} /> },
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

/** Just the spinner, riding down with the content as you pull and while it refreshes. */
function PullIndicator({ offset, color }: { offset: Animated.Value; refreshing: boolean; color: string }) {
  const opacity = offset.interpolate({ inputRange: [8, 40], outputRange: [0, 1], extrapolate: 'clamp' });
  // Rides just above the content's top edge.
  const translateY = Animated.subtract(offset, HOLD);
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      accessibilityLabel="Actualizando"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, height: HOLD, alignItems: 'center', justifyContent: 'center', opacity, transform: [{ translateY }] }}
    >
      <ActivityIndicator color={color} />
    </Animated.View>
  );
}
