import type { ReactNode, RefObject } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { kv } from '../data/kv';
import { authCall } from './shortcuts-relay';
import { Button, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

/**
 * «Conoce Siena»: a short guided tour of the home screen the first time after
 * creating an account, on whichever device it first opens (the server keeps
 * whether it was seen; accounts from before the tour never get it). Each step darkens the screen except the real element
 * it talks about. «Siguiente» / «Omitir»; it can be replayed from Más.
 */

export type TourTargetId = 'balance' | 'safe' | 'add' | 'bell' | 'privacy' | 'movements' | 'budget' | 'more';

interface Step {
  readonly target: TourTargetId;
  readonly title: string;
  readonly body: string;
}

const STEPS: readonly Step[] = [
  {
    target: 'balance',
    title: 'Tu balance disponible',
    body: 'Lo que tienes hoy en tus cuentas de liquidez, con lo que entró y salió en el mes. Tócalo para ver cómo se calcula y qué cuentas incluye.',
  },
  {
    target: 'safe',
    title: 'Seguro para gastar',
    body: 'Cuánto puedes gastar al día sin afectar tus pagos y compromisos del mes.',
  },
  {
    target: 'add',
    title: 'Registra tus movimientos',
    body: 'Gastos, transferencias, Gasto rápido, Registro por frase y Frecuentes. Ordena este menú a tu gusto con «Personalizar».',
  },
  {
    target: 'bell',
    title: 'Notificaciones',
    body: 'Avisos de tus presupuestos, pagos por vencer, compras con Apple Pay y seguridad de tu cuenta.',
  },
  {
    target: 'privacy',
    title: 'Modo privado',
    body: 'Oculta tus montos cuando alguien más vea tu pantalla.',
  },
  {
    target: 'movements',
    title: 'Movimientos',
    body: 'Todo tu historial, con búsqueda, filtros y filtros guardados.',
  },
  {
    target: 'budget',
    title: 'Presupuesto',
    body: 'Crea tus presupuestos o deja que Siena te recomiende uno según lo que ganas y gastas.',
  },
  {
    target: 'more',
    title: 'Más',
    body: 'Cuentas, deudas, inversiones, compras automáticas con Apple Pay, copias de seguridad y configuración.',
  },
];

/** How far the dim reaches around the hole (beyond any screen). */
const SPREAD = 3000;

/** This device's copy (works offline): 'pending' right after creating the account, 'done' once seen or skipped. */
const KEY = 'siena.tour.home';

type Rect = { x: number; y: number; width: number; height: number };

interface TourApi {
  register(id: TourTargetId, ref: RefObject<View | null>): () => void;
  /** Shows the tour if it is waiting (right after creating the account). */
  startIfPending(): void;
  /** Shows it again (Más → «Conoce Siena»). */
  replay(): void;
}

const TourContext = createContext<TourApi | null>(null);

export function markTourPending(): void {
  try {
    kv.setItemSync(KEY, 'pending');
  } catch {
    // Without storage the tour is simply not shown.
  }
}

function markTourDoneLocally(): void {
  try {
    kv.setItemSync(KEY, 'done');
  } catch {
    // Nothing to do.
  }
}

function markTourDone(): void {
  markTourDoneLocally();
  // Also on the account, so the person's other devices do not show it again.
  authCall('/account/tour-done', { method: 'POST' }).catch(() => undefined);
}

/**
 * Whether the account has seen the tour on any device: false for a new account that has not
 * (e.g. it first opened Siena in Safari and now in the installed app); null without a server.
 */
async function seenOnAccount(): Promise<boolean | null> {
  try {
    const me = await authCall<{ user: { tourDone?: boolean } | null }>('/me');
    return typeof me.user?.tourDone === 'boolean' ? me.user.tourDone : null;
  } catch {
    // No server, or unreachable: only this device's own flag counts.
    return null;
  }
}

/** Wraps an element the tour can point at. */
export function TourTarget({ id, children, style }: { id: TourTargetId; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const tour = useContext(TourContext);
  const ref = useRef<View>(null);
  useEffect(() => tour?.register(id, ref), [tour, id]);
  return (
    <View ref={ref} collapsable={false} style={style}>
      {children}
    </View>
  );
}

export function useTour(): TourApi | null {
  return useContext(TourContext);
}

const measure = (view: View | null): Promise<Rect | null> =>
  new Promise((resolve) => {
    if (!view) return resolve(null);
    view.measureInWindow((x, y, width, height) => resolve(width > 0 && height > 0 ? { x, y, width, height } : null));
  });

export function TourProvider({ children }: { children: ReactNode }) {
  const targets = useRef(new Map<TourTargetId, RefObject<View | null>>());
  const [steps, setSteps] = useState<readonly Step[] | null>(null);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const starting = useRef(false);

  const start = useCallback(async () => {
    if (starting.current) return;
    starting.current = true;
    try {
      // Right after creating the account the home screen can still be loading or be redrawn
      // (the first sync with the server, slower phones): wait until it is really there.
      for (let attempt = 0; attempt < 24; attempt++) {
        await new Promise((r) => setTimeout(r, attempt === 0 ? 700 : 500));
        const found: Step[] = [];
        for (const step of STEPS) if (await measure(targets.current.get(step.target)?.current ?? null)) found.push(step);
        if (found.length >= 3) {
          setIndex(0);
          setRect(null);
          setSteps(found);
          return;
        }
      }
    } finally {
      starting.current = false;
    }
  }, []);

  // Where the current step's element is, measured again while the tour is open (the screen
  // may move under it: a sync that redraws it, the keyboard, rotating the phone).
  const step = steps?.[index] ?? null;
  useEffect(() => {
    if (!step) return;
    let alive = true;
    let misses = 0;
    const update = async () => {
      const r = await measure(targets.current.get(step.target)?.current ?? null);
      if (!alive) return;
      if (r) {
        misses = 0;
        setRect((old) => (old && old.x === r.x && old.y === r.y && old.width === r.width && old.height === r.height ? old : r));
      } else if (++misses >= 6) {
        // The element is gone for good: on to the next step.
        setIndex((i) => i + 1);
      }
    };
    void update();
    const timer = setInterval(() => void update(), 400);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [step]);

  const api = useMemo<TourApi>(
    () => ({
      register: (id, ref) => {
        targets.current.set(id, ref);
        return () => {
          if (targets.current.get(id) === ref) targets.current.delete(id);
        };
      },
      startIfPending: () => {
        // Automated browser tests that do not test the tour.
        if ((globalThis as { __sienaSkipTour?: boolean }).__sienaSkipTour) return;
        let local: string | null = null;
        try {
          local = kv.getItemSync(KEY);
        } catch {
          local = null;
        }
        if (local === 'done') return;
        void seenOnAccount().then((seen) => {
          if (seen === false || (seen === null && local === 'pending')) void start();
          // Seen on another device of the same account: not here either.
          else if (seen) markTourDoneLocally();
        });
      },
      replay: () => void start(),
    }),
    [start],
  );

  const close = useCallback(() => {
    markTourDone();
    setSteps(null);
  }, []);

  // Past the last step (its element disappeared): done.
  useEffect(() => {
    if (steps && index >= steps.length) close();
  }, [steps, index, close]);

  return (
    <TourContext.Provider value={api}>
      {children}
      {steps && step && rect ? (
        <TourOverlay step={{ ...step, rect }} index={index} count={steps.length} onNext={() => (index + 1 < steps.length ? setIndex(index + 1) : close())} onSkip={close} />
      ) : null}
    </TourContext.Provider>
  );
}

function TourOverlay({ step, index, count, onNext, onSkip }: { step: Step & { rect: Rect }; index: number; count: number; onNext: () => void; onSkip: () => void }) {
  const p = usePalette();
  const { width, height } = useWindowDimensions();
  const [fade] = useState(() => new Animated.Value(0));
  useEffect(() => {
    fade.setValue(0);
    Animated.timing(fade, {
      toValue: 1,
      duration: 220,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [index, fade]);

  const pad = 6;
  const r = {
    x: step.rect.x - pad,
    y: step.rect.y - pad,
    width: step.rect.width + pad * 2,
    height: step.rect.height + pad * 2,
  };
  const dim = 'rgba(0,0,0,0.62)';
  // Small, square-ish targets (the + button, icons) get a circle; cards keep their rounded corners.
  const hole = Math.max(r.width, r.height) < 110 ? Math.min(r.width, r.height) / 2 : radius.lg + pad;
  const cardWidth = Math.min(340, width - space.lg * 2);
  // Below the element when it is in the upper half, above it otherwise.
  const below = r.y + r.height / 2 < height / 2;
  const cardLeft = Math.max(space.lg, Math.min(r.x + r.width / 2 - cardWidth / 2, width - cardWidth - space.lg));
  const last = index === count - 1;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onSkip}>
      {/* Catches taps outside the card (the screen below waits). */}
      <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} />
      {/*
        The dimmed screen with a rounded hole where the element is: one view whose very thick
        border is the dim and whose inside is the hole (circular for small round buttons).
      */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: r.x - SPREAD,
          top: r.y - SPREAD,
          width: r.width + SPREAD * 2,
          height: r.height + SPREAD * 2,
          borderWidth: SPREAD,
          borderRadius: SPREAD + hole,
          borderColor: dim,
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: r.x,
          top: r.y,
          width: r.width,
          height: r.height,
          borderRadius: hole,
          borderWidth: 2,
          borderColor: p.accent,
        }}
      />

      <Animated.View
        accessibilityViewIsModal
        accessibilityLiveRegion="polite"
        style={{
          position: 'absolute',
          left: cardLeft,
          width: cardWidth,
          ...(below ? { top: r.y + r.height + 12 } : { bottom: height - r.y + 12 }),
          opacity: fade,
          backgroundColor: p.surface,
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: p.border,
          padding: space.lg,
          gap: space.sm,
          shadowColor: '#000',
          shadowOpacity: 0.25,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 8 },
          elevation: 10,
        }}
      >
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }} accessibilityLabel={`Paso ${index + 1} de ${count}`}>
          {Array.from({ length: count }, (_, i) => (
            <View
              key={i}
              style={{
                width: i === index ? 22 : 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: i === index ? p.accent : p.border,
              }}
            />
          ))}
        </View>
        <Text variant="heading" accessibilityRole="header">
          {step.title}
        </Text>
        <Text tone="muted">{step.body}</Text>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: space.sm,
          }}
        >
          {last ? (
            <View />
          ) : (
            <Pressable accessibilityRole="button" hitSlop={10} onPress={onSkip}>
              <Text variant="label" tone="muted">
                Omitir
              </Text>
            </Pressable>
          )}
          <Button label={last ? '¡Listo!' : 'Siguiente'} onPress={onNext} />
        </View>
      </Animated.View>
    </Modal>
  );
}
