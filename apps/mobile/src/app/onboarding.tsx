import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { parseBackup } from '@siena/domain';
import { errorMessage } from '../data/errors';
import type { LockMethod } from '../features/lock';
import { lockMethod } from '../features/lock';
import { pickTextFile } from '../features/pick-file';
import { forgetDevice } from '../features/shortcuts-relay';
import type { DataCounts } from '../features/account-sync';
import { adoptLegacyWebData, legacyAlreadyAdopted, linkNewDevice, previewLegacy, restoreFromAccount, serverStatus } from '../features/account-sync';
import type { LegacyWebData } from '../features/legacy-web-data';
import { diag } from '../features/diag';
import { browserUsedByAnotherAccount, findLegacyWebData } from '../features/legacy-web-data';
import { SienaLoader } from '../ui/SienaLoader';
import { useSession } from '../data/session';
import { MoneyInput } from '../ui/money';
import { Banner, Button, Chip, ChipGroup, Field, Input, Row, Screen, Text, Toggle } from '../ui/primitives';
import { space } from '../ui/theme';
import { markTourPending } from '../features/tour';

const CURRENCIES = ['MXN', 'USD', 'EUR'];

/** Short onboarding (spec §113): nothing is mandatory. */
export default function Onboarding() {
  const session = useSession();
  const [step, setStep] = useState<0 | 1>(0);
  const [name, setName] = useState(session.account?.name ?? '');
  const [currency, setCurrency] = useState('MXN');
  const [accountName, setAccountName] = useState('');
  const [balance, setBalance] = useState('');
  const [cash, setCash] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Sign-in with Face ID / huella / passcode is on by default when the phone supports it.
  const [method, setMethod] = useState<LockMethod | null>(null);
  const [editedLock, setLock] = useState<boolean | null>(null);
  // Signed in to an account: first look for its data (the previous version's in this browser, then the server's).
  const [phase, setPhase] = useState<'checking' | 'legacy' | 'restoring' | 'fresh'>(session.account ? 'checking' : 'fresh');
  const [legacy, setLegacy] = useState<{ data: LegacyWebData; counts: DataCounts } | null>(null);
  const [serverRows, setServerRows] = useState(0);
  const [offline, setOffline] = useState(false);
  // The account may have data we could not check or download: do not offer to start from scratch as the first choice.
  const [unverified, setUnverified] = useState(false);

  const restoreServer = async () => {
    const account = session.account;
    if (!account) return setPhase('fresh');
    let rows = 0;
    try {
      diag('consultando tu cuenta');
      rows = (await serverStatus()).rows;
      diag('registros en tu cuenta', rows);
    } catch (e) {
      diag('no se pudo consultar tu cuenta', e);
      setOffline(true);
      setUnverified(true);
      return setPhase('fresh');
    }
    if (rows === 0) return setPhase('fresh');
    setPhase('restoring');
    try {
      diag('descargando tus datos');
      const restored = await restoreFromAccount(session, account);
      diag(restored ? 'datos descargados' : 'nada que descargar');
      if (restored) router.replace('/');
      else setPhase('fresh');
    } catch (e) {
      diag('no se pudieron descargar tus datos', e);
      setError(errorMessage(e, 'No pudimos descargar tus datos. Revisa tu conexión y vuelve a intentar.'));
      setUnverified(true);
      setPhase('fresh');
    }
  };

  useEffect(() => {
    if (phase !== 'checking') return;
    let cancelled = false;
    void (async () => {
      diag('buscando datos anteriores');
      const found = Platform.OS === 'web' ? await findLegacyWebData(session.account?.key ?? null).catch(() => null) : null;
      // Data without an owner is not offered when someone else already used this browser (shared computer).
      const theirs = found?.noAccount && session.account?.key ? browserUsedByAnotherAccount(session.account.key) : false;
      if (found && !theirs && !legacyAlreadyAdopted(found.path)) {
        const counts = await previewLegacy(found).catch((e: unknown) => {
          diag('no se pudieron leer los datos anteriores', e);
          return null;
        });
        diag('datos anteriores leídos', counts ? `${counts.accounts} cuentas, ${counts.transactions} movimientos` : 'sin datos');
        if (counts && !cancelled) {
          setServerRows(await serverStatus().then((st) => st.rows, () => 0));
          setLegacy({ data: found, counts });
          return setPhase('legacy');
        }
      }
      if (!cancelled) await restoreServer();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const recoverLegacy = async () => {
    if (!legacy) return;
    setBusy(true);
    setError(null);
    try {
      diag('recuperando datos anteriores');
      await adoptLegacyWebData(session, session.account, legacy.data);
      diag('datos anteriores recuperados');
      router.replace('/');
    } catch (e) {
      diag('no se pudieron recuperar los datos anteriores', e);
      setError(errorMessage(e, 'No pudimos recuperar los datos anteriores. Siguen guardados en este navegador.'));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (Platform.OS !== 'web') void lockMethod().then(setMethod);
  }, []);
  const canLock = !!method && method.kind !== 'none';
  const lockOn = canLock && (editedLock ?? true);
  const lockLabel = method && (method.kind === 'face' || method.kind === 'fingerprint') ? method.label : 'el código del teléfono';

  const start = async (withAccounts: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const s = session.services;
      await session.onboard({ displayName: name.trim() || session.account?.name || 'Yo', baseCurrency: currency }, async (ctx) => {
        // Signed in: what starts here is the account's data from the first row (no migration question).
        if (session.account) linkNewDevice();
        await s.categories.seedDefaults(ctx);
        if (!withAccounts) return;
        // The name is optional: an empty field (placeholder only) still creates the main account.
        const main = await s.accounts.createAccount(ctx, { name: accountName.trim() || 'Cuenta principal', type: 'DEBIT', currency, openingBalance: balance || '0' });
        if (cash) await s.accounts.createAccount(ctx, { name: 'Efectivo', type: 'CASH', currency, openingBalance: cash });
        await s.settings.updateSettings(ctx, { defaultAccountId: main.id });
      });
      if (lockOn) session.setPref('lockEnabled', true);
      // A new account: the guided tour of the home screen waits for it.
      markTourPending();
      router.replace('/');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // New phone or browser: start directly from a backup file (spec §56).
  const restoreFromBackup = async () => {
    setError(null);
    try {
      const file = await pickTextFile();
      if (!file) return;
      const backup = parseBackup(file.text);
      setBusy(true);
      await session.onboard({ displayName: backup.source.displayName || session.account?.name || 'Yo', baseCurrency: backup.baseCurrency }, async (ctx) => {
        await session.services.backup.restoreBackup(ctx, backup);
        if (backup.data.categories.length === 0) await session.services.categories.seedDefaults(ctx);
      });
      router.replace('/');
    } catch (e) {
      setError(errorMessage(e, 'No pudimos restaurar el backup.'));
    } finally {
      setBusy(false);
    }
  };

  if (phase === 'checking' || phase === 'restoring') {
    return <SienaLoader label={phase === 'restoring' ? 'Descargando tus datos' : 'Buscando tus datos'} />;
  }

  if (phase === 'legacy' && legacy) {
    const c = legacy.counts;
    const who = session.account?.email ?? '';
    return (
      <Screen scroll={false}>
        <View style={{ flex: 1, justifyContent: 'center', gap: space.lg }}>
          <Text variant="caption" tone="accent" style={{ letterSpacing: 2 }}>SIENA</Text>
          <Text variant="title">Encontramos tus datos</Text>
          <Text tone="muted">
            Este navegador tiene datos de la versión anterior de Siena: {c.accounts} {c.accounts === 1 ? 'cuenta' : 'cuentas'}, {c.transactions} {c.transactions === 1 ? 'movimiento' : 'movimientos'}
            {c.budgets ? `, ${c.budgets} presupuestos` : ''}{c.recurring ? `, ${c.recurring} recurrentes` : ''}.
          </Text>
          <Text tone="muted">
            {legacy.data.noAccount ? `No están asociados a ninguna cuenta. Si son tuyos, guárdalos en tu cuenta ${who}; si no, empieza de cero.` : `¿Guardarlos en tu cuenta ${who}?`} Así también los verás en tus otros dispositivos.
            {serverRows > 0 ? ' Tu cuenta ya tiene datos: se combinarán, sin duplicar lo que sea el mismo registro.' : ''}
          </Text>
          <Text variant="caption" tone="faint">No se borra nada de este navegador.</Text>
        </View>
        <View style={{ paddingBottom: space.xxl, gap: space.sm }}>
          {error ? <Banner tone="negative">{error}</Banner> : null}
          <Button label="Recuperar y guardar en mi cuenta" busy={busy} onPress={() => void recoverLegacy()} />
          <Button kind="ghost" label="No, empezar sin ellos" disabled={busy} onPress={() => void restoreServer()} />
        </View>
      </Screen>
    );
  }

  if (step === 0) {
    return (
      <Screen scroll={false}>
        <View style={{ flex: 1, justifyContent: 'center', gap: space.lg }}>
          <Text variant="caption" tone="accent" style={{ letterSpacing: 2 }}>SIENA</Text>
          <Text variant="display">Tu dinero, más claro.</Text>
          <Text tone="muted" variant="heading" style={{ fontWeight: '400' }}>
            Controla gastos, presupuestos, inversiones y cuánto puedes gastar realmente.
          </Text>
          <Text tone="faint" variant="caption">
            {session.account
              ? `Sesión de ${session.account.email}. Tus datos se guardan en tu cuenta y los verás en cualquier dispositivo donde inicies sesión.${offline ? ' Ahora no hay conexión: si ya tienes datos en tu cuenta, se combinarán al volver.' : ''}`
              : 'Tus datos se guardan solo en este dispositivo.'}
          </Text>
        </View>
        <View style={{ paddingBottom: space.xxl, gap: space.sm }}>
          {error ? <Banner tone="negative">{error}</Banner> : null}
          {unverified ? (
            <>
              <Banner tone="warning">No pudimos revisar si tu cuenta ya tiene datos. Si empiezas de cero ahora, se crearán categorías y cuentas nuevas que luego se sumarían a tu cuenta (duplicadas). Mejor reintenta.</Banner>
              <Button label="Reintentar descargar mis datos" onPress={() => { setError(null); setOffline(false); setUnverified(false); setPhase('checking'); }} />
              <Button kind="ghost" label="Empezar de cero de todos modos" onPress={() => setStep(1)} />
            </>
          ) : (
            <Button label="Continuar" onPress={() => setStep(1)} />
          )}
          <Button kind="ghost" label="Restaurar desde un backup" busy={busy} onPress={() => void restoreFromBackup()} />
          {session.account && Platform.OS === 'web' ? (
            <Button kind="ghost" label={`No soy ${session.account.name} · Cerrar sesión`} onPress={() => void forgetDevice().then(() => window.location.replace('/login/'))} />
          ) : null}
        </View>
      </Screen>
    );
  }

  return (
    <Screen title="Empecemos">
      <Field label="¿Cómo te llamas?" hint="Opcional">
        <Input value={name} onChangeText={setName} placeholder="Tu nombre" autoCapitalize="words" />
      </Field>
      <Field label="Moneda principal" hint="Los totales se muestran en esta moneda.">
        <ChipGroup>
          {CURRENCIES.map((c) => (
            <Chip key={c} label={c} selected={currency === c} onPress={() => setCurrency(c)} />
          ))}
        </ChipGroup>
      </Field>
      <Field label="Cuenta principal (débito o banco)" hint="Opcional. Puedes agregar más cuentas después.">
        <Input value={accountName} onChangeText={setAccountName} placeholder="Ej. Cuenta de Ahorros" autoCapitalize="words" />
      </Field>
      <Field label="Saldo actual de esa cuenta">
        <MoneyInput value={balance} onChange={setBalance} currency={currency} />
      </Field>
      <Field label="Efectivo en tu cartera" hint="Opcional">
        <MoneyInput value={cash} onChange={setCash} currency={currency} />
      </Field>
      {canLock ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text>Iniciar sesión con {lockLabel}</Text>
            <Text variant="caption" tone="muted">Siena te lo pedirá cada vez que la abras.</Text>
          </View>
          <Toggle value={lockOn} onValueChange={setLock} accessibilityLabel={`Iniciar sesión con ${lockLabel}`} />
        </Row>
      ) : null}
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Empezar" busy={busy} onPress={() => void start(true)} />
      <Button kind="ghost" label="Configurar después" disabled={busy} onPress={() => void start(false)} />
    </Screen>
  );
}
