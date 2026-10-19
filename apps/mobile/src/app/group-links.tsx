import { useState } from 'react';
import { Share, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatShortDate } from '../data/format';
import { useData } from '../data/session';
import { authCall } from '../features/shortcuts-relay';
import { CopyButton } from '../ui/copy-button';
import { ConfirmSheet, Sheet, useToast } from '../ui/feedback';
import { Banner, Button, Card, Chip, ChipGroup, Divider, EmptyState, Field, Input, LoadFailed, Loading, ProgressBar, Row, Screen, Text } from '../ui/primitives';
import { space, usePalette } from '../ui/theme';

interface GroupLink {
  token: string;
  link: string;
  note: string | null;
  maxUses: number;
  uses: number;
  aiQuota: number | null;
  expiresAt: string;
  createdAt: string;
  active: boolean;
  disabled: boolean;
}

/**
 * «Enlaces de invitación» (administrators): one link for many people (a
 * Facebook group). Each one creates accounts by itself, up to its cap and
 * until its date, with the AI uses a month you choose; turn it off anytime.
 */
export default function GroupLinks() {
  const p = usePalette();
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const { data, error, reload: reloadData } = useData(() => authCall<{ links: GroupLink[]; mail: boolean }>('/group-invites'), [version]);
  const [creating, setCreating] = useState(false);
  const [disabling, setDisabling] = useState<GroupLink | null>(null);
  const reload = () => setVersion((v) => v + 1);

  if (error) return <Screen back title="Enlaces de invitación"><Banner tone="negative">{errorMessage(error)}</Banner></Screen>;
  if (!data) return <Screen back title="Enlaces de invitación">{error ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;

  return (
    <Screen back title="Enlaces de invitación">
      <Text tone="muted">
        Un solo enlace para compartir en un grupo: quien lo abra crea su cuenta sin que tengas que aprobarla. Se cierra solo al llenarse el cupo o al vencer.
      </Text>
      {data.mail ? (
        <Text variant="caption" tone="muted">Cada persona confirma su correo antes de que se cree su cuenta.</Text>
      ) : (
        <Banner tone="warning">Tu servidor no envía correos: las cuentas se crean sin confirmar el correo.</Banner>
      )}
      <Button icon="plus" label="Crear enlace" onPress={() => setCreating(true)} />
      {data.links.length === 0 ? (
        <EmptyState title="Sin enlaces" message="Crea uno, cópialo y compártelo en tu grupo." />
      ) : (
        data.links.map((g) => {
          const status = g.disabled ? 'Desactivado' : g.uses >= g.maxUses ? 'Cupo lleno' : g.active ? 'Activo' : 'Vencido';
          return (
            <Card key={g.token} style={{ gap: space.sm, opacity: g.active ? 1 : 0.6 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="heading" style={{ flex: 1 }}>{g.note || 'Enlace de invitación'}</Text>
                <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: g.active ? p.accentSoft : p.surface2 }}>
                  <Text variant="caption" style={{ fontWeight: '700', color: g.active ? p.accentInk : p.textMuted }}>{status}</Text>
                </View>
              </Row>
              <ProgressBar value={g.maxUses ? g.uses / g.maxUses : 0} />
              <Text variant="caption" tone="muted">
                {g.uses} de {g.maxUses} cuentas · vence el {formatShortDate(g.expiresAt.slice(0, 10))} · IA: {g.aiQuota === null ? 'la del plan gratis' : `${g.aiQuota} usos al mes`}
              </Text>
              {g.active ? (
                <>
                  <Card style={{ padding: space.sm }}>
                    <Text variant="caption">{g.link}</Text>
                  </Card>
                  <Row gap={space.sm}>
                    <View style={{ flex: 1 }}>
                      <CopyButton text={g.link} label="Copiar enlace" copiedLabel="Enlace copiado" />
                    </View>
                    <Button kind="secondary" label="Compartir…" onPress={() => void Share.share({ message: `Prueba Siena, una app para llevar tus finanzas. Crea tu cuenta aquí: ${g.link}` }).catch(() => undefined)} style={{ flex: 1 }} />
                  </Row>
                  <Button kind="ghost" label="Desactivar" onPress={() => setDisabling(g)} />
                </>
              ) : null}
            </Card>
          );
        })
      )}
      {creating ? (
        <CreateSheet
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            reload();
            toast({ message: 'Enlace creado: cópialo y compártelo' });
          }}
        />
      ) : null}
      <ConfirmSheet
        visible={disabling !== null}
        title="¿Desactivar el enlace?"
        message="Ya no creará cuentas. Las que se crearon con él siguen igual."
        confirmLabel="Desactivar"
        onClose={() => setDisabling(null)}
        onConfirm={() => {
          const g = disabling!;
          setDisabling(null);
          void authCall(`/group-invites/${g.token}`, { method: 'DELETE' })
            .then(() => (toast({ message: 'Enlace desactivado' }), reload()))
            .catch((e: unknown) => toast({ message: errorMessage(e) }));
        }}
      />
    </Screen>
  );
}

function CreateSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [maxUses, setMaxUses] = useState('50');
  const [days, setDays] = useState(14);
  const [aiQuota, setAiQuota] = useState('10');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = /^\d{1,4}$/.test(maxUses.trim()) && Number(maxUses) > 0 && (aiQuota.trim() === '' || /^\d{1,5}$/.test(aiQuota.trim()));
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await authCall('/group-invites', { method: 'POST', body: { note: note.trim() || null, maxUses: Number(maxUses), days, aiQuota: aiQuota.trim() === '' ? null : Number(aiQuota) } });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible onClose={onClose} title="Crear enlace">
      <Field label="Nombre (solo lo ves tú)">
        <Input value={note} onChangeText={setNote} placeholder="Ej. Grupo de Facebook de finanzas" maxLength={80} accessibilityLabel="Nombre del enlace" />
      </Field>
      <Field label="Cupo de cuentas" hint="Al llegar a este número, el enlace se cierra solo.">
        <Input value={maxUses} onChangeText={setMaxUses} keyboardType="number-pad" accessibilityLabel="Cupo de cuentas" />
      </Field>
      <Field label="Vence en">
        <ChipGroup>
          {[7, 14, 30, 60].map((d) => (
            <Chip key={d} label={`${d} días`} selected={days === d} onPress={() => setDays(d)} />
          ))}
        </ChipGroup>
      </Field>
      <Field label="Usos de IA al mes para estas cuentas" hint="Para controlar el costo con gente nueva. Vacío: lo del plan gratis.">
        <Input value={aiQuota} onChangeText={setAiQuota} keyboardType="number-pad" placeholder="Del plan" accessibilityLabel="Usos de IA al mes" />
      </Field>
      <Divider />
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Crear enlace" busy={busy} disabled={!valid || busy} onPress={() => void create()} />
    </Sheet>
  );
}
