import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatShortDate } from '../data/format';
import { useData } from '../data/session';
import { AiPauseRow, AiStatsRows, AiTestRow, InvitesByMailRow, OpenSignupRow, QuotasSheet, ServerStatusCard } from '../features/admin';
import { useAiPaused } from '../features/ai-status';
import type { RemoteUser } from '../features/shortcuts-relay';
import { authCall } from '../features/shortcuts-relay';
import { useToast } from '../ui/feedback';
import type { IconName } from '../ui/Icon';
import { Icon } from '../ui/Icon';
import { Banner, Button, Card, Divider, ListItem, LoadFailed, Loading, Screen, SectionTitle, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

interface AdminData {
  users: RemoteUser[];
  invites: unknown[];
  requests?: unknown[];
  mail: boolean;
  aiQuotas?: { free: number; plus: number };
  aiResetsOn?: string;
}

/** Active in the last 30 days. */
const recent = (u: RemoteUser, now: number) => {
  const at = u.lastActiveAt ?? u.lastLoginAt;
  return !!at && now - Date.parse(at) < 30 * 86_400_000;
};

/**
 * «Administración» (administrators): everything about running the server in
 * one place — who is in, who is asking, the AI (pause, limits, per account)
 * and Siena+ — instead of buried under Mi cuenta. Nobody's finances are
 * visible here: only accounts, plans and how many AI uses they spent.
 */
export default function Admin() {
  const p = usePalette();
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const { data, error, reload: reloadData } = useData(
    async () => ({
      ...(await authCall<AdminData>('/users')),
      feedbackOpen: await authCall<{ items: { status: string }[] }>('/feedback')
        .then((r) => r.items.filter((f) => f.status !== 'DONE').length)
        .catch(() => 0),
      fetchedAt: Date.now(),
    }),
    [version],
  );
  const paused = useAiPaused();
  const [quotas, setQuotas] = useState(false);

  if (error) {
    return (
      <Screen back title="Administración">
        <Banner tone="negative">{errorMessage(error)}</Banner>
        <Button kind="secondary" label="Reintentar" onPress={() => setVersion((v) => v + 1)} />
      </Screen>
    );
  }
  if (!data) return <Screen back title="Administración">{error ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;

  const now = data.fetchedAt;
  const active = data.users.filter((u) => !u.disabled);
  const requests = data.requests?.length ?? 0;
  const plus = active.filter((u) => u.plan === 'PLUS').length;
  const aiUsed = data.users.reduce((n, u) => n + (u.aiUsed ?? 0), 0);
  const blocked = data.users.filter((u) => u.aiBlocked).length;
  const nearLimit = active.filter((u) => u.aiLimit !== null && u.aiLimit !== undefined && u.aiLimit > 0 && (u.aiUsed ?? 0) >= u.aiLimit * 0.8).length;
  const users = (tab?: string) => router.push((tab ? `/users?tab=${tab}` : '/users') as never);

  return (
    <Screen back title="Administración">
      {requests > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => users('requests')}>
          <Banner tone="accent">
            {requests === 1 ? '1 persona pidió acceso' : `${requests} personas pidieron acceso`}. Toca para revisar.
          </Banner>
        </Pressable>
      ) : null}
      {!data.mail ? <Banner tone="warning">Tu servidor no envía correos: comparte tú los enlaces de invitación y de restablecimiento.</Banner> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Stat icon="users" label="Cuentas activas" value={String(active.length)} detail={`${active.filter((u) => recent(u, now)).length} entraron este mes`} onPress={() => users()} />
        <Stat icon="bell" label="Solicitudes" value={String(requests)} detail={`${data.invites.length} invitaciones pendientes`} highlight={requests > 0} onPress={() => users('requests')} />
        <Stat icon="spark" label="IA este mes" value={String(aiUsed)} detail={paused ? 'En pausa para todos' : data.aiResetsOn ? `Se reinicia el ${formatShortDate(data.aiResetsOn)}` : 'usos'} warning={paused} />
        <Stat icon="spark" label="Siena+" value={String(plus)} detail={plus === 1 ? 'cuenta con Siena+' : 'cuentas con Siena+'} onPress={() => router.push('/users?filter=plus' as never)} />
      </View>

      <SectionTitle title="Personas" />
      <Card>
        <ListItem title="Usuarios" subtitle="Editar, dar Siena+, bloquear la IA, inactivar o eliminar" leading={<Icon name="users" color={p.accentInk} />} onPress={() => users()} />
        <Divider />
        <ListItem title="Usuarios con Siena+" subtitle={`${plus} ${plus === 1 ? 'cuenta' : 'cuentas'} · quién, hasta cuándo y de dónde viene`} leading={<Icon name="spark" color={p.accentInk} />} onPress={() => router.push('/users?filter=plus' as never)} />
        <Divider />
        <ListItem
          title="Solicitudes de acceso"
          subtitle={requests ? `${requests} por revisar` : 'Ninguna pendiente'}
          leading={<Icon name="bell" color={p.accentInk} />}
          onPress={() => users('requests')}
        />
        <Divider />
        <ListItem title="Invitaciones" subtitle={data.invites.length ? `${data.invites.length} pendientes` : 'Invita a alguien con un enlace'} leading={<Icon name="plus" color={p.accentInk} />} onPress={() => users('invites')} />
        <Divider />
        <InvitesByMailRow />
      </Card>

      <SectionTitle title="Abrir Siena a más personas" />
      <Card>
        <ListItem
          title="Enlaces de invitación"
          subtitle="Un enlace para un grupo, con cupo y fecha: cada quien crea su cuenta sin que la apruebes"
          leading={<Icon name="users" color={p.accentInk} />}
          onPress={() => router.push('/group-links' as never)}
        />
        <Divider />
        <OpenSignupRow />
      </Card>

      <SectionTitle title="Comentarios" />
      <Card>
        <ListItem
          title="Fallos y sugerencias"
          subtitle={data.feedbackOpen ? `${data.feedbackOpen} por revisar` : 'Lo que envían desde Más → Enviar comentario'}
          leading={<Icon name="doc" color={p.accentInk} />}
          onPress={() => router.push('/feedback-inbox' as never)}
        />
      </Card>

      <SectionTitle title="Inteligencia artificial" />
      <Card>
        <AiPauseRow />
        <Divider />
        <AiTestRow />
        <Divider />
        <AiStatsRows />
        <Divider />
        <ListItem
          title="Límites de IA"
          subtitle={data.aiQuotas ? `Gratis: ${data.aiQuotas.free} usos al mes · Siena+: ${data.aiQuotas.plus} · Admins sin límite` : 'Usos al mes de cada plan'}
          leading={<Icon name="gear" color={p.accentInk} />}
          onPress={() => (data.aiQuotas ? setQuotas(true) : undefined)}
        />
        <Divider />
        <ListItem
          title="IA por cuenta"
          subtitle={[blocked ? `${blocked} con la IA bloqueada` : null, nearLimit ? `${nearLimit} cerca de su límite` : null].filter(Boolean).join(' · ') || 'Bloquéala o dale un límite propio a una cuenta desde Usuarios'}
          leading={<Icon name="lock" color={p.accentInk} />}
          onPress={() => users()}
        />
      </Card>

      <SectionTitle title="Estado del servidor" />
      <ServerStatusCard />
      <Card>
        <ListItem title="Registros" subtitle="Errores, API, agente IA, seguridad y auditoría; retención y limpieza automática" leading={<Icon name="doc" color={p.accentInk} />} onPress={() => router.push('/logs' as never)} />
      </Card>

      <SectionTitle title="Siena+" />
      <Card>
        <ListItem title="Ventas" subtitle="Ingresos, suscripciones, clientes nuevos, reembolsos y últimos pagos" leading={<Icon name="chart" color={p.accentInk} />} onPress={() => router.push('/sales' as never)} />
        <Divider />
        <ListItem title="Códigos promocionales" subtitle="Regala días de Siena+ con un código" leading={<Icon name="spark" color={p.accentInk} />} onPress={() => router.push('/promo-codes' as never)} />
        <Divider />
        <ListItem title="Cómo lo ven los usuarios" subtitle="La pantalla de Siena+ con planes y precios" leading={<Icon name="spark" color={p.accentInk} />} onPress={() => router.push('/siena-plus' as never)} />
      </Card>
      <Text variant="caption" tone="faint">Como administrador no puedes ver las finanzas de nadie: cada cuenta tiene sus propios datos, cifrados por separado.</Text>

      {quotas && data.aiQuotas ? (
        <QuotasSheet
          current={data.aiQuotas}
          onClose={() => setQuotas(false)}
          onDone={() => {
            setQuotas(false);
            setVersion((v) => v + 1);
            toast({ message: 'Límites de IA actualizados' });
          }}
        />
      ) : null}
    </Screen>
  );
}

function Stat({ icon, label, value, detail, onPress, highlight, warning }: { icon: IconName; label: string; value: string; detail: string; onPress?: () => void; highlight?: boolean; warning?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${label}: ${value}. ${detail}`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        flexGrow: 1,
        flexBasis: '45%',
        minWidth: 150,
        padding: space.md,
        gap: 4,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: highlight ? p.accent : p.border,
        backgroundColor: highlight ? p.accentSoft : p.surface,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name={icon} size={16} color={warning ? p.warning : p.accentInk} />
        <Text variant="caption" tone="muted" style={{ fontWeight: '700' }}>
          {label}
        </Text>
      </View>
      <Text variant="display" style={{ fontSize: 30, lineHeight: 36 }}>
        {value}
      </Text>
      <Text variant="caption" tone={warning ? 'warning' : 'muted'} numberOfLines={2}>
        {detail}
      </Text>
    </Pressable>
  );
}
