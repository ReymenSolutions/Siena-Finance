import { useEffect, useRef, useState } from 'react';
import { Animated, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../ui/primitives';
import { usePalette } from '../ui/theme';

/** Whether the browser says there is a connection (always true off the web). */
export function isOnline(): boolean {
  return Platform.OS !== 'web' || typeof navigator === 'undefined' || navigator.onLine !== false;
}

/**
 * «Sin conexión» on every screen while the phone is offline (web/PWA), and a
 * short «Conexión recuperada» when it comes back. Everything keeps working with
 * the data saved on this device; changes are sent when the connection returns.
 */
export function OfflineBar() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const [online, setOnline] = useState(isOnline);
  const [back, setBack] = useState(false);
  const [opacity] = useState(() => new Animated.Value(online ? 0 : 1));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const offline = () => {
      if (timer.current) clearTimeout(timer.current);
      setBack(false);
      setOnline(false);
    };
    const restored = () => {
      setOnline(true);
      setBack(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setBack(false), 2500);
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', restored);
    return () => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', restored);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const visible = !online || back;
  useEffect(() => {
    Animated.timing(opacity, { toValue: visible ? 1 : 0, duration: 200, useNativeDriver: false }).start();
  }, [visible, opacity]);

  if (Platform.OS !== 'web') return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={{ position: 'absolute', top: insets.top + 6, left: 0, right: 0, alignItems: 'center', opacity, zIndex: 1000 }}
    >
      {visible ? (
        <View
          accessibilityRole="alert"
          style={{ backgroundColor: online ? p.accent : p.warning, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, flexDirection: 'row', gap: 8, alignItems: 'center' }}
        >
          <Text variant="caption" style={{ color: online ? p.accentText : p.scheme === 'dark' ? '#1D2022' : '#FFFFFF', fontWeight: '600' }}>
            {online ? 'Conexión recuperada' : 'Sin conexión · Se muestran tus datos guardados'}
          </Text>
        </View>
      ) : null}
    </Animated.View>
  );
}
