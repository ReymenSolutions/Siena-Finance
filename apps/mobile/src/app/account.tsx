import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useData, useSession } from '../data/session';
import type { RemoteUser } from '../features/shortcuts-relay';
import { authCall, forgetDevice, remoteMe } from '../features/shortcuts-relay';
import { CopyButton } from '../ui/copy-button';
import { ConfirmSheet, Sheet, useToast } from '../ui/feedback';
import { PasswordInput, passwordStrength, STRENGTH_LABELS } from '../ui/PasswordInput';
import { Banner, Button, Card, Divider, EmptyState, Field, Input, ListItem, Loading, ProgressBar, Screen, SectionTitle, Text, Toggle } from '../ui/primitives';
import { setAiPausedKnown, useAiPaused } from '../features/ai-status';
import { QrCode } from '../ui/QrCode';
import type { Passkey } from '../features/passkeys';
import { addPasskey, listPasskeys, passkeysSupported, removePasskey } from '../features/passkeys';
import { formatTimeAgo } from '../data/format';

type Me = { user: RemoteUser | null; twoFactorAvailable: boolean; mail: boolean };

/**
 * «Mi cuenta»: who is signed in on this device, change the password, Face ID
 * (passkeys) for signing in, two-step verification, and sign out.
 */
export default function Account() {
  const session = useSession();
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const { data, error: loadError } = useData(() => remoteMe().catch(() => null as Me | null), [version]);
  const [sheet, setSheet] = useState<'password' | 'totp' | 'totp-off' | 'name' | null>(null);
  const [confirmOut, setConfirmOut] = useState(false);

  if (data === undefined && !loadError) return <Screen back title="Mi cuenta"><Loading /></Screen>;
  const me = data?.user ?? null;
  if (!me) {
    return (
      <Screen back title="Mi cuenta">
        <EmptyState
          title="Sin cuenta en este dispositivo"
          message="Inicia sesión con tu correo en tu servidor Siena para tener tu propia cuenta, con tus datos separados de los de los demás."
          action={{ label: 'Iniciar sesión', onPress: () => router.push('/server') }}
        />
      </Screen>
    );
  }

  const signOut = async () => {
    setConfirmOut(false);
    await forgetDevice();
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.replace('/login/');
      return;
    }
    session.restart();
    router.replace('/');
  };

  return (
    <Screen back title="Mi cuenta">
      <Card>
        <Text variant="heading">{me.name}</Text>
        <Text tone="muted">{me.email}</Text>
        <Text variant="caption" tone="muted">{me.role === 'ADMIN' ? 'Administrador del servidor' : 'Miembro'}</Text>
        <Button kind="ghost" label="Cambiar nombre" onPress={() => setSheet('name')} />
      </Card>

      <SectionTitle title="Seguridad" />
      <Card>
        <ListItem title="Contraseña" subtitle="Cámbiala cuando quieras; se cierran tus demás sesiones" onPress={() => setSheet('password')} />
        <Divider />
        <ListItem
          title="Verificación en dos pasos"
          subtitle={me.twoFactor ? 'Activa: además de tu contraseña se pide un código' : data?.twoFactorAvailable ? 'Recomendada: protege tu cuenta aunque alguien sepa tu contraseña' : 'Tu servidor aún no la tiene configurada'}
          onPress={data?.twoFactorAvailable || me.twoFactor ? () => setSheet(me.twoFactor ? 'totp-off' : 'totp') : undefined}
          disabled={!data?.twoFactorAvailable && !me.twoFactor}
        />
        <Divider />
        <ListItem title="Sesiones activas" subtitle="Teléfonos y navegadores con tu cuenta" onPress={() => router.push('/sessions')} />
        <PasskeysSection />
        {me.role === 'ADMIN' ? (
          <>
            <Divider />
            <ListItem title="Usuarios" subtitle="Invitar personas y administrar cuentas" onPress={() => router.push('/users')} />
            <Divider />
            <ListItem title="Códigos promocionales" subtitle="Regala días de Siena+ con un código" onPress={() => router.push('/promo-codes' as never)} />
            <Divider />
            <AiPauseRow />
          </>
        ) : null}
      </Card>
      <Text variant="caption" tone="faint">
        Tus datos financieros se guardan en tu cuenta de este servidor (cifrados en disco con la clave del servidor) y en tus dispositivos. Otros usuarios no pueden verlos; quien administra el servidor tiene su clave.
      </Text>
      <Button kind="secondary" label="Cerrar sesión" onPress={() => setConfirmOut(true)} />

      <NameSheet visible={sheet === 'name'} current={me.name} onClose={() => setSheet(null)} onDone={() => (setSheet(null), setVersion((v) => v + 1), toast({ message: 'Nombre actualizado' }))} />
      <PasswordSheet visible={sheet === 'password'} onClose={() => setSheet(null)} onDone={(m) => (setSheet(null), toast({ message: m }))} email={me.email} />
      <TotpSheet visible={sheet === 'totp'} onClose={() => (setSheet(null), setVersion((v) => v + 1))} />
      <TotpOffSheet visible={sheet === 'totp-off'} onClose={() => setSheet(null)} onDone={() => (setSheet(null), setVersion((v) => v + 1), toast({ message: 'Verificación en dos pasos desactivada' }))} />
      <ConfirmSheet
        visible={confirmOut}
        title="¿Cerrar sesión?"
        message={Platform.OS === 'web' ? 'Tus datos quedan guardados en tu cuenta: al volver a iniciar sesión, aquí o en otro dispositivo, los encuentras.' : 'Tus datos quedan en tu cuenta. Este teléfono deja de sincronizar y de recibir compras hasta que vuelvas a iniciar sesión.'}
        confirmLabel="Cerrar sesión"
        onClose={() => setConfirmOut(false)}
        onConfirm={() => void signOut()}
      />
    </Screen>
  );
}

/**
 * Face ID / huella / Windows Hello to sign in (web): the passkeys of this
 * account. Adding one asks for the password (required by the server).
 */
function PasskeysSection() {
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const { data } = useData(async () => (Platform.OS === 'web' ? { list: await listPasskeys().catch(() => null), supported: await passkeysSupported() } : null), [version]);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Passkey | null>(null);
  if (!data || !data.list) return null;
  const { passkeys, available } = data.list;
  return (
    <>
      <Divider />
      <Text variant="label" tone="muted">Face ID, huella o Windows Hello</Text>
      <Text variant="caption" tone="muted">
        {passkeys.length
          ? 'Entra sin escribir tu contraseña, desde la misma pantalla de inicio de sesión.'
          : 'Registra este dispositivo para entrar con Face ID, huella o Windows Hello desde la pantalla de inicio de sesión.'}
      </Text>
      {passkeys.map((p) => (
        <ListItem
          key={p.id}
          title={p.name}
          subtitle={p.lastUsedAt ? `Usada ${formatTimeAgo(p.lastUsedAt).toLowerCase()}` : 'Aún sin usar'}
          right={<Button kind="ghost" label="Quitar" onPress={() => setRemoving(p)} />}
        />
      ))}
      {available && data.supported ? <Button kind="secondary" label="Agregar este dispositivo" onPress={() => setAdding(true)} /> : null}
      {!available ? <Text variant="caption" tone="faint">Tu servidor necesita SIENA_PUBLIC_ORIGIN para usar llaves de acceso.</Text> : null}
      <AddPasskeySheet visible={adding} onClose={() => setAdding(false)} onDone={() => (setAdding(false), setVersion((v) => v + 1), toast({ message: 'Llave de acceso agregada' }))} />
      <ConfirmSheet
        visible={removing !== null}
        title="¿Quitar esta llave de acceso?"
        message={`${removing?.name ?? ''} ya no podrá entrar con Face ID. Tu contraseña sigue funcionando.`}
        confirmLabel="Quitar"
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          const p = removing;
          setRemoving(null);
          if (p) void removePasskey(p.id).then(() => (setVersion((v) => v + 1), toast({ message: 'Llave de acceso quitada' })));
        }}
      />
    </>
  );
}

function AddPasskeySheet({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [name, setName] = useState(() => (typeof navigator !== 'undefined' && /iPhone/.test(navigator.userAgent) ? 'iPhone' : typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent) ? 'Mac' : 'Este dispositivo'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      if (await addPasskey(password, name.trim() || 'Este dispositivo')) {
        setPassword('');
        onDone();
      } else setError('Se canceló. Vuelve a intentarlo cuando quieras.');
    } catch (e) {
      setError(errorMessage(e, 'No se pudo agregar la llave de acceso.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Entrar con Face ID">
      <Text tone="muted">Confirma tu contraseña; después tu dispositivo te pedirá Face ID, huella o Windows Hello.</Text>
      <Field label="Contraseña">
        <PasswordInput value={password} onChangeText={setPassword} label="Contraseña" kind="current" />
      </Field>
      <Field label="Nombre" hint="Para reconocerla en la lista.">
        <Input value={name} onChangeText={setName} maxLength={60} accessibilityLabel="Nombre de la llave de acceso" />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Continuar" busy={busy} disabled={!password} onPress={() => void add()} />
    </Sheet>
  );
}

function NameSheet({ visible, current, onClose, onDone }: { visible: boolean; current: string; onClose: () => void; onDone: () => void }) {
  const session = useSession();
  const [name, setName] = useState(current);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet visible={visible} onClose={onClose} title="Tu nombre">
      <Field label="Nombre">
        <Input value={name} onChangeText={setName} autoComplete="name" accessibilityLabel="Nombre" maxLength={60} />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button
        label="Guardar"
        disabled={!name.trim()}
        onPress={() =>
          void authCall('/account', { method: 'PATCH', body: { name: name.trim() } })
            // The greeting on this device too, not only the account.
            .then(() => session.renameMe(name.trim()))
            .then(onDone)
            .catch((e: unknown) => setError(errorMessage(e)))
        }
      />
    </Sheet>
  );
}

export function StrengthMeter({ value }: { value: string }) {
  const s = passwordStrength(value);
  if (!value) return null;
  return (
    <View style={{ gap: 4 }}>
      <ProgressBar value={s / 4} tone={s <= 1 ? 'negative' : s === 2 ? 'warning' : 'accent'} />
      <Text variant="caption" tone="muted">{STRENGTH_LABELS[s]}{s <= 1 ? ' · usa al menos 12 caracteres' : ''}</Text>
    </View>
  );
}

function PasswordSheet({ visible, onClose, onDone, email }: { visible: boolean; onClose: () => void; onDone: (message: string) => void; email: string }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (next.length < 12) return setError('Usa al menos 12 caracteres.');
    if (next !== confirm) return setError('Las contraseñas nuevas no coinciden.');
    setBusy(true);
    setError(null);
    try {
      const r = await authCall<{ message: string }>('/account/password', { method: 'POST', body: { current, next } });
      setCurrent('');
      setNext('');
      setConfirm('');
      onDone(r.message);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Cambiar contraseña">
      {/* Hidden username so password managers file the new password under the right account. */}
      <Input value={email} editable={false} autoComplete="username" textContentType="username" style={{ display: 'none' }} accessibilityElementsHidden />
      <Field label="Contraseña actual">
        <PasswordInput value={current} onChangeText={setCurrent} label="Contraseña actual" />
      </Field>
      <Field label="Contraseña nueva" hint="Al menos 12 caracteres. Una frase de varias palabras es segura y fácil de recordar.">
        <PasswordInput value={next} onChangeText={setNext} label="Contraseña nueva" kind="new" />
      </Field>
      <StrengthMeter value={next} />
      <Field label="Repite la contraseña nueva">
        <PasswordInput value={confirm} onChangeText={setConfirm} label="Repite la contraseña nueva" kind="new" onSubmitEditing={() => void save()} />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Cambiar contraseña" busy={busy} disabled={!current || !next || !confirm} onPress={() => void save()} />
    </Sheet>
  );
}

function TotpSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      setSetup(await authCall<{ secret: string; uri: string }>('/account/2fa/setup', { method: 'POST' }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const enable = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await authCall<{ recoveryCodes: string[] }>('/account/2fa/enable', { method: 'POST', body: { code, password } });
      setCodes(r.recoveryCodes);
      setPassword('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    setSetup(null);
    setCodes(null);
    setCode('');
    setPassword('');
    setError(null);
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={close} title="Verificación en dos pasos">
      {codes ? (
        <>
          <Banner tone="accent">¡Listo! Desde ahora Siena te pedirá un código al iniciar sesión.</Banner>
          <Text>Guarda estos códigos de recuperación en un lugar seguro (por ejemplo, tu gestor de contraseñas). Cada uno sirve una vez si pierdes tu teléfono. No se volverán a mostrar.</Text>
          <Card>
            {codes.map((c) => (
              <Text key={c} style={{ fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontVariant: ['tabular-nums'] }}>{c}</Text>
            ))}
          </Card>
          <CopyButton text={codes.join('\n')} label="Copiar códigos" copiedLabel="Códigos copiados" />
          <Button label="Ya los guardé" onPress={close} />
        </>
      ) : setup ? (
        <>
          <Text>1. Abre tu app de autenticación (Google Authenticator, Microsoft Authenticator, 1Password, Authy…) y escanea este código:</Text>
          <View style={{ alignItems: 'center' }}>
            <QrCode value={setup.uri} label="Código QR para la app de autenticación" />
          </View>
          <Text variant="caption" tone="muted">¿Estás en el mismo teléfono? Copia la clave y pégala en la app.</Text>
          <CopyButton kind="ghost" text={setup.secret} label="Copiar clave" copiedLabel="Clave copiada" />
          <Field label="2. Escribe el código de 6 dígitos que muestra la app">
            <Input value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" placeholder="123456" accessibilityLabel="Código de verificación" maxLength={6} />
          </Field>
          <Field label="3. Confirma con tu contraseña">
            <PasswordInput value={password} onChangeText={setPassword} label="Contraseña" />
          </Field>
          {error ? <Banner tone="negative">{error}</Banner> : null}
          <Button label="Activar" busy={busy} disabled={code.length !== 6 || !password} onPress={() => void enable()} />
        </>
      ) : (
        <>
          <Text>Además de tu contraseña, al iniciar sesión se pedirá un código de 6 dígitos de una app de autenticación en tu teléfono. Así, aunque alguien sepa tu contraseña, no puede entrar.</Text>
          {error ? <Banner tone="negative">{error}</Banner> : null}
          <Button label="Empezar" busy={busy} onPress={() => void start()} />
        </>
      )}
    </Sheet>
  );
}

function TotpOffSheet({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const off = async () => {
    setBusy(true);
    setError(null);
    try {
      await authCall('/account/2fa/disable', { method: 'POST', body: { password, code } });
      setPassword('');
      setCode('');
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Desactivar verificación en dos pasos">
      <Text tone="muted">Tu cuenta quedará protegida solo con tu contraseña. Para confirmar, escribe tu contraseña y un código de tu app (o un código de recuperación).</Text>
      <Field label="Contraseña">
        <PasswordInput value={password} onChangeText={setPassword} label="Contraseña" />
      </Field>
      <Field label="Código">
        <Input value={code} onChangeText={setCode} autoComplete="one-time-code" textContentType="oneTimeCode" placeholder="123456" accessibilityLabel="Código de verificación" />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button kind="danger" label="Desactivar" busy={busy} disabled={!password || !code} onPress={() => void off()} />
    </Sheet>
  );
}

/**
 * Admins: pause the AI for everyone on this server (costs under control while
 * starting). While paused the server refuses every AI call and the app shows
 * AI features dimmed with a lock; nothing else changes.
 */
function AiPauseRow() {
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
