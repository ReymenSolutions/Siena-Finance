import type { Notification } from '@siena/domain';
import { NOTIFICATION_TYPE_LABELS, isRead } from '@siena/domain';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { formatTimeAgo } from '../data/format';
import type { PrivacyLevel } from '../data/prefs';
import type { Session } from '../data/session';
import { useData, useReady, useSession } from '../data/session';
import type { IconName } from '../ui/Icon';
import { Icon } from '../ui/Icon';
import { Divider, IconButton, Row, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

const POPUP_MS = 7000;

/** Amounts inside messages follow the privacy mode like every other amount (spec §53). */
export function notificationMessage(n: Notification, privacy: PrivacyLevel): string {
  return privacy === 'normal' ? n.message : n.message.replace(/-?\$[\d,]+(?:\.\d+)?(?: [A-Z]{3})?/g, '****');
}

function iconFor(n: Notification): { name: IconName; tone: 'negative' | 'warning' | 'accent' } {
  if (n.type === 'BUDGET_EXCEEDED' || n.type === 'PAYMENT_OVERDUE') return { name: 'alert', tone: 'negative' };
  if (n.type === 'TRANSACTION_IMPORTED') return { name: 'wallet', tone: n.metadata.importStatus === 'NEEDS_REVIEW' ? 'warning' : 'accent' };
  if (n.type === 'BUDGET_THRESHOLD') return { name: 'pie', tone: Number(n.metadata.threshold ?? 0) >= 90 ? 'warning' : 'accent' };
  return { name: 'bell', tone: 'accent' };
}

/** Security alerts: the screen where you act on each server event. */
const SECURITY_SCREENS: Readonly<Record<string, string>> = {
  ACCESS_REQUESTED: '/users',
  FEEDBACK_RECEIVED: '/feedback-inbox',
  SIGNUP_COMPLETED: '/users',
  DEVICE_PAIRED: '/sessions',
  LOGIN_SUCCEEDED: '/sessions',
  LOGIN_LOCKED: '/account',
  SHORTCUT_TOKEN_CREATED: '/integrations/ios-shortcuts',
};
/** Alerts saved before they recorded their event: recognised by title. */
const SECURITY_TITLES: readonly [string, string][] = [
  ['Alguien pidió acceso', '/users'],
  ['Nuevo dispositivo conectado', '/sessions'],
  ['Nuevo inicio de sesión', '/sessions'],
  ['Intentos fallidos', '/account'],
  ['Nuevo token de Atajos', '/integrations/ios-shortcuts'],
];

/** Where a notification leads, if anywhere. */
export function hrefFor(n: Notification): string | null {
  if(n.relatedEntityType==='monitoring_event'&&n.relatedEntityId)return `/investment/monitoring/event/${n.relatedEntityId}`;
  if (n.relatedEntityType === 'security' && n.relatedEntityId) return SECURITY_SCREENS[n.relatedEntityId] ?? null;
  if (n.metadata.security) return SECURITY_TITLES.find(([t]) => n.title.startsWith(t))?.[1] ?? null;
  if (n.relatedEntityType === 'watch_item') return '/watchlist';
  if (n.relatedEntityType === 'account' && n.relatedEntityId) return `/accounts/${n.relatedEntityId}`;
  if (n.type === 'TRANSACTION_IMPORTED' && n.relatedEntityId) return `/review/${n.relatedEntityId}`;
  if (n.relatedEntityType === 'shortcut_integration') return '/integrations/ios-shortcuts';
  if (n.relatedEntityType === 'budget' && n.relatedEntityId) return `/budget/${n.relatedEntityId}`;
  if (n.relatedEntityType === 'recurring_rule' && n.relatedEntityId) return `/recurring/${n.relatedEntityId}`;
  if (n.relatedEntityType === 'transaction' && n.relatedEntityId) return `/transaction/${n.relatedEntityId}`;
  if (n.relatedEntityType === 'asset' && n.relatedEntityId) return `/asset/${n.relatedEntityId}`;
  return null;
}

/** Opening a notification marks it read (the badge updates everywhere) and goes to what it is about. */
export async function openNotification(session: Session, n: Notification): Promise<void> {
  if (session.ctx && !isRead(n)) {
    await session.services.notifications.markRead(session.ctx, n.id);
    session.refresh();
  }
  const href = hrefFor(n);
  if (href) router.push(href as never);
}

export async function toggleRead(session: Session, n: Notification): Promise<void> {
  if (!session.ctx) return;
  await (isRead(n) ? session.services.notifications.markUnread(session.ctx, n.id) : session.services.notifications.markRead(session.ctx, n.id));
  session.refresh();
}

export function NotificationRow({ n, onPress, compact, selected }: { n: Notification; onPress: () => void; compact?: boolean; selected?: boolean }) {
  const session = useSession();
  const p = usePalette();
  const unread = !isRead(n);
  const icon = iconFor(n);
  const color = icon.tone === 'negative' ? p.negative : icon.tone === 'warning' ? p.warning : p.accentInk;
  const when = formatTimeAgo(n.createdAt);
  const message = notificationMessage(n, session.prefs.privacy);
  return (
    <Pressable
      accessibilityRole={selected === undefined ? 'button' : 'checkbox'}
      accessibilityState={selected === undefined ? undefined : { checked: selected }}
      accessibilityLabel={`${unread ? 'No leída. ' : ''}${n.title}. ${message}. ${when}`}
      accessibilityActions={selected === undefined ? [{ name: 'toggle', label: unread ? 'Marcar como leída' : 'Marcar como no leída' }] : undefined}
      onAccessibilityAction={selected === undefined ? () => void toggleRead(session, n) : undefined}
      onLongPress={selected === undefined ? () => void toggleRead(session, n) : undefined}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', gap: space.md, paddingVertical: space.md, opacity: pressed ? 0.7 : 1, alignItems: selected === undefined ? undefined : 'center' })}
    >
      {selected === undefined ? null : (
        // Selecting several: a round check, filled in the accent colour when chosen.
        <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: selected ? p.accent : p.border, backgroundColor: selected ? p.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          {selected ? <Icon name="check" size={14} color={p.accentText} /> : null}
        </View>
      )}
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: p.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon.name} size={18} color={color} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Row style={{ alignItems: 'flex-start' }} gap={space.sm}>
          <Text variant={unread ? 'label' : 'body'} style={{ flex: 1 }} numberOfLines={compact ? 2 : undefined}>
            {n.title}
          </Text>
          {unread ? <View accessibilityElementsHidden style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: p.accent }} /> : null}
        </Row>
        <Text variant="caption" tone="muted" numberOfLines={compact ? 2 : undefined}>{message}</Text>
        <Text variant="caption" tone="faint">
          {NOTIFICATION_TYPE_LABELS[n.type]} · {when}
        </Text>
      </View>
    </Pressable>
  );
}

function Badge({ count }: { count: number }) {
  const p = usePalette();
  if (count <= 0) return null;
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: 4,
        right: 2,
        minWidth: 18,
        height: 18,
        paddingHorizontal: 4,
        borderRadius: 9,
        backgroundColor: p.accent,
        borderWidth: 2,
        borderColor: p.bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: p.accentText, fontSize: 10, fontWeight: '800', lineHeight: 12 }}>{count > 99 ? '99+' : count}</Text>
    </View>
  );
}

/**
 * Bell with the unread count (derived from the stored notifications, so it
 * survives restarts and never drifts) and a panel with the unread ones: once
 * read they leave the panel and stay in «Ver todas las notificaciones».
 */
export function NotificationBell() {
  const session = useReady();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  // What the panel shows while open: taken when it opens, so the unread dots stay while you read.
  const [shown, setShown] = useState<readonly Notification[] | null>(null);
  const { data } = useData(async (s) => {
    // Only the unread ones: once seen they leave the bell and stay in the history.
    const [latest, unread] = await Promise.all([s.services.notifications.list(s.ctx, { limit: 6, unreadOnly: true }), s.services.notifications.unreadCount(s.ctx)]);
    return { latest, unread };
  });
  const unread = data?.unread ?? 0;

  // Opening the bell counts as seeing them: the badge clears (each one can still be marked unread).
  const openPanel = () => {
    setShown(data?.latest ?? []);
    setOpen(true);
    if (unread > 0) void session.services.notifications.markAllRead(session.ctx).then(session.refresh);
  };

  return (
    <View>
      <IconButton
        icon="bell"
        label={unread > 0 ? `Notificaciones: ${unread} sin leer` : 'Notificaciones'}
        onPress={openPanel}
      />
      <Badge count={unread} />
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityLabel="Cerrar notificaciones" style={{ flex: 1, backgroundColor: p.overlay }} onPress={() => setOpen(false)} />
        <View
          accessibilityViewIsModal
          style={{
            position: 'absolute',
            top: insets.top + 60,
            right: space.lg,
            width: Math.min(380, width - space.lg * 2),
            maxHeight: '75%',
            backgroundColor: p.surface,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: p.border,
            paddingHorizontal: space.lg,
            paddingTop: space.md,
            paddingBottom: space.sm,
            shadowColor: '#000',
            shadowOpacity: 0.18,
            shadowRadius: 18,
            shadowOffset: { width: 0, height: 8 },
            elevation: 8,
          }}
        >
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="heading" accessibilityRole="header">Notificaciones</Text>
          </Row>
          {!shown || shown.length === 0 ? (
            <View style={{ paddingVertical: space.xl, alignItems: 'center', gap: space.sm }}>
              <Icon name="bell" size={28} color={p.textFaint} />
              <Text tone="muted" style={{ textAlign: 'center' }}>Estás al día. No hay notificaciones nuevas.</Text>
            </View>
          ) : (
            shown.map((n, i) => (
              <View key={n.id}>
                {i > 0 ? <Divider /> : null}
                <NotificationRow
                  n={n}
                  compact
                  onPress={() => {
                    setOpen(false);
                    void openNotification(session, n);
                  }}
                />
              </View>
            ))
          )}
          <Divider />
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setOpen(false);
              router.push('/notifications');
            }}
            style={{ paddingVertical: space.md, alignItems: 'center' }}
          >
            <Text variant="label" tone="accent">Ver todas las notificaciones</Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}

/** The one to show when several arrive at once: exceeded first, then the highest threshold. */
function mostImportant(list: readonly Notification[]): Notification {
  const rank = (n: Notification) => (n.type === 'BUDGET_EXCEEDED' ? 1000 : Number(n.metadata.threshold ?? 0));
  return [...list].sort((a, b) => rank(b) - rank(a))[0]!;
}

/**
 * Immediate feedback when a new notification is created while Siena is open:
 * a banner at the top for a few seconds, with an X to close it. It is only a
 * view of what was stored; the notification stays in the bell and history.
 */
export function NotificationPopups() {
  const session = useSession();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const seen = useRef<{ workspaceId: string; ids: Set<string> } | null>(null);
  const [popup, setPopup] = useState<{ n: Notification; more: number } | null>(null);
  const [anim] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const ctx = session.ctx;
    if (!ctx) return;
    let cancelled = false;
    // Read ones too: an old notification marked «no leída» again is not new and does not pop up.
    void session.services.notifications.list(ctx, { limit: 50 }).then((list) => {
      if (cancelled) return;
      // First load (app start, or another workspace): what is already there is not "new".
      if (!seen.current || seen.current.workspaceId !== ctx.workspaceId) {
        seen.current = { workspaceId: ctx.workspaceId, ids: new Set(list.map((n) => n.id)) };
        return;
      }
      const unseen = list.filter((n) => !seen.current!.ids.has(n.id));
      for (const n of unseen) seen.current.ids.add(n.id);
      const fresh = unseen.filter((n) => n.readAt === null);
      if (fresh.length === 0) return;
      setPopup({ n: mostImportant(fresh), more: fresh.length - 1 });
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    });
    return () => {
      cancelled = true;
    };
  }, [session.version, session.ctx, session.services]);

  useEffect(() => {
    if (!popup) return;
    const native = Platform.OS !== 'web';
    Animated.timing(anim, { toValue: 1, duration: 220, useNativeDriver: native }).start();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setPopup(null), POPUP_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [popup, anim]);

  if (!popup) return null;
  const close = () => {
    anim.setValue(0);
    setPopup(null);
  };
  const icon = iconFor(popup.n);
  const color = icon.tone === 'negative' ? p.negative : icon.tone === 'warning' ? p.warning : p.accentInk;
  return (
    <Animated.View
      accessibilityLiveRegion="assertive"
      accessibilityRole="alert"
      style={{
        position: 'absolute',
        top: insets.top + space.sm,
        left: space.lg,
        right: space.lg,
        opacity: anim,
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }],
        backgroundColor: p.surface,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: icon.tone === 'negative' ? p.negative : p.border,
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingLeft: space.md,
        shadowColor: '#000',
        shadowOpacity: 0.2,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 6 },
        elevation: 10,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${popup.n.title}. ${notificationMessage(popup.n, session.prefs.privacy)}. Abrir`}
        onPress={() => {
          const n = popup.n;
          close();
          void openNotification(session, n);
        }}
        style={{ flex: 1, flexDirection: 'row', gap: space.md, paddingVertical: space.md }}
      >
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: p.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon.name} size={18} color={color} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="label">{popup.n.title}</Text>
          <Text variant="caption" tone="muted">{notificationMessage(popup.n, session.prefs.privacy)}</Text>
          {popup.more > 0 ? (
            <Text variant="caption" tone="accent">
              +{popup.more} {popup.more === 1 ? 'alerta más' : 'alertas más'} en notificaciones
            </Text>
          ) : null}
        </View>
      </Pressable>
      <IconButton icon="close" label="Cerrar alerta" onPress={close} />
    </Animated.View>
  );
}
