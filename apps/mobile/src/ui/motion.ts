import type { ViewStyle } from 'react-native';

/**
 * Smooth press feedback: the element eases to a slightly smaller, fainter state instead of snapping.
 * Spread it into a Pressable's style (`pressed` from its style callback).
 */
export function pressMotion(pressed: boolean, { scale = 0.97, opacity = 1 }: { scale?: number; opacity?: number } = {}): ViewStyle {
  return {
    opacity: pressed ? opacity : 1,
    transform: [{ scale: pressed ? scale : 1 }],
    transitionProperty: ['opacity', 'transform', 'backgroundColor'],
    transitionDuration: '140ms',
    transitionTimingFunction: 'ease-out',
  } as ViewStyle;
}

/** The ease of everything that moves: out-cubic, ~280 ms. */
export const MOTION_MS = 280;
