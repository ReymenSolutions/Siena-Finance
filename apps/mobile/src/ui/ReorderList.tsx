import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, View } from 'react-native';
import { Icon } from './Icon';
import { Divider } from './primitives';
import { usePalette } from './theme';

interface DragHandlers {
  onStart: () => void;
  onDrag: (dy: number) => void;
  onEnd: (dy: number | null) => void;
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
    <View {...responder.panHandlers} accessibilityLabel={`Arrastrar ${label} para reordenar`} style={{ paddingHorizontal: 6, paddingVertical: 14, cursor: 'grab' } as never}>
      <Icon name="grip" size={20} color={active ? p.accentInk : p.textMuted} />
    </View>
  );
}

/**
 * Rows you reorder by dragging the ≡ handle. Built on the core responder
 * system, like the swipe gestures, so it works the same on iOS, Android and
 * web. Rows have a fixed height so the drop position is exact; `onMove(from,
 * to)` commits the new order on release.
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
  const [dragging, setDragging] = useState<{ index: number; target: number } | null>(null);
  const [dy] = useState(() => new Animated.Value(0));
  const targetFor = (index: number, d: number) => Math.max(0, Math.min(items.length - 1, index + Math.round(d / rowHeight)));

  return (
    <View>
      {items.map((item, i) => {
        const isDragged = dragging?.index === i;
        // Rows between the dragged one and its target slide over to make room.
        let shift = 0;
        if (dragging && !isDragged) {
          if (dragging.index < i && i <= dragging.target) shift = -rowHeight;
          if (dragging.target <= i && i < dragging.index) shift = rowHeight;
        }
        return (
          <Animated.View
            key={keyOf(item)}
            style={{
              height: rowHeight,
              zIndex: isDragged ? 10 : 0,
              transform: [{ translateY: isDragged ? dy : shift }],
              backgroundColor: isDragged ? p.surface2 : 'transparent',
              borderRadius: isDragged ? 12 : 0,
            }}
          >
            {i > 0 && !isDragged ? <Divider /> : null}
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Handle
                label={labelOf(item)}
                active={isDragged}
                handlers={{
                  onStart: () => {
                    dy.setValue(0);
                    setDragging({ index: i, target: i });
                  },
                  onDrag: (d) => {
                    dy.setValue(d);
                    const target = targetFor(i, d);
                    setDragging((cur) => (cur && cur.target !== target ? { ...cur, target } : cur));
                  },
                  onEnd: (d) => {
                    setDragging(null);
                    dy.setValue(0);
                    if (d !== null && targetFor(i, d) !== i) onMove(i, targetFor(i, d));
                  },
                }}
              />
              <View style={{ flex: 1 }}>{renderRow(item)}</View>
            </View>
          </Animated.View>
        );
      })}
    </View>
  );
}
