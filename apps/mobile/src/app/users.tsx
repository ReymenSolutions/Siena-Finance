import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Share, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatShortDate, formatTimeAgo } from '../data/format';
import { useData, useReady } from '../data/session';
import { SavedFiltersBar, useSavedFilters } from '../features/saved-filters';
import type { RemoteUser } from '../features/shortcuts-relay';
import { authCall } from '../features/shortcuts-relay';
import { CopyButton } from '../ui/copy-button';
import { QuotasSheet } from '../features/admin';
import { ConfirmSheet, Sheet, useToast } from '../ui/feedback';
import { Banner, Button, Card, Chip, ChipGroup, Divider, EmptyState, Field, Input, ListItem, LoadFailed, Loading, Row, Screen, Segmented, Text, Toggle } from '../ui/primitives';
import { space, usePalette } from '../ui/theme';

interface UsersResponse {
  users: RemoteUser[];
  invites: { email: string; role: 'ADMIN' | 'MEMBER'; expiresAt: string; createdAt: string }[];
  /** «Solicitar acceso» from the sign-in page, waiting for an admin. */
  requests?: { id: string; email: string; name: string; message: string | null; createdAt: string }[];
  mail: boolean;
  /** AI uses a month of the free plan and of Siena+ on this server. */
  aiQuotas?: { free: number; plus: number };
}

type Tab = 'users' | 'requests' | 'invites';

interface Subscription {
  id: string;
  source: 'ADMIN' | 'PROMO' | 'APP_STORE' | 'STRIPE' | 'MERCADO_PAGO';
  status: 'ACTIVE' | 'CANCELED';
  startsOn: string;
  endsOn: string | null;
  ref: string | null;
}
/** «3 de octubre de 2026»: Siena+ periods can span years. */
const dayWithYear = (d: string) => `${formatShortDate(d)} de ${d.slice(0, 4)}`;
const SOURCE_LABEL: Record<Subscription['source'], string> = { ADMIN: 'Dado por un admin', PROMO: 'Código', APP_STORE: 'App Store', STRIPE: 'Pago con tarjeta', MERCADO_PAGO: 'Mercado Pago' };
type Filter = 'all' | 'active' | 'inactive' | 'plus';
/** People shown at a time: a server with hundreds of accounts is searched and paged, never one endless list. */
const PAGE = 25;

/**
 * «Usuarios» (administrators): everyone with an account on this server, the
 * access requests and the pending invitations. An admin edits, inactivates,
 * reactivates or removes accounts; everyone's finances stay private to them.
 */
export default function Users() {
  const toast = useToast();
  const params = useLocalSearchParams<{ tab?: string; filter?: string }>();
  const [version, setVersion] = useState(0);
  const { data, error, reload: reloadData } = useData(() => authCall<UsersResponse>('/users'), [version]);
  const { data: me } = useData(() => authCall<{ user: RemoteUser | null }>('/me'), []);
  const [picked, setTab] = useState<Tab | null>(null);
  const [filter, setFilterRaw] = useState<Filter>(params.filter === 'plus' ? 'plus' : 'all');
  const [query, setQueryRaw] = useState('');
  const [pages, setPages] = useState(1);
  const setFilter = (f: Filter) => (setFilterRaw(f), setPages(1));
  const setQuery = (v: string) => (setQueryRaw(v), setPages(1));
  const session = useReady();
  const saved = useSavedFilters<{ filter: Filter; query: string }>('users', session.workspace.id);
  const activeSaved = saved.filters.find((f) => f.value.filter === filter && (f.value.query ?? '') === query.trim()) ?? null;
  const [inviting, setInviting] = useState(false);
  const [selected, setSelected] = useState<RemoteUser | null>(null);
  const [link, setLink] = useState<{ title: string; url: string; emailed: boolean } | null>(null);
  const [editingQuotas, setEditingQuotas] = useState(false);
  const reload = () => setVersion((v) => v + 1);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [bulk, setBulk] = useState<{ email: string; link: string; emailed: boolean }[] | null>(null);
  const approveAll = async () => {
    setConfirmAll(false);
    setDeciding('all');
    try {
      const r = await authCall<{ approved: { email: string; link: string; emailed: boolean }[] }>('/users/requests/approve-all', { method: 'POST' });
      if (r.approved.every((a) => a.emailed)) toast({ message: `${r.approved.length} ${r.approved.length === 1 ? 'invitación enviada' : 'invitaciones enviadas'} por correo` });
      else setBulk(r.approved);
    } catch (e) {
      toast({ message: errorMessage(e) });
    } finally {
      setDeciding(null);
      reload();
    }
  };
  const decide = async (id: string, name: string, action: 'approve' | 'reject') => {
    setDeciding(id);
    try {
      if (action === 'approve') {
        const r = await authCall<{ link: string; emailed: boolean; email: string }>(`/users/requests/${id}/approve`, { method: 'POST' });
        setLink({ title: `Invitación para ${name}`, url: r.link, emailed: r.emailed });
      } else {
        await authCall(`/users/requests/${id}/reject`, { method: 'POST' });
        toast({ message: 'Solicitud rechazada' });
      }
    } catch (e) {
      toast({ message: errorMessage(e) });
    } finally {
      setDeciding(null);
      reload();
    }
  };

  if (error) return <Screen back title="Usuarios"><Banner tone="negative">{errorMessage(error)}</Banner></Screen>;
  if (!data) return <Screen back title="Usuarios">{error ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;

  const requests = data.requests ?? [];
  // Pending requests first: that is what an alert about one comes here for.
  const tab: Tab = picked ?? (params.tab === 'requests' || params.tab === 'invites' ? params.tab : requests.length > 0 ? 'requests' : 'users');
  const active = data.users.filter((u) => !u.disabled);
  const q = query.trim().toLowerCase();
  const plus = data.users.filter((u) => u.plan === 'PLUS' && !u.disabled);
  const matching = data.users
    .filter((u) => (filter === 'all' ? true : filter === 'active' ? !u.disabled : filter === 'plus' ? u.plan === 'PLUS' : u.disabled) && (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)))
    // Siena+ first (the one that ends soonest first), then by name.
    .sort((a, b) => (filter === 'plus' ? (a.planUntil ?? '9999').localeCompare(b.planUntil ?? '9999') : 0) || a.name.localeCompare(b.name));
  const shown = matching.slice(0, pages * PAGE);

  return (
    <Screen back title="Usuarios">
      <Text tone="muted">Cada persona tiene su propia cuenta y sus propios datos. Como administrador das y quitas acceso, pero no puedes ver las finanzas de nadie.</Text>
      <Segmented
        options={[
          { value: 'users', label: `Usuarios (${data.users.length})` },
          { value: 'requests', label: `Solicitudes${requests.length ? ` (${requests.length})` : ''}` },
          { value: 'invites', label: `Invitaciones${data.invites.length ? ` (${data.invites.length})` : ''}` },
        ]}
        value={tab}
        onChange={(v) => setTab(v as Tab)}
      />
      {!data.mail ? <Banner tone="warning">Tu servidor no envía correos (SIENA_SMTP_URL). Comparte tú los enlaces de invitación y de restablecimiento.</Banner> : null}

      {tab === 'users' ? (
        <>
          <ChipGroup>
            <Chip label={`Todos (${data.users.length})`} selected={filter === 'all'} onPress={() => setFilter('all')} />
            <Chip label={`Siena+ (${plus.length})`} selected={filter === 'plus'} onPress={() => setFilter('plus')} />
            <Chip label={`Activos (${active.length})`} selected={filter === 'active'} onPress={() => setFilter('active')} />
            <Chip label={`Inactivos (${data.users.length - active.length})`} selected={filter === 'inactive'} onPress={() => setFilter('inactive')} />
          </ChipGroup>
          {data.users.length > 8 ? <Input value={query} onChangeText={setQuery} placeholder="Buscar por nombre o correo" autoCapitalize="none" accessibilityLabel="Buscar usuarios" /> : null}
          <SavedFiltersBar
            saved={saved}
            current={(filter !== 'all' || q) && !activeSaved ? { filter, query: query.trim() } : null}
            activeId={activeSaved?.id ?? null}
            onApply={(f) => (f.id === activeSaved?.id ? (setFilter('all'), setQuery('')) : (setFilter(f.value.filter ?? 'all'), setQuery(f.value.query ?? '')))}
            suggestName={[filter === 'active' ? 'Activos' : filter === 'inactive' ? 'Inactivos' : filter === 'plus' ? 'Siena+' : null, query.trim() || null].filter(Boolean).join(' · ')}
          />
          {shown.length === 0 ? (
            <Text tone="muted">{q ? 'Nadie coincide con la búsqueda.' : filter === 'inactive' ? 'No hay cuentas inactivas.' : filter === 'plus' ? 'Todavía nadie tiene Siena+.' : 'No hay cuentas.'}</Text>
          ) : (
            <Card>
              {shown.map((u, i) => (
                <View key={u.id}>
                  {i > 0 ? <Divider /> : null}
                  <UserRow user={u} isMe={u.id === me?.user?.id} onPress={() => setSelected(u)} />
                </View>
              ))}
            </Card>
          )}
          {matching.length > shown.length ? (
            <Button kind="secondary" label={`Ver más (${shown.length} de ${matching.length})`} onPress={() => setPages((n) => n + 1)} />
          ) : matching.length > PAGE ? (
            <Text variant="caption" tone="faint">Mostrando las {matching.length}.</Text>
          ) : null}
          <Button icon="plus" label="Invitar a alguien" onPress={() => setInviting(true)} />
          {data.aiQuotas ? (
            <Card>
              <ListItem
                title="Límites de IA"
                subtitle={`Gratis: ${data.aiQuotas.free} usos al mes · Siena+: ${data.aiQuotas.plus} · Los administradores no tienen límite`}
                onPress={() => setEditingQuotas(true)}
              />
            </Card>
          ) : null}
        </>
      ) : null}

      {tab === 'requests' ? (
        requests.length === 0 ? (
          <EmptyState title="Sin solicitudes" message="Cuando alguien pida acceso desde la página de inicio de sesión aparecerá aquí, y te avisaremos." />
        ) : (
          <Card>
            <Text variant="caption" tone="muted">Personas que pidieron una cuenta desde la página de inicio de sesión. Si no las conoces, recházalas.</Text>
            {requests.length > 1 ? (
              <Button icon="check" label={`Aprobar todas (${requests.length})`} busy={deciding === 'all'} disabled={deciding !== null} onPress={() => setConfirmAll(true)} />
            ) : null}
            {requests.map((r) => (
              <View key={r.id} style={{ gap: 6 }}>
                <Divider />
                <Text variant="label">{r.name}</Text>
                <Text variant="caption" tone="muted">{r.email} · {formatTimeAgo(r.createdAt).toLowerCase()}</Text>
                {r.message ? <Text variant="caption">«{r.message}»</Text> : null}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button label="Aprobar" busy={deciding === r.id} disabled={deciding !== null} onPress={() => void decide(r.id, r.name, 'approve')} style={{ flex: 1 }} />
                  <Button kind="secondary" label="Rechazar" disabled={deciding !== null} onPress={() => void decide(r.id, r.name, 'reject')} style={{ flex: 1 }} />
                </View>
              </View>
            ))}
          </Card>
        )
      ) : null}

      {tab === 'invites' ? (
        <>
          {data.invites.length === 0 ? (
            <Text tone="muted">No hay invitaciones pendientes.</Text>
          ) : (
            <Card>
              {data.invites.map((inv, i) => (
                <View key={inv.email}>
                  {i > 0 ? <Divider /> : null}
                  <ListItem
                    title={inv.email}
                    subtitle={`${inv.role === 'ADMIN' ? 'Administrador' : 'Miembro'} · vence el ${formatShortDate(inv.expiresAt.slice(0, 10))}`}
                    right={<Button kind="ghost" label="Cancelar" onPress={() => void authCall('/users/invites/cancel', { method: 'POST', body: { email: inv.email } }).then(reload)} />}
                  />
                </View>
              ))}
            </Card>
          )}
          <Button icon="plus" label="Invitar a alguien" onPress={() => setInviting(true)} />
        </>
      ) : null}

      <InviteSheet
        visible={inviting}
        onClose={() => setInviting(false)}
        onDone={(r, email) => {
          setInviting(false);
          reload();
          setLink({ title: `Invitación para ${email}`, url: r.link, emailed: r.emailed });
        }}
      />
      {selected ? (
        <UserSheet
          user={selected}
          isMe={selected.id === me?.user?.id}
          onClose={() => setSelected(null)}
          onChanged={(message) => {
            setSelected(null);
            reload();
            if (message) toast({ message });
          }}
          onLink={(url, emailed) => {
            setSelected(null);
            setLink({ title: `Restablecer contraseña de ${selected.name}`, url, emailed });
          }}
        />
      ) : null}
      {editingQuotas && data.aiQuotas ? (
        <QuotasSheet
          current={data.aiQuotas}
          onClose={() => setEditingQuotas(false)}
          onDone={() => {
            setEditingQuotas(false);
            reload();
            toast({ message: 'Límites de IA actualizados' });
          }}
        />
      ) : null}
      <ConfirmSheet
        visible={confirmAll}
        title={`¿Aprobar las ${requests.length} solicitudes?`}
        message="Cada persona recibe su invitación para crear su cuenta. Revisa antes que no haya alguien que no conozcas."
        confirmLabel="Aprobar todas"
        onClose={() => setConfirmAll(false)}
        onConfirm={() => void approveAll()}
      />
      <Sheet visible={bulk !== null} onClose={() => setBulk(null)} title="Invitaciones creadas">
        <Text variant="caption" tone="muted">Tu servidor no envió algunas por correo: comparte cada enlace con su persona, por un medio privado.</Text>
        {(bulk ?? []).map((b) => (
          <Card key={b.email} style={{ gap: 6 }}>
            <Text variant="label">{b.email}</Text>
            {b.emailed ? <Text variant="caption" tone="muted">Enviada por correo.</Text> : <CopyButton text={b.link} label="Copiar enlace" copiedLabel="Enlace copiado" />}
          </Card>
        ))}
      </Sheet>
      <Sheet visible={link !== null} onClose={() => setLink(null)} title={link?.title ?? ''}>
        {link?.emailed ? <Banner tone="accent">Le enviamos el enlace por correo. También puedes compartirlo tú.</Banner> : null}
        <Text variant="caption" tone="muted">Compártelo solo con esa persona, por un medio privado. Funciona una sola vez.</Text>
        <Card>
          <Text variant="caption">{link?.url}</Text>
        </Card>
        <CopyButton text={link?.url ?? ''} label="Copiar enlace" copiedLabel="Enlace copiado" />
        <Button kind="ghost" label="Compartir…" onPress={() => void Share.share({ message: link?.url ?? '' }).catch(() => undefined)} />
      </Sheet>
    </Screen>
  );
}

/** One account: name, email, role and whether it is active. */
function UserRow({ user: u, isMe, onPress }: { user: RemoteUser; isMe: boolean; onPress: () => void }) {
  const p = usePalette();
  const status = u.disabled ? 'Inactiva' : 'Activa';
  return (
    <ListItem
      title={`${u.name}${isMe ? ' (tú)' : ''}`}
      subtitle={[
        u.email,
        u.role === 'ADMIN' ? 'Administrador' : 'Miembro',
        u.plan === 'PLUS' ? 'Siena+' : null,
        u.aiBlocked ? 'IA bloqueada' : null,
        u.twoFactor ? '2 pasos' : null,
        u.aiUsed !== undefined ? `IA ${u.aiUsed}${u.aiLimit === null ? '' : `/${u.aiLimit}`}` : null,
        u.disabled ? null : (u.lastActiveAt ?? u.lastLoginAt) ? `Entró ${formatTimeAgo((u.lastActiveAt ?? u.lastLoginAt)!).toLowerCase()}` : 'Aún no entra',
      ]
        .filter(Boolean)
        .join(' · ')}
      accessibilityLabel={`${u.name}, ${status}. Editar`}
      right={
        <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: u.disabled ? p.surface2 : p.accentSoft }}>
          <Text variant="caption" style={{ color: u.disabled ? p.textMuted : p.accentInk, fontWeight: '700' }}>{status}</Text>
        </View>
      }
      onPress={onPress}
    />
  );
}

function InviteSheet({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: (r: { link: string; emailed: boolean }, email: string) => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'MEMBER' | 'ADMIN'>('MEMBER');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await authCall<{ link: string; emailed: boolean }>('/users/invites', { method: 'POST', body: { email: email.trim(), role } });
      onDone(r, email.trim());
      setEmail('');
      setRole('MEMBER');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Invitar a alguien">
      <Field label="Correo" hint="La persona elige su nombre y su contraseña con el enlace (vale 7 días).">
        <Input value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} placeholder="persona@correo.com" accessibilityLabel="Correo" />
      </Field>
      <Field label="Permisos">
        <ChipGroup>
          <Chip label="Miembro" selected={role === 'MEMBER'} onPress={() => setRole('MEMBER')} />
          <Chip label="Administrador" selected={role === 'ADMIN'} onPress={() => setRole('ADMIN')} />
        </ChipGroup>
      </Field>
      <Text variant="caption" tone="muted">Un administrador puede invitar y quitar personas. Nadie puede ver las finanzas de otros.</Text>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Crear invitación" busy={busy} disabled={!email.trim()} onPress={() => void send()} />
    </Sheet>
  );
}

/** Edit one account: name, email, permissions; reset link; inactivate/reactivate; remove. */
function UserSheet({
  user,
  isMe,
  onClose,
  onChanged,
  onLink,
}: {
  user: RemoteUser;
  isMe: boolean;
  onClose: () => void;
  onChanged: (message: string | null) => void;
  onLink: (url: string, emailed: boolean) => void;
}) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [role, setRole] = useState(user.role);
  const [plan, setPlan] = useState<'FREE' | 'PLUS'>(user.plan ?? 'FREE');
  const [planUntil, setPlanUntil] = useState(user.planUntil ?? '');
  const [aiQuota, setAiQuota] = useState(user.aiQuota === null || user.aiQuota === undefined ? '' : String(user.aiQuota));
  const [aiBlocked, setAiBlocked] = useState(!!user.aiBlocked);
  const { data: history } = useData(() => authCall<{ subscriptions: Subscription[] }>(`/users/${user.id}/subscriptions`).then((r) => r.subscriptions), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'delete' | 'disable' | null>(null);
  const act = (key: string, fn: () => Promise<unknown>, message: string) => {
    setBusy(key);
    setError(null);
    void fn()
      .then(() => onChanged(message))
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(null));
  };
  const changes = {
    ...(name.trim() && name.trim() !== user.name ? { name: name.trim() } : {}),
    ...(email.trim() && email.trim().toLowerCase() !== user.email ? { email: email.trim() } : {}),
    ...(role !== user.role ? { role } : {}),
    ...(plan !== (user.plan ?? 'FREE') ? { plan } : {}),
    ...(plan === 'PLUS' && planUntil.trim() !== (user.planUntil ?? '') ? { planUntil: planUntil.trim() || null } : {}),
    ...(aiQuota.trim() !== (user.aiQuota === null || user.aiQuota === undefined ? '' : String(user.aiQuota)) ? { aiQuota: aiQuota.trim() === '' ? null : Number(aiQuota.trim()) } : {}),
    ...(aiBlocked !== !!user.aiBlocked ? { aiBlocked } : {}),
  };
  const quotaInvalid = aiQuota.trim() !== '' && !/^\d{1,6}$/.test(aiQuota.trim());
  const untilInvalid = plan === 'PLUS' && planUntil.trim() !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(planUntil.trim());
  const dirty = Object.keys(changes).length > 0;

  return (
    <Sheet visible onClose={onClose} title={isMe ? `${user.name} (tú)` : user.name}>
      <Text variant="caption" tone="muted">
        {user.disabled ? 'Cuenta inactiva' : 'Cuenta activa'} · creada el {formatShortDate(user.createdAt.slice(0, 10))}
        {(user.lastActiveAt ?? user.lastLoginAt) ? ` · entró ${formatTimeAgo((user.lastActiveAt ?? user.lastLoginAt)!).toLowerCase()}` : ''}
        {user.twoFactor ? ' · verificación en 2 pasos' : ''}
      </Text>
      {isMe ? <Text variant="caption" tone="muted">Es tu cuenta: tu contraseña y tu verificación se cambian en Mi cuenta.</Text> : null}
      <Field label="Nombre">
        <Input value={name} onChangeText={setName} accessibilityLabel="Nombre del usuario" maxLength={60} />
      </Field>
      <Field label="Correo" hint={isMe ? undefined : 'Es con el que entra. Le avisaremos al correo anterior.'}>
        <Input value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} accessibilityLabel="Correo del usuario" />
      </Field>
      {!isMe ? (
        <Field label="Permisos">
          <ChipGroup>
            <Chip label="Miembro" selected={role === 'MEMBER'} onPress={() => setRole('MEMBER')} />
            <Chip label="Administrador" selected={role === 'ADMIN'} onPress={() => setRole('ADMIN')} />
          </ChipGroup>
        </Field>
      ) : null}
      <Field label="Plan" hint={user.aiUsed !== undefined ? `IA este mes: ${user.aiUsed}${user.aiLimit === null ? ' (sin límite)' : ` de ${user.aiLimit} usos`}` : undefined}>
        <ChipGroup>
          <Chip label="Gratis" selected={plan === 'FREE'} onPress={() => setPlan('FREE')} />
          <Chip label="Siena+" selected={plan === 'PLUS'} onPress={() => setPlan('PLUS')} />
        </ChipGroup>
      </Field>
      {plan === 'PLUS' ? (
        <Field label="Siena+ hasta (opcional)" hint="AAAA-MM-DD. Vacío: sin fecha de fin." error={untilInvalid ? 'Usa el formato AAAA-MM-DD' : undefined}>
          <Input value={planUntil} onChangeText={setPlanUntil} placeholder="2026-12-31" autoCapitalize="none" accessibilityLabel="Siena+ hasta" />
        </Field>
      ) : null}
      {history && history.length > 0 ? (
        <Card style={{ gap: 4 }}>
          <Text variant="label" tone="muted">Historial de Siena+</Text>
          {history.slice(0, 6).map((h) => (
            <Text key={h.id} variant="caption" tone={h.status === 'CANCELED' ? 'faint' : 'muted'}>
              {SOURCE_LABEL[h.source]}
              {h.ref ? ` ${h.ref}` : ''} · {dayWithYear(h.startsOn)} → {h.endsOn ? dayWithYear(h.endsOn) : 'sin fin'}
              {h.status === 'CANCELED' ? ' · cancelado' : ''}
            </Text>
          ))}
        </Card>
      ) : null}
      {role !== 'ADMIN' ? (
        <Row style={{ justifyContent: 'space-between' }} gap={space.md}>
          <View style={{ flex: 1 }}>
            <Text>Puede usar la IA</Text>
            <Text variant="caption" tone="muted">{aiBlocked ? 'Bloqueada: sus funciones con IA se ven con candado y el servidor las rechaza.' : 'Registro por frase, recibos, estados de cuenta en PDF y el asistente, con su límite del mes.'}</Text>
          </View>
          <Toggle value={!aiBlocked} onValueChange={(v) => setAiBlocked(!v)} accessibilityLabel="Puede usar la IA" />
        </Row>
      ) : null}
      {role !== 'ADMIN' && !aiBlocked ? (
        <Field label="Límite de IA propio (opcional)" hint="Usos al mes solo para esta cuenta. Vacío: el de su plan." error={quotaInvalid ? 'Escribe un número entero' : undefined}>
          <Input value={aiQuota} onChangeText={setAiQuota} keyboardType="number-pad" placeholder="Del plan" accessibilityLabel="Límite de IA propio" />
        </Field>
      ) : null}
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Guardar cambios" busy={busy === 'save'} disabled={!dirty || quotaInvalid || untilInvalid || busy !== null} onPress={() => act('save', () => authCall(`/users/${user.id}`, { method: 'PATCH', body: changes }), 'Cambios guardados')} />

      {!isMe ? (
        <>
          <Divider />
          <Button
            kind="secondary"
            label="Enlace para restablecer contraseña"
            disabled={user.disabled || busy !== null}
            onPress={() =>
              void authCall<{ link: string; emailed: boolean }>(`/users/${user.id}/reset-link`, { method: 'POST' })
                .then((r) => onLink(r.link, r.emailed))
                .catch((e: unknown) => setError(errorMessage(e)))
            }
          />
          <Row gap={space.sm}>
            {user.disabled ? (
              <Button
                label="Reactivar"
                busy={busy === 'enable'}
                disabled={busy !== null}
                onPress={() => act('enable', () => authCall(`/users/${user.id}`, { method: 'PATCH', body: { disabled: false } }), `${user.name} puede volver a entrar`)}
                style={{ flex: 1 }}
              />
            ) : (
              <Button kind="secondary" label="Inactivar" disabled={busy !== null} onPress={() => setConfirm('disable')} style={{ flex: 1 }} />
            )}
            <Button kind="danger" label="Eliminar" disabled={busy !== null} onPress={() => setConfirm('delete')} style={{ flex: 1 }} />
          </Row>
        </>
      ) : null}
      <ConfirmSheet
        visible={confirm === 'disable'}
        title={`¿Inactivar a ${user.name}?`}
        message="No podrá entrar y se cierran sus sesiones. Sus datos se conservan: al reactivarla, entra y los encuentra igual."
        confirmLabel="Inactivar"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          act('disable', () => authCall(`/users/${user.id}`, { method: 'PATCH', body: { disabled: true } }), 'Cuenta inactivada y sesiones cerradas');
        }}
      />
      <ConfirmSheet
        visible={confirm === 'delete'}
        title={`¿Eliminar la cuenta de ${user.name}?`}
        message="Se cierran sus sesiones y se borran del servidor sus datos, sus espacios compartidos y sus compras pendientes. Lo que tenga en sus propios dispositivos no se toca. No se puede deshacer; si solo quieres pausarla, mejor inactívala."
        confirmLabel="Eliminar"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          act('delete', () => authCall(`/users/${user.id}`, { method: 'DELETE' }), 'Cuenta eliminada');
        }}
      />
    </Sheet>
  );
}
