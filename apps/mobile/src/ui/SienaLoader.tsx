import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, View } from 'react-native';
import { SienaLogo } from './Logo';
import { Text } from './primitives';
import { usePalette } from './theme';

const SIZE = 124;
const STROKE = 2.5;

/**
 * Brand loader: the main Siena logo inside a ring with an accent arc that
 * sweeps around it. Shown while the ledger opens and right after unlocking.
 * Respects "reduce motion": the arc stays still.
 */
export function SienaLoader({ label = 'Cargando Siena' }: { label?: string }) {
  const p = usePalette();
  const [spin] = useState(() => new Animated.Value(0));
  const [appear] = useState(() => new Animated.Value(0));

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
        <SienaLogo variant="main" size={72} />
      </Animated.View>
      <Animated.View style={{ opacity: appear, marginTop: 18 }}>
        <Text style={{ fontSize: 18, fontWeight: '800', letterSpacing: 4, color: p.text }}>SIENA</Text>
      </Animated.View>
    </View>
  );
}
