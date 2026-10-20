import type { Notification } from '@siena/domain';
import { toLocalDate } from '@siena/domain';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { formatDay } from '../data/format';
import { useData, useReady } from '../data/session';
import { NotificationRow, openNotification } from '../features/notifications';
import { SavedFiltersBar, useSavedFilters } from '../features/saved-filters';
import { ConfirmSheet, useToast } from '../ui/feedback';
import { Button, Card, Chip, ChipGroup, Divider, EmptyState, LoadFailed, Loading, Row, Screen, SectionTitle, Text } from '../ui/primitives';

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
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const [all, unread] = await Promise.all([s.services.notifications.list(s.ctx), s.services.notifications.unreadCount(s.ctx)]);
    return { all, unread };
  });
  // Selecting several to mark them or delete them; null: not selecting.
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const [confirm, setConfirm] = useState<'selected' | 'read' | null>(null);
  const toast = useToast();
  const done = (message: string) => {
    setSelected(null);
    setConfirm(null);
    session.refresh();
    toast({ message });
  };
  const markAll = async () => {
    const n = await session.services.notifications.markAllRead(session.ctx);
    done(n === 1 ? '1 marcada como leída' : `${n} marcadas como leídas`);
  };
  const markSelected = async (read: boolean) => {
    const n = await session.services.notifications.setReadMany(session.ctx, [...(selected ?? [])] as never[], read);
    done(`${n} ${n === 1 ? 'marcada' : 'marcadas'} como ${read ? (n === 1 ? 'leída' : 'leídas') : n === 1 ? 'no leída' : 'no leídas'}`);
  };
  const removeNow = async () => {
    const n = await session.services.notifications.remove(session.ctx, confirm === 'read' ? { readOnly: true } : { ids: [...(selected ?? [])] as never[] });
    done(n === 1 ? '1 notificación eliminada' : `${n} notificaciones eliminadas`);
  };

  if (!data) return <Screen back title="Notificaciones">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const readCount = data.all.length - data.unread;
  const right =
    data.all.length > 0 ? (
      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setSelected(selected ? null : new Set())}>
        <Text variant="label" tone="accent">{selected ? 'Listo' : 'Seleccionar'}</Text>
      </Pressable>
    ) : undefined;
  const today = toLocalDate(new Date());
  const shown = data.all.filter((n) => (!onlyUnread || n.readAt === null) && (kind === 'all' || kindOf(n) === kind));
  const groups = new Map<string, Notification[]>();
  for (const n of shown) {
    const day = toLocalDate(new Date(n.createdAt));
    groups.set(day, [...(groups.get(day) ?? []), n]);
  }

  const picked = selected?.size ?? 0;
  const allShownPicked = !!selected && shown.length > 0 && shown.every((n) => selected.has(n.id));
  const footer = selected ? (
    <View style={{ gap: 8 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="label">{picked === 0 ? 'Toca para seleccionar' : picked === 1 ? '1 seleccionada' : `${picked} seleccionadas`}</Text>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setSelected(allShownPicked ? new Set() : new Set(shown.map((n) => n.id)))}>
          <Text variant="label" tone="accent">{allShownPicked ? 'Quitar selección' : 'Seleccionar todas'}</Text>
        </Pressable>
      </Row>
      <Row>
        <Button kind="secondary" label="Leídas" disabled={picked === 0} onPress={() => void markSelected(true)} style={{ flex: 1 }} />
        <Button kind="secondary" label="No leídas" disabled={picked === 0} onPress={() => void markSelected(false)} style={{ flex: 1 }} />
        <Button kind="danger" label="Eliminar" disabled={picked === 0} onPress={() => setConfirm('selected')} style={{ flex: 1 }} />
      </Row>
    </View>
  ) : undefined;

  return (
    <Screen back title="Notificaciones" right={right} footer={footer}>
      {!selected && data.all.length > 0 ? (
        <Row>
          <Button kind="secondary" icon="check" label="Marcar todas como leídas" disabled={data.unread === 0} onPress={() => void markAll()} style={{ flex: 1 }} />
          <Button kind="ghost" icon="trash" label="Borrar leídas" disabled={readCount === 0} onPress={() => setConfirm('read')} style={{ flex: 1 }} />
        </Row>
      ) : null}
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
                  <NotificationRow
                    n={n}
                    selected={selected ? selected.has(n.id) : undefined}
                    onPress={() => {
                      if (!selected) return void openNotification(session, n);
                      const next = new Set(selected);
                      if (next.has(n.id)) next.delete(n.id);
                      else next.add(n.id);
                      setSelected(next);
                    }}
                  />
                </View>
              ))}
            </Card>
          </View>
        ))
      )}
      {shown.length > 0 && !selected ? (
        <Text variant="caption" tone="faint" style={{ textAlign: 'center' }}>
          Mantén presionada una notificación para marcarla como leída o no leída, o usa «Seleccionar» para varias.
        </Text>
      ) : null}
      <ConfirmSheet
        visible={confirm !== null}
        title={confirm === 'read' ? '¿Borrar las leídas?' : picked === 1 ? '¿Eliminar 1 notificación?' : `¿Eliminar ${picked} notificaciones?`}
        message={
          confirm === 'read'
            ? `Se borran ${readCount === 1 ? '1 notificación leída' : `${readCount} notificaciones leídas`} de este historial en todos tus dispositivos. Las no leídas se quedan.`
            : 'Se borran de este historial en todos tus dispositivos. No afecta tus presupuestos ni tus movimientos.'
        }
        confirmLabel={confirm === 'read' ? 'Borrar leídas' : 'Eliminar'}
        onClose={() => setConfirm(null)}
        onConfirm={() => void removeNow()}
      />
    </Screen>
  );
}
