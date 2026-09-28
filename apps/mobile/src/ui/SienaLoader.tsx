import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, View } from 'react-native';
import { diag } from '../features/diag';
import { Text } from './primitives';
import { usePalette } from './theme';

const SIZE = 124;
/** After this long, say so and offer a way out instead of spinning forever. */
const SLOW_MS = 20_000;
const STROKE = 2.5;

/**
 * Brand loader: the SIENA wordmark inside a ring with an accent arc that
 * sweeps around it. Shown while the ledger opens and right after unlocking.
 * Respects "reduce motion": the arc stays still.
 */
export function SienaLoader({ label = 'Cargando Siena' }: { label?: string }) {
  const p = usePalette();
  const [spin] = useState(() => new Animated.Value(0));
  const [appear] = useState(() => new Animated.Value(0));
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      diag('tardando más de lo normal', label);
      setSlow(true);
    }, SLOW_MS);
    return () => clearTimeout(t);
  }, [label]);

  useEffect(() => {
    const native = Platform.OS !== 'web';
    Animated.timing(appear, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.cubic), useNativeDriver: native }));
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!cancelled && !reduce) loop.start();
    });
    return () => {
      cancelled = true;
      loop.stop();
    };
  }, [spin, appear]);

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const scale = appear.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] });
  const ring = { position: 'absolute' as const, width: SIZE, height: SIZE, borderRadius: SIZE / 2, borderWidth: STROKE };

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={{ flex: 1, backgroundColor: p.bg, alignItems: 'center', justifyContent: 'center' }}
    >
      <Animated.View style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center', opacity: appear, transform: [{ scale }] }}>
        <View style={{ ...ring, borderColor: p.border, backgroundColor: p.surface }} />
        <Animated.View
          style={{
            ...ring,
            borderColor: 'transparent',
            // A bright quarter with a soft tail, like a comet around the ring.
            borderBottomColor: p.accent,
            borderLeftColor: p.accentSoft,
            transform: [{ rotate }, { rotate: '-45deg' }],
          }}
        />
        <Text style={{ fontSize: 22, fontWeight: '800', letterSpacing: 3, color: p.text }}>SIENA</Text>
      </Animated.View>
      <Text style={{ marginTop: 20, color: p.textMuted }}>{label}…</Text>
      {slow ? (
        <View style={{ marginTop: 24, paddingHorizontal: 32, alignItems: 'center', gap: 14 }}>
          <Text style={{ color: p.textMuted, textAlign: 'center' }}>Esto está tardando más de lo normal.</Text>
          {Platform.OS === 'web' ? (
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Pressable accessibilityRole="button" onPress={() => window.location.reload()} style={{ paddingVertical: 10, paddingHorizontal: 18, borderRadius: 12, backgroundColor: p.accent }}>
                <Text style={{ fontWeight: '700', color: p.accentText }}>Reintentar</Text>
              </Pressable>
              <Pressable accessibilityRole="link" onPress={() => window.location.assign('/diag.html')} style={{ paddingVertical: 10, paddingHorizontal: 18, borderRadius: 12, borderWidth: 1, borderColor: p.border }}>
                <Text style={{ fontWeight: '700', color: p.text }}>Ver diagnóstico</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
