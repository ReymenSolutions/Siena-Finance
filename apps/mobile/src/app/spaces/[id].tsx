import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { errorMessage } from '../../data/errors';
import { formatTimeAgo } from '../../data/format';
import { useData, useReady } from '../../data/session';
import type { SpaceMember, SpaceRole } from '../../features/spaces';
import { createInvite, leaveSharedSpace, removeMember, setMemberRole, spaceMembers } from '../../features/spaces';
import { syncState } from '../../features/sync';
import { CopyButton } from '../../ui/copy-button';
import { ConfirmSheet, hapticSuccess, useToast } from '../../ui/feedback';
import { QrCode } from '../../ui/QrCode';
import { Banner, Button, Card, Divider, ListItem, LoadFailed, Loading, Row, Screen, SectionTitle, Segmented, Text } from '../../ui/primitives';

export default function SpaceDetail() {
  const session = useReady();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string; invite?: string }>();
  const [version, setVersion] = useState(0);
  const { data, error: loadError, reload: reloadData } = useData(async () => {
    const workspace = (await session.listWorkspaces()).find((w) => w.id === id) ?? null;
    const members = workspace ? await spaceMembers(id).catch(() => null) : null;
    return { workspace, members };
  }, [id, version]);
  const [invite, setInvite] = useState<{ message: string; code: string } | null>(null);
  const [inviteRole, setInviteRole] = useState<SpaceRole>('EDITOR');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'remove'; member: SpaceMember } | { kind: 'leave' } | null>(null);

  if (loadError) return <Screen back title="Espacio"><Banner tone="negative">{errorMessage(loadError)}</Banner></Screen>;
  if (!data) return <Screen back title="Espacio">{loadError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const w = data.workspace;
  if (!w) return <Screen back title="Espacio"><Text>Este espacio ya no está en este dispositivo.</Text></Screen>;
  const me = data.members?.find((m) => m.you);
  const state = syncState(w.id);

  const makeInvite = async () => {
    setBusy(true);
    setError(null);
    try {
      const { message, invite: code } = await createInvite(w, inviteRole);
      setInvite({ message, code });
      if (Platform.OS === 'web') {
        // The browser may refuse clipboard access; the text stays visible below.
        if (await Clipboard.setStringAsync(message).catch(() => false)) toast({ message: 'Invitación copiada' });
      } else {
        await Share.share({ message });
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title={w.name}>
      <Card>
        <Text variant="label" tone="muted">Espacio compartido · {w.baseCurrency}{me && me.role === 'VIEWER' ? ' · solo lectura' : ''}</Text>
        <Text variant="caption" tone="muted">
          {state.lastSyncAt ? `Sincronizado ${formatTimeAgo(state.lastSyncAt).toLowerCase()}. ` : ''}Cifrado de extremo a extremo: el servidor no puede leerlo.
        </Text>
        {w.id !== session.workspace.id ? <Button label="Abrir este espacio" onPress={() => void session.switchWorkspace(w.id).then(() => router.dismissTo('/'))} /> : null}
      </Card>

      <SectionTitle title="Personas" />
      <Card>
        {data.members === null ? <Text tone="muted">Sin conexión con el servidor del espacio.</Text> : null}
        {data.members?.map((m, i) => (
          <View key={m.deviceId}>
            {i > 0 ? <Divider /> : null}
            <ListItem
              title={`${m.name}${m.you ? ' (tú)' : ''}`}
              subtitle={`${m.creator ? 'Creó el espacio' : m.role === 'VIEWER' ? 'Solo puede ver' : 'Puede editar'} · desde ${formatTimeAgo(m.joinedAt).toLowerCase()}`}
              right={me?.creator && !m.you ? <Button kind="ghost" label="Quitar" onPress={() => setConfirm({ kind: 'remove', member: m })} /> : undefined}
            />
            {me?.creator && !m.creator ? (
              <Row style={{ justifyContent: 'flex-end' }}>
                <Button
                  kind="ghost"
                  label={m.role === 'VIEWER' ? 'Permitir editar' : 'Hacer solo lectura'}
                  onPress={() => void setMemberRole(w.id, m.deviceId, m.role === 'VIEWER' ? 'EDITOR' : 'VIEWER').then(() => setVersion((v) => v + 1), (e: unknown) => setError(errorMessage(e)))}
                />
              </Row>
            ) : null}
          </View>
        ))}
      </Card>

      {me?.creator ? (
        <Card>
          <Text variant="heading">Invitar a alguien</Text>
          <Text variant="caption" tone="muted">Genera un mensaje para enviarlo por WhatsApp o iMessage. Sirve una sola vez durante 7 días e incluye la llave del espacio: envíalo solo a esa persona.</Text>
          <Segmented options={[{ value: 'EDITOR', label: 'Puede editar' }, { value: 'VIEWER', label: 'Solo ver' }]} value={inviteRole} onChange={setInviteRole} />
          <Button icon="plus" label="Crear invitación" busy={busy} onPress={() => void makeInvite()} />
          {invite ? (
            <>
              <Text variant="caption" tone="muted">Si están juntos, que escanee este código desde Unirme con una invitación:</Text>
              <QrCode value={invite.code} label="Código QR de la invitación" />
              <Text variant="caption">{invite.message}</Text>
              <CopyButton text={invite.message} label="Copiar invitación" copiedLabel="Invitación copiada" />
            </>
          ) : null}
        </Card>
      ) : null}
      {error ? <Banner tone="negative">{error}</Banner> : null}
      {!me?.creator ? <Button kind="ghost" label="Salir del espacio" onPress={() => setConfirm({ kind: 'leave' })} /> : null}

      <ConfirmSheet
        visible={confirm !== null}
        title={confirm?.kind === 'remove' ? `¿Quitar a ${confirm.member.name}?` : '¿Salir del espacio?'}
        message={
          confirm?.kind === 'remove'
            ? 'Su teléfono deja de sincronizar este espacio de inmediato. Lo que ya descargó sigue en su teléfono.'
            : 'Dejarás de ver y sincronizar este espacio en este dispositivo. Las demás personas lo conservan.'
        }
        confirmLabel={confirm?.kind === 'remove' ? 'Quitar' : 'Salir'}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          const c = confirm;
          setConfirm(null);
          try {
            if (c?.kind === 'remove') {
              await removeMember(w.id, c.member.deviceId);
              setVersion((v) => v + 1);
            } else if (c?.kind === 'leave') {
              await leaveSharedSpace(session, w.id);
              hapticSuccess();
              router.dismissTo('/');
            }
          } catch (e) {
            setError(errorMessage(e));
          }
        }}
      />
    </Screen>
  );
}
