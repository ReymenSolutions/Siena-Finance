import * as LocalAuthentication from 'expo-local-authentication';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import { useSession } from '../data/session';
import { Icon } from '../ui/Icon';
import { Button, Text } from '../ui/primitives';
import { space, usePalette } from '../ui/theme';

const RELOCK_AFTER_MS = 30_000;

export async function biometricsAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}

export async function authenticate(): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: 'Desbloquear Siena',
    cancelLabel: 'Cancelar',
    fallbackLabel: 'Usar código',
  });
  return result.success;
}

/**
 * Face ID / Touch ID / Android biometrics lock (spec §54). While locked (and
 * while the app is in the background) the content is replaced by a neutral
 * screen so balances never show in the app switcher (spec §53).
 */
export function LockGate({ children }: { children: ReactNode }) {
  const { prefs } = useSession();
  const p = usePalette();
  const enabled = prefs.lockEnabled && Platform.OS !== 'web';
  const [locked, setLocked] = useState(enabled);
  const [covered, setCovered] = useState(false);
  const backgroundedAt = useRef<number | null>(null);

  const unlock = useCallback(async () => {
    if (await authenticate()) setLocked(false);
  }, []);

  // Ask for Face ID / huella as soon as the lock turns on. The prompt is an
  // external system (the OS sheet); state only changes after it resolves.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (enabled && locked) void unlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setCovered(false);
        if (enabled && backgroundedAt.current !== null && Date.now() - backgroundedAt.current > RELOCK_AFTER_MS) {
          setLocked(true);
          void unlock();
        }
        backgroundedAt.current = null;
      } else {
        setCovered(prefs.privacy !== 'normal' || enabled);
        backgroundedAt.current ??= Date.now();
      }
    });
    return () => sub.remove();
  }, [enabled, prefs.privacy, unlock]);

  if ((enabled && locked) || covered) {
    return (
      <View style={{ flex: 1, backgroundColor: p.bg, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl }}>
        <Icon name="lock" size={40} color={p.accentInk} />
        <Text variant="title">Siena</Text>
        {locked && enabled ? <Button label="Desbloquear" icon="lock" onPress={unlock} style={{ alignSelf: 'stretch' }} /> : null}
      </View>
    );
  }
  return <>{children}</>;
}
