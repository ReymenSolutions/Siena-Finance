import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, View } from 'react-native';
import { Text } from './primitives';
import { usePalette } from './theme';

const THRESHOLD = 96;

/**
 * Horizontal swipe actions (spec §112) built on the core responder system, so
 * it works the same on iOS, Android and web without extra native modules.
 * Swipe left → destructive action (callers must offer Undo); swipe right →
 * secondary action. Vertical scrolling is never captured.
 */
export function Swipeable({
  children,
  onSwipeLeft,
  onSwipeRight,
  leftLabel = 'Eliminar',
  rightLabel = 'Editar',
}: {
  children: ReactNode;
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  leftLabel?: string;
  rightLabel?: string;
}) {
  const p = usePalette();
  const [x] = useState(() => new Animated.Value(0));
  // The responder is created once; it reads the latest handlers through a ref
  // so a recycled row never acts on the movement it showed before.
  const handlers = useRef({ onSwipeLeft, onSwipeRight });
  useEffect(() => {
    handlers.current = { onSwipeLeft, onSwipeRight };
  });
  // `handlers` is read only inside the gesture callbacks, never during render;
  // the compiler cannot see through PanResponder.create.
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => {
        const { onSwipeLeft, onSwipeRight } = handlers.current;
        const dx = (g.dx < 0 && !onSwipeLeft) || (g.dx > 0 && !onSwipeRight) ? 0 : g.dx;
        x.setValue(Math.max(-160, Math.min(160, dx)));
      },
      onPanResponderRelease: (_e, g) => {
        const { onSwipeLeft, onSwipeRight } = handlers.current;
        if (g.dx <= -THRESHOLD && onSwipeLeft) {
          Animated.timing(x, { toValue: -480, duration: 160, useNativeDriver: false }).start(() => {
            onSwipeLeft();
            x.setValue(0);
          });
        } else if (g.dx >= THRESHOLD && onSwipeRight) {
          Animated.spring(x, { toValue: 0, useNativeDriver: false }).start();
          onSwipeRight();
        } else {
          Animated.spring(x, { toValue: 0, useNativeDriver: false }).start();
        }
      },
      onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: false }).start(),
    }),
  );

  const leftOpacity = x.interpolate({ inputRange: [-THRESHOLD, -16, 0], outputRange: [1, 0.3, 0], extrapolate: 'clamp' });
  const rightOpacity = x.interpolate({ inputRange: [0, 16, THRESHOLD], outputRange: [0, 0.3, 1], extrapolate: 'clamp' });

  return (
    <View style={{ overflow: 'hidden' }}>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', inset: 0, backgroundColor: p.negative, opacity: leftOpacity, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 20 }}>
        <Text variant="label" style={{ color: '#FFFFFF' }}>{leftLabel}</Text>
      </Animated.View>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', inset: 0, backgroundColor: p.accent, opacity: rightOpacity, justifyContent: 'center', paddingLeft: 20 }}>
        <Text variant="label" style={{ color: p.accentText }}>{rightLabel}</Text>
      </Animated.View>
      <Animated.View {...responder.panHandlers} style={{ transform: [{ translateX: x }], backgroundColor: p.surface }}>
        {children}
      </Animated.View>
    </View>
  );
}
