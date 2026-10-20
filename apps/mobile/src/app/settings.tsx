import { AccountSyncStatusRow } from '../features/account-sync-status';
import { formatMinor } from '@siena/domain';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatLongDate } from '../data/format';
import type { LockTimeout, PrivacyLevel, ThemePref } from '../data/prefs';
import { useData, useReady } from '../data/session';
import { authenticate, lockAvailable } from '../features/lock';
import { AccountPicker } from '../features/pickers';
import { pushDiscreet, setPushDiscreet } from '../features/shortcuts-relay';
import { isInstalledWebApp, isIosBrowser } from '../features/pwa';
import { useToast } from '../ui/feedback';
import { MoneyInput } from '../ui/money';
import { AiCloudRow } from '../features/ai-cloud';
import { Banner, Button, Card, Chip, ChipGroup, Divider, Field, Input, ListItem, LoadFailed, Loading, Row, Screen, SectionTitle, Segmented, Text, Toggle } from '../ui/primitives';
import { space } from '../ui/theme';

export default function Settings() {
  const session = useReady();
  const toast = useToast();
  const [editedReserve, setReserve] = useState<string | null>(null);
  const [discreet, setDiscreet] = useState(pushDiscreet);
  const [rateCurrency, setRateCurrency] = useState('USD');
  const [rate, setRate] = useState('');
  const [bio, setBio] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => ({
    settings: await s.services.settings.getSettings(s.ctx),
    rates: await s.services.settings.listRates(s.ctx),
    accounts: await s.services.accounts.listAccounts(s.ctx),
  }));
  useEffect(() => void lockAvailable().then(setBio), []);
  if (!data) return <Screen back title="Configuración">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const reserve = editedReserve ?? formatMinor(data.settings.protectedReserveMinor, session.workspace.baseCurrency);
  const base = session.workspace.baseCurrency;

  const update = async (fn: () => Promise<unknown>, message: string) => {
    setError(null);
    try {
      await fn();
      toast({ message });
      session.refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen back title="Configuración">
      <SectionTitle title="Apariencia" />
      <Segmented<ThemePref>
        options={[{ value: 'system', label: 'Sistema' }, { value: 'light', label: 'Claro' }, { value: 'dark', label: 'Oscuro' }]}
        value={session.prefs.theme}
        onChange={(v) => session.setPref('theme', v)}
      />

      <ListItem title="Menú +" subtitle="Elegir y ordenar las acciones de registro" onPress={() => router.push('/add-menu-settings')} />

      <SectionTitle title="Tu cuenta" />
      <Card>
        <ListItem
          title={session.account ? session.account.name : 'Mi cuenta'}
          subtitle={session.account ? `${session.account.email} · contraseña, verificación en dos pasos, cerrar sesión` : 'Inicia sesión en tu servidor para tener tu propia cuenta'}
          onPress={() => router.push(session.account ? '/account' : '/server')}
        />
        <AccountSyncStatusRow />
      </Card>

      <SectionTitle title="Privacidad y seguridad" />
      <Card>
        <Text variant="label" tone="muted">Modo privacidad</Text>
        <Segmented<PrivacyLevel>
          options={[{ value: 'normal', label: 'Normal' }, { value: 'amounts', label: 'Ocultar montos' }, { value: 'full', label: 'Completa' }]}
          value={session.prefs.privacy}
          onChange={(v) => session.setPref('privacy', v)}
        />
        <Text variant="caption" tone="muted">
          Ocultar montos muestra $****. Privacidad completa además oculta nombres de cuentas y porcentajes de inversión, y cubre la app en el selector de apps.
        </Text>
        <Divider />
        {Platform.OS === 'web' ? (
          // Web: Face ID is a passkey on the sign-in page (checked by the server), registered in Mi cuenta.
          <ListItem
            title="Entrar con Face ID, huella o Windows Hello"
            subtitle={session.account ? 'Llaves de acceso de tu cuenta, en la misma pantalla de inicio de sesión' : 'Inicia sesión con tu cuenta para usarlo'}
            onPress={session.account ? () => router.push('/account') : undefined}
          />
        ) : (
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text>Iniciar sesión con Face ID / huella</Text>
              <Text variant="caption" tone="muted">
                {bio === false ? 'Configura un código, Face ID o huella en tu teléfono.' : 'Se pide al abrir Siena. También puedes usar el código del teléfono.'}
              </Text>
            </View>
            <Toggle
              value={session.prefs.lockEnabled}
              disabled={!bio}
              accessibilityLabel="Bloqueo biométrico"
              onValueChange={async (v) => {
                if (v && !(await authenticate()).ok) return;
                session.setPref('lockEnabled', v);
              }}
            />
          </Row>
        )}
        {Platform.OS !== 'web' ? (
          <>
            <Divider />
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text>Notificaciones discretas</Text>
                <Text variant="caption" tone="muted">Sin montos ni comercios: «Tienes un gasto nuevo para revisar». Se pueden ver con el teléfono bloqueado.</Text>
              </View>
              <Toggle value={discreet} accessibilityLabel="Notificaciones discretas" onValueChange={(v) => (setDiscreet(v), void setPushDiscreet(v).catch(() => undefined))} />
            </Row>
          </>
        ) : null}
        <Divider />
        <AiCloudRow signedIn={!!session.account} />
        {session.prefs.lockEnabled && Platform.OS !== 'web' ? (
          <>
            <Text variant="label" tone="muted">Volver a pedirlo al regresar a Siena</Text>
            <Segmented<LockTimeout>
              options={[{ value: '0', label: 'Siempre' }, { value: '1', label: '1 min' }, { value: '5', label: '5 min' }, { value: '15', label: '15 min' }, { value: 'launch', label: 'Al abrir' }]}
              value={session.prefs.lockTimeout}
              onChange={(v) => session.setPref('lockTimeout', v)}
            />
            <Text variant="caption" tone="muted">
              Tiempo fuera de Siena antes de pedir Face ID otra vez. «Al abrir» solo lo pide cuando la app se inicia. Al volver sigues en la misma pantalla.
            </Text>
          </>
        ) : null}
      </Card>

      <SectionTitle title="Seguro para gastar" />
      <Card>
        <Field label="Reserva mínima protegida" hint="Dinero que Siena nunca considera disponible para gastar.">
          <MoneyInput value={reserve} onChange={setReserve} />
        </Field>
        <Button kind="secondary" label="Guardar reserva" onPress={() => void update(() => session.services.settings.updateSettings(session.ctx, { protectedReserve: reserve || '0' }), 'Reserva actualizada')} />
        <Field label="Cuenta predeterminada para registrar">
          <AccountPicker
            accounts={data.accounts.filter((a) => a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT')}
            value={data.settings.defaultAccountId}
            onChange={(id) => void update(() => session.services.settings.updateSettings(session.ctx, { defaultAccountId: id }), 'Cuenta predeterminada actualizada')}
          />
        </Field>
        <Field label="Cuenta del gasto rápido" hint="Donde cae «Gasto rápido» (y los gastos que llegan desde un Atajo sin cuenta). Vacío: la cuenta predeterminada.">
          <AccountPicker
            accounts={data.accounts.filter((a) => a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT')}
            value={data.settings.quickAccounts.expenseAccountId}
            onChange={(id) => void update(() => session.services.settings.updateSettings(session.ctx, { quickAccounts: { expenseAccountId: id } }), 'Cuenta del gasto rápido actualizada')}
          />
        </Field>
        <Field label="Cuenta del ingreso rápido" hint="Donde se guarda el dinero que recibes con «Ingreso rápido» (actívalo en el menú + → Personalizar).">
          <AccountPicker
            accounts={data.accounts.filter((a) => a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT' && a.type !== 'CREDIT_CARD')}
            value={data.settings.quickAccounts.incomeAccountId}
            onChange={(id) => void update(() => session.services.settings.updateSettings(session.ctx, { quickAccounts: { incomeAccountId: id } }), 'Cuenta del ingreso rápido actualizada')}
          />
        </Field>
      </Card>

      <SectionTitle title="Tipos de cambio" />
      <Card>
        <Text variant="caption" tone="muted">
          Moneda principal: {base}. Con tu servidor Siena conectado, los tipos de cambio se actualizan solos (BCE); también puedes registrar el que uses. Los movimientos guardan el tipo vigente al registrarse y no cambian después.
        </Text>
        {latestRates(data.rates).map(({ rate: r, older }) => (
          <ListItem
            key={r.id}
            title={`1 ${r.currency} = ${r.rate} ${base}`}
            subtitle={`${r.source === 'PROVIDER' ? 'Automático' : 'Manual'} · desde ${formatLongDate(r.effectiveOn)}${older ? ` · ${older} anteriores` : ''}`}
          />
        ))}
        <Row gap={space.sm}>
          <ChipGroup>
            {['USD', 'EUR', 'MXN'].filter((c) => c !== base).map((c) => <Chip key={c} label={c} selected={rateCurrency === c} onPress={() => setRateCurrency(c)} />)}
          </ChipGroup>
        </Row>
        <Field label={`1 ${rateCurrency} = ? ${base}`}>
          <Input value={rate} onChangeText={(t) => setRate(t.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="18.20" />
        </Field>
        <Button kind="secondary" label="Agregar tipo de cambio" disabled={!rate} onPress={() => void update(async () => { await session.services.settings.addRate(session.ctx, { currency: rateCurrency, rate }); setRate(''); }, 'Tipo de cambio guardado')} />
      </Card>
      {error ? <Banner tone="negative">{error}</Banner> : null}

      {Platform.OS === 'web' && !isInstalledWebApp() ? (
        <Card>
          <Text variant="heading">Instala Siena</Text>
          <Text tone="muted">
            {isIosBrowser()
              ? 'En Safari toca Compartir y luego «Agregar a pantalla de inicio». Siena se abrirá como app y funcionará sin conexión.'
              : 'Usa «Instalar app» en el menú del navegador. Siena se abrirá como app y funcionará sin conexión.'}
          </Text>
        </Card>
      ) : null}

      <SectionTitle title="Tus datos" />
      <Card>
        <ListItem title="Copia de seguridad" subtitle="Exportar o restaurar un backup JSON" onPress={() => router.push('/backup')} />
        <ListItem title="Servidor Siena" subtitle="Precios, tipos de cambio e IA" onPress={() => router.push('/server')} />
        <ListItem title="Sincronización" subtitle="Tus datos en iPhone, iPad y web, cifrados" onPress={() => router.push('/sync')} />
        <ListItem title="Espacios" subtitle="Comparte gastos de la casa con tu pareja o familia" onPress={() => router.push('/spaces')} />
        <ListItem title="Sesiones activas" subtitle="Teléfonos y navegadores con acceso a tu servidor" onPress={() => router.push('/sessions')} />
        <ListItem title="Eliminar mis datos" subtitle="En este dispositivo o también en tu servidor" onPress={() => router.push('/erase')} />
        <ListItem title="Integraciones" subtitle="iOS Shortcuts: registrar compras con Apple Pay" onPress={() => router.push('/integrations')} />
        <Text variant="caption" tone="muted">
          Siena guarda todo en este dispositivo (SQLite). Si activas la sincronización, tus datos viajan cifrados a tu propio servidor y solo tus dispositivos pueden leerlos.
        </Text>
        <Text variant="caption" tone="faint">Espacio: {session.workspace.name} · {session.user?.displayName}</Text>
      </Card>
    </Screen>
  );
}

/** Newest rate per currency (by date, then last updated), with how many older ones exist. */
function latestRates<T extends { id: string; currency: string; effectiveOn: string; updatedAt: string; deletedAt: string | null }>(rates: readonly T[]): { rate: T; older: number }[] {
  const by = new Map<string, T[]>();
  for (const r of rates) if (r.deletedAt === null) by.set(r.currency, [...(by.get(r.currency) ?? []), r]);
  return [...by.values()].map((list) => {
    const sorted = [...list].sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn) || b.updatedAt.localeCompare(a.updatedAt));
    return { rate: sorted[0]!, older: sorted.length - 1 };
  });
}
