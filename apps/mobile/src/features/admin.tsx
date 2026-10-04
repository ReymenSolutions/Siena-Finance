import { useEffect, useState } from 'react';
import { errorMessage } from '../data/errors';
import { Sheet, useToast } from '../ui/feedback';
import { Banner, Button, Field, Input, ListItem, Text, Toggle } from '../ui/primitives';
import { setAiPausedKnown, useAiPaused } from './ai-status';
import { authCall } from './shortcuts-relay';

/** Administration pieces shared by «Administración» and «Usuarios». */

/**
 * Admins: pause the AI for everyone on this server (costs under control while
 * starting). While paused the server refuses every AI call and the app shows
 * AI features dimmed with a lock; nothing else changes.
 */
export function AiPauseRow() {
  const paused = useAiPaused();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const change = async (next: boolean) => {
    setBusy(true);
    try {
      await authCall('/settings/ai-pause', { method: 'PUT', body: { paused: next } });
      setAiPausedKnown(next);
      toast({ message: next ? 'IA en pausa para todos' : 'IA reanudada' });
    } catch (e) {
      toast({ message: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <ListItem
      title="Pausar IA para todos"
      subtitle={paused ? 'En pausa: nadie puede usar funciones con IA (recibos, asistente, interpretar frases). No se gasta nada.' : 'Activa: cada cuenta usa su límite del mes. Páusala para controlar costos.'}
      right={<Toggle value={paused} disabled={busy} onValueChange={(v) => void change(v)} accessibilityLabel="Pausar IA para todos" />}
    />
  );
}

/**
 * «Enviar invitaciones por correo»: on, invitations (and approved requests, and
 * reset links an admin makes) go out by email by themselves; off, the admin
 * copies each link and shares it.
 */
export function InvitesByMailRow() {
  const toast = useToast();
  type MailSettings = { available: boolean; invites: boolean; autoApprove: boolean; approved?: number };
  const [state, setState] = useState<MailSettings | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void authCall<MailSettings>('/settings/mail')
      .then((s) => alive && setState(s))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!state) return null;
  const change = async (patch: { invites?: boolean; autoApprove?: boolean }, message: (r: MailSettings) => string) => {
    const before = state;
    setBusy(true);
    setState({ ...state, ...patch, ...(patch.invites === false ? { autoApprove: false } : {}) });
    try {
      const r = await authCall<MailSettings>('/settings/mail', { method: 'PUT', body: patch });
      setState(r);
      toast({ message: message(r) });
    } catch (e) {
      setState(before);
      toast({ message: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <ListItem
        title="Enviar invitaciones por correo"
        subtitle={
          !state.available
            ? 'Tu servidor no tiene correo configurado: tú compartes los enlaces.'
            : state.invites
              ? 'Al invitar o aprobar a alguien, le llega por correo su enlace para crear su contraseña.'
              : 'Apagado: al invitar o aprobar, tú copias el enlace y se lo compartes.'
        }
        right={
          <Toggle
            value={state.invites}
            disabled={busy || !state.available}
            onValueChange={(v) => void change({ invites: v }, () => (v ? 'Las invitaciones se enviarán por correo' : 'Tú compartirás los enlaces de invitación'))}
            accessibilityLabel="Enviar invitaciones por correo"
          />
        }
      />
      {state.invites ? (
        <ListItem
          title="Aprobar solicitudes solas"
          subtitle={
            state.autoApprove
              ? 'Quien pida acceso desde la página de inicio de sesión recibe su invitación por correo al momento, sin esperar a que la apruebes.'
              : 'Apagado: revisas y apruebas cada solicitud.'
          }
          right={
            <Toggle
              value={state.autoApprove}
              disabled={busy}
              onValueChange={(v) =>
                void change({ autoApprove: v }, (r) =>
                  v ? `Las solicitudes se aprobarán solas${r.approved ? ` · ${r.approved} pendientes aprobadas` : ''}` : 'Revisarás cada solicitud',
                )
              }
              accessibilityLabel="Aprobar solicitudes solas"
            />
          }
        />
      ) : null}
    </>
  );
}

/**
 * «Registro abierto»: anyone can create an account from the sign-in page (no
 * approval), with the AI uses a month you choose for them. Off by default.
 */
export function OpenSignupRow() {
  const toast = useToast();
  const [state, setState] = useState<{ open: boolean; aiQuota: number | null } | null>(null);
  const [quota, setQuota] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void authCall<{ open: boolean; aiQuota: number | null }>('/settings/signup')
      .then((s) => {
        if (!alive) return;
        setState(s);
        setQuota(s.aiQuota === null ? '' : String(s.aiQuota));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!state) return null;
  const save = async (open: boolean, message: string) => {
    setBusy(true);
    try {
      const q = quota.trim();
      const r = await authCall<{ open: boolean; aiQuota: number | null }>('/settings/signup', { method: 'PUT', body: { open, aiQuota: q === '' ? null : Number(q) } });
      setState(r);
      toast({ message });
    } catch (e) {
      toast({ message: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const quotaChanged = quota.trim() !== (state.aiQuota === null ? '' : String(state.aiQuota));
  return (
    <>
      <ListItem
        title="Registro abierto"
        subtitle={
          state.open
            ? 'Cualquiera puede crear su cuenta desde la página de inicio de sesión, sin que la apruebes.'
            : 'Cerrado: para entrar hace falta una invitación, un enlace de grupo o que apruebes su solicitud.'
        }
        right={<Toggle value={state.open} disabled={busy} onValueChange={(v) => void save(v, v ? 'Registro abierto' : 'Registro cerrado')} accessibilityLabel="Registro abierto" />}
      />
      {state.open ? (
        <Field label="Usos de IA al mes para quien se registre así" hint="Vacío: lo del plan gratis.">
          <Input value={quota} onChangeText={setQuota} keyboardType="number-pad" placeholder="Del plan" accessibilityLabel="Usos de IA al mes del registro abierto" />
        </Field>
      ) : null}
      {state.open && quotaChanged ? <Button kind="secondary" label="Guardar límite" busy={busy} disabled={!/^\d{0,5}$/.test(quota.trim())} onPress={() => void save(true, 'Límite guardado')} /> : null}
    </>
  );
}

/** The AI uses a month of each plan on this server (admins are never limited). */
export function QuotasSheet({ current, onClose, onDone }: { current: { free: number; plus: number }; onClose: () => void; onDone: () => void }) {
  const [free, setFree] = useState(String(current.free));
  const [plus, setPlus] = useState(String(current.plus));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = /^\d{1,6}$/.test(free.trim()) && /^\d{1,6}$/.test(plus.trim());
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await authCall('/settings/ai', { method: 'PUT', body: { free: Number(free.trim()), plus: Number(plus.trim()) } });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible onClose={onClose} title="Límites de IA">
      <Text variant="caption" tone="muted">
        Usos de IA al mes por cuenta. Una frase o una pregunta cuenta 1, un recibo 2 y un estado de cuenta en PDF 5. Se reinician el día 1. Los administradores no tienen límite.
      </Text>
      <Field label="Plan gratis">
        <Input value={free} onChangeText={setFree} keyboardType="number-pad" accessibilityLabel="Usos al mes del plan gratis" />
      </Field>
      <Field label="Siena+">
        <Input value={plus} onChangeText={setPlus} keyboardType="number-pad" accessibilityLabel="Usos al mes de Siena+" />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Guardar" busy={busy} disabled={!valid || busy} onPress={() => void save()} />
    </Sheet>
  );
}
