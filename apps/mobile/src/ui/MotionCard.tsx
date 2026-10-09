import { useFocusEffect, usePathname } from 'expo-router';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { registerExit } from '../features/navigation';

/**
 * Screen transitions on the web, done with CSS (the browser's compositor), not with JavaScript frame by frame:
 * a screen slides in over the previous one and slides out again when going back, starting at the very tap
 * (the screen leaves first and the navigation follows), so it never feels late or choppy. Tabs just fade.
 * Phones with a heavy screen behind used to drop frames when React drove every frame of the animation.
 */
const ENTER_MS = 300;
const EXIT_MS = 220;
const EASE = 'cubic-bezier(0.22, 0.8, 0.26, 1)';

/** Screens opened as a modal rise from the bottom. */
const MODALS = ['/expense/new', '/income/new', '/transfer/new', '/quick', '/gasto-rapido', '/ingreso-rapido', '/investment/buy', '/investment/sell', '/investment/dividend', '/frequent', '/frequent-edit'];

let injected = false;
function injectCss(): void {
  if (injected || typeof document === 'undefined') return;
  injected = true;
  const style = document.createElement('style');
  style.textContent = `
@keyframes siena-push { from { transform: translate3d(100%, 0, 0); } to { transform: translate3d(0, 0, 0); } }
@keyframes siena-rise { from { transform: translate3d(0, 100%, 0); } to { transform: translate3d(0, 0, 0); } }
@keyframes siena-fade { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { [data-siena-motion] { animation: none !important; transition: none !important; } }
`;
  document.head.appendChild(style);
}

/** The very first screen of a page load does not animate: it is just there. */
let booted = false;

export function MotionCard({ children, kind }: { children: ReactNode; kind: 'stack' | 'tab' }) {
  const path = usePathname();
  const modal = MODALS.some((m) => path === m || path.startsWith(`${m}/`));
  const [leaving, setLeaving] = useState(false);
  const [first] = useState(() => !booted);
  const [focusCount, setFocusCount] = useState(0);
  useEffect(() => {
    injectCss();
    const t = setTimeout(() => (booted = true), 400);
    return () => clearTimeout(t);
  }, []);
  // The screen on top answers «back» by sliding out first.
  useFocusEffect(
    useCallback(() => {
      setLeaving(false);
      if (kind === 'tab') setFocusCount((n) => n + 1);
      return registerExit(
        () =>
          new Promise<void>((resolve) => {
            setLeaving(true);
            setTimeout(resolve, EXIT_MS - 20);
          }),
      );
    }, [kind]),
  );
  if (Platform.OS !== 'web') return <View style={{ flex: 1 }}>{children}</View>;

  const animated = !first && !(kind === 'tab' && focusCount <= 1);
  const enter = kind === 'tab' ? 'siena-fade' : modal ? 'siena-rise' : 'siena-push';
  const away = modal ? 'translate3d(0, 100%, 0)' : 'translate3d(100%, 0, 0)';
  return (
    <View
      // @ts-expect-error web-only attribute used by the reduced-motion rule
      dataSet={{ sienaMotion: '1' }}
      key={kind === 'tab' ? focusCount : 'card'}
      style={
        {
          flex: 1,
          willChange: 'transform, opacity',
          ...(leaving && kind === 'stack' ? { transform: away, transitionProperty: 'transform', transitionDuration: `${EXIT_MS}ms`, transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.9, 0.6)' } : {}),
          ...(animated && !leaving ? { animationName: enter, animationDuration: `${kind === 'tab' ? 200 : ENTER_MS}ms`, animationTimingFunction: EASE, animationFillMode: 'backwards' } : {}),
        } as never
      }
    >
      {children}
    </View>
  );
}
