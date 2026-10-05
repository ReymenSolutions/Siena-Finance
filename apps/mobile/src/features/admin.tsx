import { useEffect, useState } from 'react';
import { errorMessage } from '../data/errors';
import { Sheet, useToast } from '../ui/feedback';
import { Banner, Button, Card, Divider, Field, Input, ListItem, Text, Toggle } from '../ui/primitives';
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
 * «Probar la IA»: one minimal real request to Anthropic. It says in plain words whether the key, the balance, the
 * model and the server's connection work, or which of them does not.
 */
export function AiTestRow() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await authCall<{ ok: boolean; message: string }>('/settings/ai-test', { method: 'POST' });
      setResult({ ok: r.ok, message: r.message });
    } catch (e) {
      setResult({ ok: false, message: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <ListItem
        title={busy ? 'Probando la IA…' : 'Probar la IA'}
        subtitle="Hace una consulta mínima a Anthropic para comprobar la clave, el saldo y el modelo"
        disabled={busy}
        onPress={() => void run()}
      />
      {result ? <Banner tone={result.ok ? 'accent' : 'negative'}>{result.message}</Banner> : null}
    </>
  );
}

interface AiStats {
  month: string;
  resetsOn: string;
  uses: number;
  accounts: number;
  top: { email: string; used: number }[];
  calls: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number | null;
}

const compact = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)} M` : n >= 1000 ? `${(n / 1000).toFixed(1)} mil` : String(n));

/**
 * What the AI did this month: uses (what the accounts' allowances count), who uses it most, and the tokens the
 * server really spent with an estimated cost. The balance itself lives only in Anthropic's console.
 */
export function AiStatsRows() {
  const [stats, setStats] = useState<AiStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    authCall<AiStats>('/settings/ai-stats').then(setStats, (e) => setError(errorMessage(e)));
  }, []);
  const load = () => {
    setBusy(true);
    authCall<AiStats>('/settings/ai-stats')
      .then(
        (r) => {
          setError(null);
          setStats(r);
          toast({ message: 'Uso de IA actualizado' });
        },
        (e) => setError(errorMessage(e)),
      )
      .finally(() => setBusy(false));
  };
  if (error) return <ListItem title="No se pudo cargar el uso de IA" subtitle={`${error} Toca para reintentar.`} onPress={load} />;
  if (!stats) return <ListItem title="Uso de IA este mes" subtitle="Cargando…" />;
  const cost = stats.estimatedUsd == null ? (stats.calls > 0 ? 'costo no estimable para este modelo' : 'sin consultas todavía') : `≈ US$ ${stats.estimatedUsd.toFixed(2)}`;
  return (
    <>
      <ListItem
        title={busy ? 'Actualizando…' : 'Uso de IA este mes'}
        subtitle={`${stats.uses} usos de ${stats.accounts} ${stats.accounts === 1 ? 'cuenta' : 'cuentas'} · ${stats.calls} consultas a Anthropic · se reinicia el ${stats.resetsOn}`}
        disabled={busy}
        onPress={load}
      />
      <ListItem
        title={`Gasto estimado: ${cost}`}
        subtitle={`${compact(stats.inputTokens)} tokens de entrada · ${compact(stats.outputTokens)} de salida. Es una estimación; el saldo real está en console.anthropic.com → Billing.`}
      />
      {stats.top.length > 0 ? <ListItem title="Quién más la usa" subtitle={stats.top.map((t) => `${t.email}: ${t.used}`).join('\n')} /> : null}
    </>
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

interface ServerStatus {
  users: number;
  newUsersWeek: number;
  mailsToday: number;
  mailFailuresToday: number;
  dbBytes: number;
  feedbackImageBytes: number;
  feedbackImages: number;
  disk: { freeBytes: number; totalBytes: number } | null;
  mail: boolean;
  payments?: boolean;
  ai?: { configured: boolean; model: string | null };
  paymentMethods?: { card: boolean; mercadopago: boolean };
  aiPaused: boolean;
  feedbackImageDays: { resolved: number; max: number };
}

const GB = 1024 ** 3;
const size = (bytes: number) => (bytes >= GB ? `${(bytes / GB).toFixed(1)} GB` : `${Math.max(0.1, bytes / 1024 ** 2).toFixed(1)} MB`);

/**
 * «Estado del servidor»: what the administrator watches while many people join —
 * free disk, accounts, emails sent today (Brevo's free plan has a daily cap) and
 * how much the comments' screenshots weigh. Counts only; nobody's data.
 */
export function ServerStatusCard() {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void authCall<ServerStatus>('/server-status')
      .then((s) => alive && setStatus(s))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);
  if (failed) return <Banner tone="warning">No pudimos leer el estado del servidor.</Banner>;
  if (!status) return null;
  const lowDisk = status.disk !== null && (status.disk.freeBytes < 2 * GB || status.disk.freeBytes / status.disk.totalBytes < 0.1);
  return (
    <>
      {lowDisk ? <Banner tone="warning">Queda poco espacio en el servidor. Libera espacio o amplía el disco antes de que se llene.</Banner> : null}
      {status.mail && status.mailFailuresToday > 0 ? (
        <Banner tone="warning">{status.mailFailuresToday === 1 ? '1 correo no se pudo enviar' : `${status.mailFailuresToday} correos no se pudieron enviar`} en las últimas 24 horas. Revisa Brevo.</Banner>
      ) : null}
      <Card>
        <ListItem
          title="Espacio en disco"
          subtitle={status.disk ? `${size(status.disk.freeBytes)} libres de ${size(status.disk.totalBytes)}` : 'No disponible'}
        />
        <Divider />
        <ListItem title="Cuentas" subtitle={`${status.users} en total · ${status.newUsersWeek} nuevas en 7 días`} />
        <Divider />
        <ListItem
          title="Correos de las últimas 24 horas"
          subtitle={status.mail ? `${status.mailsToday} enviados${status.mailFailuresToday ? ` · ${status.mailFailuresToday} con error` : ''}. El plan gratuito de Brevo permite unos 300 al día.` : 'Tu servidor no envía correos.'}
        />
        <Divider />
        <ListItem
          title="IA"
          subtitle={
            status.ai && !status.ai.configured
              ? 'Sin configurar: falta ANTHROPIC_API_KEY en el .env del servidor'
              : `${status.aiPaused ? 'En pausa para todos' : 'Activa'}${status.ai?.model ? ` · modelo ${status.ai.model}` : ''}`
          }
        />
        <Divider />
        <ListItem
          title="Cobros de Siena+"
          subtitle={
            status.paymentMethods && (status.paymentMethods.card || status.paymentMethods.mercadopago)
              ? `Activos: ${[status.paymentMethods.card ? 'tarjeta (Stripe)' : null, status.paymentMethods.mercadopago ? 'Mercado Pago' : null].filter(Boolean).join(' y ')}. Quien paga recibe Siena+ solo, cuando se confirma el pago.`
              : status.payments
                ? 'Activos: quien paga recibe Siena+ solo, cuando se confirma el pago.'
                : 'No configurados: Siena+ solo se activa con códigos o desde Usuarios.'
          }
        />
        <Divider />
        <ListItem
          title="Base de datos"
          subtitle={`${size(status.dbBytes)} · ${status.feedbackImages} capturas de comentarios (${size(status.feedbackImageBytes)}). Se borran ${status.feedbackImageDays.resolved} días después de resolver el comentario, o a los ${status.feedbackImageDays.max} días.`}
        />
      </Card>
    </>
  );
}
