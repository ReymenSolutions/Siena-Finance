import * as LocalAuthentication from 'expo-local-authentication';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { lockTimeoutMs } from '../data/prefs';
import { useSession } from '../data/session';
import type { IconName } from '../ui/Icon';
import { Icon } from '../ui/Icon';
import { Button, Text } from '../ui/primitives';
import { SienaLogo } from '../ui/Logo';
import { SienaLoader } from '../ui/SienaLoader';
import { space, usePalette } from '../ui/theme';
import { diag } from './diag';
import { webAuthenticate, webLockSupported } from './web-lock';

/** How long the SIENA loader shows after a successful unlock. */
const ENTER_MS = 900;

export interface LockMethod {
  readonly kind: 'face' | 'fingerprint' | 'code' | 'none';
  /** "Face ID", "Touch ID", "huella", "código del teléfono". */
  readonly label: string;
  readonly icon: IconName;
}

const NONE: LockMethod = { kind: 'none', label: '', icon: 'lock' };
const CODE: LockMethod = { kind: 'code', label: 'código del teléfono', icon: 'lock' };

/** The strongest way this device can unlock Siena, or `none` (web, or a phone without a passcode). */
export async function lockMethod(): Promise<LockMethod> {
  if (Platform.OS === 'web') return (await webLockSupported()) ? { kind: 'face', label: 'Face ID, huella o Windows Hello', icon: 'face' } : NONE;
  try {
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    if (level === LocalAuthentication.SecurityLevel.NONE) return NONE;
    if (level === LocalAuthentication.SecurityLevel.SECRET) return CODE;
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
      return { kind: 'face', label: Platform.OS === 'ios' ? 'Face ID' : 'tu rostro', icon: 'face' };
    }
    if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
      return { kind: 'fingerprint', label: Platform.OS === 'ios' ? 'Touch ID' : 'tu huella', icon: 'fingerprint' };
    }
    return CODE;
  } catch {
    return NONE;
  }
}

export async function lockAvailable(): Promise<boolean> {
  return (await lockMethod()).kind !== 'none';
}

export type AuthResult = { ok: true } | { ok: false; message: string | null };

/**
 * `biometric` asks only for Face ID / Touch ID / huella; `device` lets the OS
 * fall back to the phone's passcode. Where biometrics are unavailable (e.g.
 * Face ID inside Expo Go) the biometric attempt falls back to the passcode.
 */
export async function authenticate(mode: 'biometric' | 'device' = 'device'): Promise<AuthResult> {
  if (Platform.OS === 'web') return webAuthenticate();
  const biometricOnly = mode === 'biometric';
  let result = await LocalAuthentication.authenticateAsync({
    promptMessage: 'Inicia sesión en Siena',
    cancelLabel: 'Cancelar',
    fallbackLabel: biometricOnly ? '' : 'Usar código',
    disableDeviceFallback: biometricOnly,
  });
  if (!result.success && biometricOnly && ['not_available', 'not_enrolled', 'lockout', 'user_fallback'].includes(result.error)) {
    result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Inicia sesión en Siena', cancelLabel: 'Cancelar', fallbackLabel: 'Usar código' });
  }
  if (result.success) return { ok: true };
  const silent = ['user_cancel', 'system_cancel', 'app_cancel'].includes(result.error);
  return { ok: false, message: silent ? null : result.error === 'lockout' ? 'Demasiados intentos. Usa el código del teléfono.' : 'No pudimos verificar tu identidad. Intenta de nuevo.' };
}

type LockState = 'locked' | 'entering' | 'open';

/**
 * Web: the sign-in page (email and password) leaves a short-lived mark just
 * before opening the app. Read once per page load: the device lock is not
 * asked right after a sign-in, only the next times (session already open).
 */
const JUST_SIGNED_IN = (() => {
  if (Platform.OS !== 'web' || typeof sessionStorage === 'undefined') return false;
  try {
    const at = Number(sessionStorage.getItem('siena.justSignedIn'));
    sessionStorage.removeItem('siena.justSignedIn');
    return Number.isFinite(at) && at > 0 && Date.now() - at < 2 * 60_000;
  } catch {
    return false;
  }
})();

/**
 * Login screen (spec §54): Siena opens on a greeting and asks for Face ID /
 * Touch ID / huella or the phone's passcode; after unlocking, the SIENA loader
 * plays while the ledger appears. While locked, and while the app is in the
 * background, balances are never rendered (spec §53).
 *
 * The login, the loader and the privacy cover are drawn *over* the app, never
 * instead of it: the navigation stack stays mounted, so coming back from
 * Atajos (or any app) lands on the same screen, with the same form state.
 * Face ID is asked again only after `prefs.lockTimeout` in the background.
 */
export function LockGate({ children }: { children: ReactNode }) {
  const { prefs, user } = useSession();
  const enabled = prefs.lockEnabled;
  const relockAfter = lockTimeoutMs(prefs.lockTimeout);
  // Just signed in with email and password: that already proved who you are, so it opens
  // without Face ID this time (it is still asked after the usual time in the background).
  const [state, setState] = useState<LockState>(enabled && !JUST_SIGNED_IN ? 'locked' : 'open');
  // Nothing financial is rendered (not even under the lock screen) until the first unlock.
  const [everOpened, setEverOpened] = useState(!enabled || JUST_SIGNED_IN);
  const [covered, setCovered] = useState(false);
  const [method, setMethod] = useState<LockMethod>(NONE);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const backgroundedAt = useRef<number | null>(null);
  const enterTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const authenticating = useRef(false);

  const unlock = useCallback(async (mode: 'biometric' | 'device') => {
    if (authenticating.current) return;
    authenticating.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const result = await authenticate(mode);
      diag(result.ok ? 'desbloqueo correcto' : 'desbloqueo cancelado o fallido');
      if (result.ok) {
        setEverOpened(true);
        setState('entering');
        enterTimer.current = setTimeout(() => {
          diag('mostrando la app');
          setState('open');
        }, ENTER_MS);
      } else {
        setMessage(result.message);
      }
    } finally {
      authenticating.current = false;
      setBusy(false);
    }
  }, []);

  // Ask right away, like any banking app; the prompt is the OS sheet and
  // state only changes after it resolves.
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void lockMethod().then((m) => {
      if (cancelled) return;
      setMethod(m);
      if (state === 'locked') void unlock(m.kind === 'code' ? 'device' : 'biometric');
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => () => void (enterTimer.current && clearTimeout(enterTimer.current)), []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        setCovered(false);
        const away = backgroundedAt.current;
        backgroundedAt.current = null;
        if (enabled && away !== null && relockAfter !== null && Date.now() - away >= relockAfter) {
          setState('locked');
          void unlock(method.kind === 'code' ? 'device' : 'biometric');
        }
        return;
      }
      // «inactive» (app switcher, Control Center, the Face ID sheet itself)
      // only covers the screen; the relock clock starts in the background.
      setCovered(prefs.privacy !== 'normal' || enabled);
      if (next === 'background') backgroundedAt.current ??= Date.now();
    });
    return () => sub.remove();
  }, [enabled, relockAfter, prefs.privacy, unlock, method.kind]);

  const locked = enabled && state !== 'open';
  return (
    <View style={{ flex: 1 }}>
      {/* Hidden from screen readers and touches while something covers it. */}
      <View style={{ flex: 1 }} importantForAccessibility={locked || covered ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={locked || covered} pointerEvents={locked || covered ? 'none' : 'auto'}>
        {everOpened || !enabled ? children : null}
      </View>
      {locked && state === 'entering' ? (
        <View style={StyleSheet.absoluteFill}>
          <SienaLoader label="Entrando a Siena" />
        </View>
      ) : null}
      {locked && state === 'locked' ? (
        <View style={StyleSheet.absoluteFill}>
          <LoginScreen name={user?.displayName ?? null} method={method} busy={busy} message={message} onUnlock={unlock} />
        </View>
      ) : null}
      {covered ? (
        <View style={StyleSheet.absoluteFill}>
          <PrivacyCover />
        </View>
      ) : null}
    </View>
  );
}

function LoginScreen({
  name,
  method,
  busy,
  message,
  onUnlock,
}: {
  name: string | null;
  method: LockMethod;
  busy: boolean;
  message: string | null;
  onUnlock: (mode: 'biometric' | 'device') => Promise<void>;
}) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const biometric = method.kind === 'face' || method.kind === 'fingerprint';
  const greeting = name && name !== 'Yo' ? `Hola, ${name}` : 'Hola';
  return (
    <View style={{ flex: 1, backgroundColor: p.bg, paddingHorizontal: space.xl, paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl }}>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <SienaLogo variant="main" size={56} />
        <Text variant="caption" tone="accent" style={{ letterSpacing: 3, fontWeight: '800', textAlign: 'center' }}>SIENA</Text>
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md }}>
        <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: p.surface2, alignItems: 'center', justifyContent: 'center', marginBottom: space.md }}>
          <Icon name={method.icon === 'lock' ? 'face' : method.icon} size={40} color={p.accentInk} />
        </View>
        <Text variant="display" style={{ textAlign: 'center' }} accessibilityRole="header">{greeting}</Text>
        <Text tone="muted" style={{ textAlign: 'center' }}>Inicia sesión</Text>
      </View>
      <View style={{ gap: space.md }}>
        {message ? <Text tone="warning" style={{ textAlign: 'center' }}>{message}</Text> : null}
        <Button
          label={biometric ? `Iniciar con ${method.label}` : 'Iniciar con código del teléfono'}
          icon={biometric ? method.icon : 'lock'}
          busy={busy}
          onPress={() => void onUnlock(biometric ? 'biometric' : 'device')}
        />
        {biometric && Platform.OS !== 'web' ? <Button kind="secondary" label="Usar código del teléfono" disabled={busy} onPress={() => void onUnlock('device')} /> : null}
      </View>
    </View>
  );
}

/** What the app switcher shows: brand only, never balances. */
function PrivacyCover() {
  const p = usePalette();
  return (
    <View style={{ flex: 1, backgroundColor: p.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: 22, fontWeight: '800', letterSpacing: 3, color: p.text }}>SIENA</Text>
    </View>
  );
}
