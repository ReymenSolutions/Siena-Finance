import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Text } from './primitives';
import { radius, space, usePalette } from './theme';

interface ToastState {
  message: string;
  action?: { label: string; onPress: () => void };
}

const ToastContext = createContext<(t: ToastState) => void>(() => {});

/** Non-blocking confirmation with optional Undo (spec §155). */
/** `aboveTabBar`: the bottom bar is on screen, so the message floats over it; otherwise it sits at the bottom edge. */
export function ToastProvider({ children, aboveTabBar = true }: { children: ReactNode; aboveTabBar?: boolean }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const p = usePalette();
  const show = useCallback((t: ToastState) => {
    if (timer.current) clearTimeout(timer.current);
    setToast(t);
    timer.current = setTimeout(() => setToast(null), t.action ? 6000 : 2600);
  }, []);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast ? (
        <View
          accessibilityLiveRegion="polite"
          style={{
            position: 'absolute',
            left: space.lg,
            right: space.lg,
            bottom: insets.bottom + (aboveTabBar ? 96 : 24),
            backgroundColor: p.scheme === 'dark' ? p.surface2 : '#1D2125',
            borderRadius: radius.md,
            padding: space.md,
            paddingLeft: space.lg,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.md,
          }}
        >
          <Text style={{ color: '#FFFFFF', flex: 1 }}>{toast.message}</Text>
          {toast.action ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={10}
              onPress={() => {
                toast.action!.onPress();
                setToast(null);
              }}
            >
              <Text variant="label" style={{ color: p.accent }}>{toast.action.label}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

/** Subtle haptic on meaningful saves only (spec §163). */
export function hapticSuccess() {
  if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
}

export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* The sheet rises with the keyboard, so inputs and their buttons stay reachable. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable accessibilityLabel="Cerrar" style={{ flex: 1, backgroundColor: p.overlay }} onPress={onClose} />
        <View
          style={{
            backgroundColor: p.bg,
            borderTopLeftRadius: radius.lg,
            borderTopRightRadius: radius.lg,
            paddingTop: space.lg,
            maxHeight: '85%',
          }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + space.lg, gap: space.md }}
          >
            <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: p.border }} />
            {title ? <Text variant="heading">{title}</Text> : null}
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Explicit confirmation for destructive or critical actions (spec §158). */
export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <Text tone="muted">{message}</Text>
      <Button kind="danger" label={confirmLabel} onPress={onConfirm} />
      <Button kind="secondary" label="Cancelar" onPress={onClose} />
    </Sheet>
  );
}
