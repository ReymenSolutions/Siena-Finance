import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Share, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatShortDate, formatTimeAgo } from '../data/format';
import { useData } from '../data/session';
import type { RemoteUser } from '../features/shortcuts-relay';
import { authCall } from '../features/shortcuts-relay';
import { ConfirmSheet, Sheet, useToast } from '../ui/feedback';
import { Banner, Button, Card, Chip, ChipGroup, Divider, Field, Input, ListItem, Loading, Screen, SectionTitle, Text } from '../ui/primitives';

interface UsersResponse {
  users: RemoteUser[];
  invites: { email: string; role: 'ADMIN' | 'MEMBER'; expiresAt: string; createdAt: string }[];
  /** «Solicitar acceso» from the sign-in page, waiting for an admin. */
  requests?: { id: string; email: string; name: string; message: string | null; createdAt: string }[];
  mail: boolean;
}

/**
 * «Usuarios» (administrators): invite people to the server, see who has an
 * account, disable or remove accounts and hand out reset links. An admin
 * manages access only: everyone's finances stay private to them.
 */
export default function Users() {
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const { data, error } = useData(() => authCall<UsersResponse>('/users'), [version]);
  const { data: me } = useData(() => authCall<{ user: RemoteUser | null }>('/me'), []);
  const [inviting, setInviting] = useState(false);
  const [selected, setSelected] = useState<RemoteUser | null>(null);
  const [link, setLink] = useState<{ title: string; url: string; emailed: boolean } | null>(null);
  const reload = () => setVersion((v) => v + 1);
  const [deciding, setDeciding] = useState<string | null>(null);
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
  if (!data) return <Screen back title="Usuarios"><Loading /></Screen>;

  return (
    <Screen back title="Usuarios">
      <Text tone="muted">Cada persona tiene su propia cuenta y sus propios datos. Como administrador das y quitas acceso, pero no puedes ver las finanzas de nadie.</Text>
      <Button icon="plus" label="Invitar a alguien" onPress={() => setInviting(true)} />
      {!data.mail ? <Banner tone="warning">Tu servidor no envía correos (SIENA_SMTP_URL). Comparte tú los enlaces de invitación y de restablecimiento.</Banner> : null}

      {data.requests && data.requests.length > 0 ? (
        <>
          <SectionTitle title="Solicitudes de acceso" />
          <Card>
            <Text variant="caption" tone="muted">Personas que pidieron una cuenta desde la página de inicio de sesión. Si no las conoces, recházalas.</Text>
            {data.requests.map((r) => (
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
        </>
      ) : null}

      <SectionTitle title={`${data.users.length} ${data.users.length === 1 ? 'cuenta' : 'cuentas'}`} />
      <Card>
        {data.users.map((u, i) => (
          <View key={u.id}>
            {i > 0 ? <Divider /> : null}
            <ListItem
              title={`${u.name}${u.id === me?.user?.id ? ' (tú)' : ''}`}
              subtitle={[u.email, u.role === 'ADMIN' ? 'Administrador' : 'Miembro', u.twoFactor ? '2 pasos' : null, u.disabled ? 'Desactivada' : u.lastLoginAt ? `Entró ${formatTimeAgo(u.lastLoginAt).toLowerCase()}` : 'Aún no entra'].filter(Boolean).join(' · ')}
              onPress={() => setSelected(u)}
            />
          </View>
        ))}
      </Card>

      {data.invites.length > 0 ? (
        <>
          <SectionTitle title="Invitaciones pendientes" />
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
      <Sheet visible={link !== null} onClose={() => setLink(null)} title={link?.title ?? ''}>
        {link?.emailed ? <Banner tone="accent">Le enviamos el enlace por correo. También puedes compartirlo tú.</Banner> : null}
        <Text variant="caption" tone="muted">Compártelo solo con esa persona, por un medio privado. Funciona una sola vez.</Text>
        <Card>
          <Text variant="caption">{link?.url}</Text>
        </Card>
        <Button kind="secondary" label="Copiar enlace" onPress={() => void Clipboard.setStringAsync(link?.url ?? '').then(() => toast({ message: 'Enlace copiado' }))} />
        <Button kind="ghost" label="Compartir…" onPress={() => void Share.share({ message: link?.url ?? '' }).catch(() => undefined)} />
      </Sheet>
    </Screen>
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
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const act = (fn: () => Promise<unknown>, message: string) => () =>
    void fn()
      .then(() => onChanged(message))
      .catch((e: unknown) => setError(errorMessage(e)));
  return (
    <Sheet visible onClose={onClose} title={user.name}>
      <Text tone="muted">{user.email}</Text>
      {isMe ? <Text variant="caption" tone="muted">Es tu cuenta: cambia tu contraseña o tu verificación en Mi cuenta.</Text> : null}
      {!isMe ? (
        <>
          <Button
            kind="secondary"
            label={user.role === 'ADMIN' ? 'Quitar permisos de administrador' : 'Hacer administrador'}
            onPress={act(() => authCall(`/users/${user.id}`, { method: 'PATCH', body: { role: user.role === 'ADMIN' ? 'MEMBER' : 'ADMIN' } }), 'Permisos actualizados')}
          />
          <Button
            kind="secondary"
            label="Enlace para restablecer contraseña"
            onPress={() =>
              void authCall<{ link: string; emailed: boolean }>(`/users/${user.id}/reset-link`, { method: 'POST' })
                .then((r) => onLink(r.link, r.emailed))
                .catch((e: unknown) => setError(errorMessage(e)))
            }
          />
          <Button
            kind="secondary"
            label={user.disabled ? 'Reactivar cuenta' : 'Desactivar cuenta'}
            onPress={act(() => authCall(`/users/${user.id}`, { method: 'PATCH', body: { disabled: !user.disabled } }), user.disabled ? 'Cuenta reactivada' : 'Cuenta desactivada y sesiones cerradas')}
          />
          <Button kind="danger" label="Eliminar cuenta" onPress={() => setConfirmDelete(true)} />
        </>
      ) : null}
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <ConfirmSheet
        visible={confirmDelete}
        title={`¿Eliminar la cuenta de ${user.name}?`}
        message="Se cierran sus sesiones y se borran del servidor su copia cifrada, sus espacios compartidos y sus compras pendientes. Lo que tenga en sus propios dispositivos no se toca. No se puede deshacer."
        confirmLabel="Eliminar"
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          act(() => authCall(`/users/${user.id}`, { method: 'DELETE' }), 'Cuenta eliminada')();
        }}
      />
    </Sheet>
  );
}
