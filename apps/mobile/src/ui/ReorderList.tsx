import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, View } from 'react-native';
import { Icon } from './Icon';
import { Divider, useScrollLock } from './primitives';
import { usePalette } from './theme';

interface DragHandlers {
  onStart: () => void;
  onDrag: (dy: number) => void;
  onEnd: (dy: number | null) => void;
}

/** A light tap you feel: native haptics, or the vibration API where the browser has one (Android). */
function tick(kind: 'lift' | 'step' | 'drop') {
  if (Platform.OS === 'web') {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(kind === 'step' ? 8 : 15);
    return;
  }
  if (kind === 'step') void Haptics.selectionAsync();
  else void Haptics.impactAsync(kind === 'lift' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
}

/** The ≡ handle: press and drag, no waiting. The responder is created once and reads the latest handlers. */
function Handle({ label, active, handlers }: { label: string; active: boolean; handlers: DragHandlers }) {
  const p = usePalette();
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });
  // `ref` is read only inside the gesture callbacks, never during render (as in Swipeable).
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => ref.current.onStart(),
      onPanResponderMove: (_, g) => ref.current.onDrag(g.dy),
      onPanResponderRelease: (_, g) => ref.current.onEnd(g.dy),
      onPanResponderTerminate: () => ref.current.onEnd(null),
    }),
  );
  return (
    <View
      {...responder.panHandlers}
      accessibilityLabel={`Arrastrar ${label} para reordenar`}
      // touchAction: the browser must not start scrolling the page when the finger lands on ≡.
      style={{ paddingHorizontal: 6, paddingVertical: 14, cursor: active ? 'grabbing' : 'grab', touchAction: 'none', userSelect: 'none' } as never}
    >
      <Icon name="grip" size={20} color={active ? p.accentInk : p.textMuted} />
    </View>
  );
}

/**
 * One row. The dragged one follows the finger (`drag`); the others glide by
 * `offset` to make room, and snap back without animating once the new order
 * is committed (they already sit in their new place).
 */
function Slot({ offset, drag, animate, lifted, children, height }: { offset: number; drag: Animated.Value | null; animate: boolean; lifted: boolean; children: ReactNode; height: number }) {
  const p = usePalette();
  const [y] = useState(() => new Animated.Value(offset));
  useEffect(() => {
    if (animate) Animated.timing(y, { toValue: offset, duration: 160, useNativeDriver: Platform.OS !== 'web' }).start();
    else y.setValue(offset);
  }, [offset, animate, y]);
  return (
    <Animated.View
      style={[
        { height, zIndex: lifted ? 10 : 0, transform: [{ translateY: drag ?? y }, { scale: lifted ? 1.03 : 1 }] },
        lifted
          ? {
              backgroundColor: p.surface2,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: p.accentInk,
              shadowColor: '#000',
              shadowOpacity: 0.25,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 6 },
              elevation: 8,
            }
          : null,
      ]}
    >
      {children}
    </Animated.View>
  );
}

/**
 * Rows you reorder by dragging the ≡ handle. Built on the core responder
 * system, like the swipe gestures, so it works the same on iOS, Android and
 * web. While dragging the page does not scroll, the row lifts, a highlighted
 * slot shows where it will land, the other rows glide out of the way and each
 * new position is felt as a tick. Rows have a fixed height so the drop
 * position is exact; `onMove(from, to)` commits the new order on release.
 */
export function ReorderList<T>({
  items,
  keyOf,
  labelOf,
  renderRow,
  onMove,
  rowHeight = 56,
}: {
  items: readonly T[];
  keyOf: (item: T) => string;
  labelOf: (item: T) => string;
  renderRow: (item: T) => ReactNode;
  onMove: (from: number, to: number) => void;
  rowHeight?: number;
}) {
  const p = usePalette();
  const lockScroll = useScrollLock();
  const [dragging, setDragging] = useState<{ index: number; target: number } | null>(null);
  const [dy] = useState(() => new Animated.Value(0));
  const targetRef = useRef(-1);
  const targetFor = (index: number, d: number) => Math.max(0, Math.min(items.length - 1, index + Math.round(d / rowHeight)));

  return (
    <View style={{ position: 'relative' }}>
      {dragging ? (
        // Where the row will land.
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: dragging.target * rowHeight + 3,
            height: rowHeight - 6,
            borderRadius: 12,
            borderWidth: 1.5,
            borderStyle: 'dashed',
            borderColor: p.accentInk,
            backgroundColor: p.accentSoft,
            opacity: 0.55,
          }}
        />
      ) : null}
      {items.map((item, i) => {
        const isDragged = dragging?.index === i;
        // Rows between the dragged one and its target slide over to make room.
        let shift = 0;
        if (dragging && !isDragged) {
          if (dragging.index < i && i <= dragging.target) shift = -rowHeight;
          if (dragging.target <= i && i < dragging.index) shift = rowHeight;
        }
        const handle = (
          <Handle
            label={labelOf(item)}
            active={isDragged}
            handlers={{
              onStart: () => {
                dy.setValue(0);
                lockScroll(true);
                targetRef.current = i;
                tick('lift');
                setDragging({ index: i, target: i });
              },
              onDrag: (d) => {
                dy.setValue(d);
                const target = targetFor(i, d);
                if (target === targetRef.current) return;
                targetRef.current = target;
                tick('step');
                setDragging({ index: i, target });
              },
              onEnd: (d) => {
                setDragging(null);
                dy.setValue(0);
                lockScroll(false);
                if (d !== null && targetFor(i, d) !== i) {
                  tick('drop');
                  onMove(i, targetFor(i, d));
                }
              },
            }}
          />
        );
        return (
          <Slot key={keyOf(item)} offset={shift} drag={isDragged ? dy : null} animate={dragging !== null} lifted={isDragged} height={rowHeight}>
            {i > 0 && !dragging ? <Divider /> : null}
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {handle}
              <View style={{ flex: 1 }}>{renderRow(item)}</View>
            </View>
          </Slot>
        );
      })}
    </View>
  );
}
