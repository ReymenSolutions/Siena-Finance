import type { Notification } from '@siena/domain';
import { toLocalDate } from '@siena/domain';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { formatDay } from '../data/format';
import { useData, useReady } from '../data/session';
import { NotificationRow, openNotification } from '../features/notifications';
import { SavedFiltersBar, useSavedFilters } from '../features/saved-filters';
import { Card, Chip, ChipGroup, Divider, EmptyState, Loading, Screen, SectionTitle, Text } from '../ui/primitives';

type Kind = 'all' | 'budgets' | 'purchases' | 'payments' | 'security' | 'other';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'budgets', label: 'Presupuestos' },
  { value: 'purchases', label: 'Compras' },
  { value: 'payments', label: 'Pagos' },
  { value: 'security', label: 'Seguridad' },
  { value: 'other', label: 'Otras' },
];

function kindOf(n: Notification): Kind {
  if (n.type === 'BUDGET_THRESHOLD' || n.type === 'BUDGET_EXCEEDED') return 'budgets';
  if (n.type === 'TRANSACTION_IMPORTED') return 'purchases';
  if (n.type === 'RECURRING_DUE' || n.type === 'PAYMENT_OVERDUE') return 'payments';
  if (n.metadata.security || n.relatedEntityType === 'security') return 'security';
  return 'other';
}

interface NotificationsFilter {
  readonly onlyUnread: boolean;
  readonly kind: Kind;
}

/** Full, persistent history of notifications, newest first, grouped by day. */
export default function NotificationsScreen() {
  const session = useReady();
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [kind, setKind] = useState<Kind>('all');
  const saved = useSavedFilters<NotificationsFilter>('notifications', session.workspace.id);
  const current: NotificationsFilter = { onlyUnread, kind };
  const activeSaved = saved.filters.find((f) => f.value.onlyUnread === onlyUnread && f.value.kind === kind) ?? null;
  const { data } = useData(async (s) => {
    const [all, unread] = await Promise.all([s.services.notifications.list(s.ctx), s.services.notifications.unreadCount(s.ctx)]);
    return { all, unread };
  });
  const markAll = async () => {
    await session.services.notifications.markAllRead(session.ctx);
    session.refresh();
  };

  const right =
    data && data.unread > 0 ? (
      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => void markAll()}>
        <Text variant="label" tone="accent">Marcar todas</Text>
      </Pressable>
    ) : undefined;

  if (!data) return <Screen back title="Notificaciones"><Loading /></Screen>;
  const today = toLocalDate(new Date());
  const shown = data.all.filter((n) => (!onlyUnread || n.readAt === null) && (kind === 'all' || kindOf(n) === kind));
  const groups = new Map<string, Notification[]>();
  for (const n of shown) {
    const day = toLocalDate(new Date(n.createdAt));
    groups.set(day, [...(groups.get(day) ?? []), n]);
  }

  return (
    <Screen back title="Notificaciones" right={right}>
      <ChipGroup>
        <Chip label="Todas" selected={!onlyUnread} onPress={() => setOnlyUnread(false)} />
        <Chip label={`No leídas${data.unread > 0 ? ` (${data.unread})` : ''}`} selected={onlyUnread} onPress={() => setOnlyUnread(true)} />
      </ChipGroup>
      <ChipGroup>
        {KINDS.map((k) => <Chip key={k.value} label={k.label} selected={kind === k.value} onPress={() => setKind(k.value)} />)}
      </ChipGroup>
      <SavedFiltersBar
        saved={saved}
        current={(onlyUnread || kind !== 'all') && !activeSaved ? current : null}
        activeId={activeSaved?.id ?? null}
        onApply={(f) => (f.id === activeSaved?.id ? (setOnlyUnread(false), setKind('all')) : (setOnlyUnread(!!f.value.onlyUnread), setKind(f.value.kind ?? 'all')))}
        suggestName={[onlyUnread ? 'No leídas' : null, kind !== 'all' ? KINDS.find((k) => k.value === kind)?.label : null].filter(Boolean).join(' · ')}
      />
      {shown.length === 0 ? (
        <EmptyState
          title={onlyUnread ? 'Estás al día.' : kind !== 'all' ? 'Nada con este filtro.' : 'Sin notificaciones todavía.'}
          message={onlyUnread ? 'No tienes notificaciones sin leer.' : 'Aquí quedará el historial de alertas de tus presupuestos y otros avisos de Siena.'}
        />
      ) : (
        [...groups.entries()].map(([day, list]) => (
          <View key={day} style={{ gap: 8 }}>
            <SectionTitle title={formatDay(day, today)} />
            <Card>
              {list.map((n, i) => (
                <View key={n.id}>
                  {i > 0 ? <Divider /> : null}
                  <NotificationRow n={n} onPress={() => void openNotification(session, n)} />
                </View>
              ))}
            </Card>
          </View>
        ))
      )}
      {shown.length > 0 ? (
        <Text variant="caption" tone="faint" style={{ textAlign: 'center' }}>
          Mantén presionada una notificación para marcarla como leída o no leída.
        </Text>
      ) : null}
    </Screen>
  );
}
