import type { ReactNode } from 'react';
import { useState } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { cardShadow, cardSurface, glass, heroGradient, heroInk, heroShadow, panelShadow, premiumRadius } from './premium';
import { space, usePalette } from './theme';

/**
 * The hero card: Siena gradient (lime → mint → teal), a soft glass sheen on
 * top, a curved highlight in the upper right, a light edge and a controlled
 * glow. Drawn with SVG so it works the same in Expo Go, iOS, Android and web.
 */
export function HeroSurface({
  children,
  onPress,
  accessibilityLabel,
  style,
}: {
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const p = usePalette();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const { w, h } = size;
  const body = (
    <>
      <View style={[StyleSheet.absoluteFill, { borderRadius: premiumRadius.hero, overflow: 'hidden' }]} pointerEvents="none">
        {w > 0 ? (
          <Svg width={w} height={h}>
            <Defs>
              <LinearGradient id="sienaHero" x1="0" y1="0" x2="1" y2="0.55">
                {heroGradient.map((s) => (
                  <Stop key={s.offset} offset={s.offset} stopColor={s.color} />
                ))}
              </LinearGradient>
              <LinearGradient id="sienaSheen" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.3} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
              </LinearGradient>
              <LinearGradient id="sienaCurve" x1="0.2" y1="0" x2="0.9" y2="1">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.5} />
                <Stop offset="0.55" stopColor="#FFFFFF" stopOpacity={0.14} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
              </LinearGradient>
              <LinearGradient id="sienaDepth" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0.55" stopColor="#0B3B33" stopOpacity={0} />
                <Stop offset="1" stopColor="#0B3B33" stopOpacity={0.1} />
              </LinearGradient>
            </Defs>
            <Rect x={0} y={0} width={w} height={h} fill="url(#sienaHero)" />
            {/* Glass: brighter top fading down, a touch of depth at the bottom. */}
            <Rect x={0} y={0} width={w} height={h * 0.5} fill="url(#sienaSheen)" />
            <Rect x={0} y={0} width={w} height={h} fill="url(#sienaDepth)" />
            {/* Curved highlight, upper right. */}
            <Path d={`M${w * 0.6},0 C${w * 0.7},${h * 0.22} ${w * 0.82},${h * 0.3} ${w},${h * 0.36} L${w},0 Z`} fill="url(#sienaCurve)" />
            <Path d={`M${w * 0.6},0 C${w * 0.7},${h * 0.22} ${w * 0.82},${h * 0.3} ${w},${h * 0.36}`} stroke="#FFFFFF" strokeOpacity={0.45} strokeWidth={1} fill="none" />
          </Svg>
        ) : null}
      </View>
      {children}
    </>
  );
  const base: ViewStyle = {
    borderRadius: premiumRadius.hero,
    borderWidth: 1,
    borderColor: glass.edge,
    padding: space.lg + 2,
    gap: space.md,
    backgroundColor: heroGradient[2].color,
    ...heroShadow(p),
  };
  const onLayout = (e: { nativeEvent: { layout: { width: number; height: number } } }) =>
    setSize({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) });
  if (!onPress) {
    return (
      <View style={[base, style]} onLayout={onLayout}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onLayout={onLayout}
      style={({ pressed }) => [base, style, pressed && { opacity: 0.94, transform: [{ scale: 0.992 }] }]}
    >
      {body}
    </Pressable>
  );
}

/** Frosted panel inside the hero: translucent white, light edge, inner highlight. */
export function GlassPanel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View
      style={[
        { flex: 1, borderRadius: premiumRadius.panel, backgroundColor: glass.fill, borderWidth: 1, borderColor: glass.border, padding: space.md, gap: 4, overflow: 'hidden' },
        panelShadow,
        style,
      ]}
    >
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
        <Defs>
          <LinearGradient id="sienaPanel" x1="0" y1="0" x2="0.4" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.34} />
            <Stop offset="0.6" stopColor="#FFFFFF" stopOpacity={0.04} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#sienaPanel)" />
      </Svg>
      {children}
    </View>
  );
}

/** Progress bar integrated into the hero: soft track, deep green → charcoal fill. */
export function HeroProgress({ value, label }: { value: number; label: string }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(v * 100) }}
      style={{ height: 8, borderRadius: 4, backgroundColor: heroInk.track, overflow: 'hidden', boxShadow: 'inset 0 1px 1px 0 rgba(21,25,27,0.10)' }}
    >
      {v > 0 ? (
        <View style={{ width: `${Math.max(3, v * 100)}%`, height: 8, borderRadius: 4, overflow: 'hidden' }}>
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id="sienaFill" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={heroInk.fill[0]} />
                <Stop offset="1" stopColor={heroInk.fill[1]} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#sienaFill)" />
          </Svg>
        </View>
      ) : null}
    </View>
  );
}

/** Secondary premium card: subtle vertical sheen, hairline edge and soft depth. */
export function PremiumCard({
  children,
  onPress,
  accessibilityLabel,
  style,
}: {
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const p = usePalette();
  const [top, bottom] = cardSurface(p);
  const base: ViewStyle = {
    borderRadius: premiumRadius.card,
    padding: space.lg + 2,
    gap: space.sm,
    borderWidth: 1,
    borderColor: p.scheme === 'dark' ? 'rgba(255,255,255,0.07)' : p.border,
    backgroundColor: bottom,
    overflow: 'hidden',
    ...cardShadow(p),
  };
  const sheen = (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
      <Defs>
        <LinearGradient id="sienaCard" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={top} />
          <Stop offset="1" stopColor={bottom} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#sienaCard)" />
    </Svg>
  );
  if (!onPress) {
    return (
      <View style={[base, style]}>
        {sheen}
        {children}
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => [base, style, pressed && { opacity: 0.9 }]}>
      {sheen}
      {children}
    </Pressable>
  );
}
