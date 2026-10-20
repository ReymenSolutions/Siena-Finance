import type { ShortcutIntegration } from '@siena/domain';
import { matchCardAccount } from '@siena/domain';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Text as RNText, View } from 'react-native';
import { errorMessage } from '../../data/errors';
import { formatTimeAgo } from '../../data/format';
import { useData, useReady } from '../../data/session';
import { AccountPicker } from '../../features/pickers';
import type { IssuedToken } from '../../features/shortcuts-relay';
import {
  RelayError,
  createRemoteIntegration,
  defaultRelayUrl,
  isPaired,
  pairDevice,
  pairedRelayUrl,
  patchRemote,
  remoteMe,
  remoteStatus,
  revokeRemote,
  rotateRemoteToken,
  sendRemoteTest,
  setShortcutInstallUrl,
  shortcutInstallUrl,
  syncInbox,
  transactionsEndpoint,
} from '../../features/shortcuts-relay';
import { CopyButton } from '../../ui/copy-button';
import { ConfirmSheet, Sheet, useToast } from '../../ui/feedback';
import { Icon } from '../../ui/Icon';
import { Banner, Button, Card, Divider, Field, Input, LoadFailed, Loading, Row, Screen, SectionTitle, Text, Toggle } from '../../ui/primitives';
import { radius, space, usePalette } from '../../ui/theme';

const spendAccount = (a: { type: string }) => a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT';

function message(e: unknown): string {
  return e instanceof RelayError ? e.message : errorMessage(e, 'No pudimos completar la acción.');
}

/** Configuración → Integraciones → iOS Shortcuts ("Apple Pay & Atajos"). */
export default function IosShortcuts() {
  const session = useReady();
  const p = usePalette();
  const toast = useToast();
  const [issued, setIssued] = useState<IssuedToken | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<'ok' | 'waiting' | null>(null);
  const [confirm, setConfirm] = useState<'rotate' | 'disconnect' | 'locations' | null>(null);

  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const [integration, accounts, paired, relayUrl] = await Promise.all([
      s.services.shortcutIntegrations.active(s.ctx),
      s.services.accounts.listAccounts(s.ctx),
      isPaired(),
      pairedRelayUrl(),
    ]);
    let remote: Awaited<ReturnType<typeof remoteStatus>> | null = null;
    let remoteError: string | null = null;
    if (integration?.remoteIntegrationId) {
      try {
        remote = await remoteStatus(integration.remoteIntegrationId);
      } catch (e) {
        remoteError = message(e);
      }
    }
    const cards = integration ? await s.services.shortcutIntegrations.detectedCards(s.ctx, integration.id) : [];
    const [installUrl, me] = paired ? await Promise.all([shortcutInstallUrl(), remoteMe().catch(() => null)]) : [null, null];
    return { integration, accounts: accounts.filter(spendAccount), paired, relayUrl, remote, remoteError, cards, installUrl, admin: me?.user?.role === 'ADMIN' };
  });

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

  if (!data) return <Screen back title="iOS Shortcuts">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const integration = data.integration;

  return (
    <Screen back title="iOS Shortcuts">
      <View style={{ gap: space.sm }}>
        <Text variant="title" accessibilityRole="header">Registrar automáticamente compras con Apple Pay</Text>
        <Text tone="muted">Conecta Siena con Atajos de iOS para registrar rápidamente las compras realizadas desde tu iPhone.</Text>
      </View>

      <Card style={{ gap: space.md }}>
        <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: p.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="wallet" size={20} color={p.accentInk} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text variant="heading">Registro automático de gastos</Text>
            <Text tone="muted" variant="caption">
              Cuando realices un pago compatible, tu atajo de iPhone podrá enviar los datos disponibles de la compra directamente a Siena.
            </Text>
          </View>
        </Row>
        <Button label="Configurar automatización" onPress={() => router.push('/integrations/ios-shortcuts-guide')} />
      </Card>

      {error ? <Banner tone="negative">{error}</Banner> : null}

      {integration ? (
        <Connected
          integration={integration}
          accounts={data.accounts}
          relayUrl={data.relayUrl}
          remote={data.remote}
          remoteError={data.remoteError}
          busy={busy}
          testResult={testResult}
          onTest={() =>
            run('test', async () => {
              setTestResult(null);
              await sendRemoteTest(integration.remoteIntegrationId!);
              const r = await syncInbox(session.services, session.ctx);
              session.refresh();
              setTestResult(r.tests > 0 ? 'ok' : 'waiting');
            })
          }
          onChange={(patch) =>
            run('patch', async () => {
              if ((patch.saveLocation !== undefined || patch.notify !== undefined) && integration.remoteIntegrationId) {
                await patchRemote(integration.remoteIntegrationId, patch);
              }
              await session.services.shortcutIntegrations.update(session.ctx, integration.id, patch);
              session.refresh();
            })
          }
          cards={data.cards}
          onAssignCard={(card, accountId) =>
            run('card', async () => {
              const { moved } = await session.services.shortcutIntegrations.assignCard(session.ctx, integration.id, card, accountId);
              const to = data.accounts.find((a) => a.id === accountId)?.name ?? 'la cuenta';
              toast({ message: moved > 0 ? `${card} → ${to}. Se ${moved === 1 ? 'movió 1 compra' : `movieron ${moved} compras`}.` : `${card} → ${to}` });
              session.refresh();
            })
          }
          onRotate={() => setConfirm('rotate')}
          onDisconnect={() => setConfirm('disconnect')}
          onClearLocations={() => setConfirm('locations')}
        />
      ) : (
        <Setup
          accounts={data.accounts}
          paired={data.paired}
          relayUrl={data.relayUrl}
          busy={busy === 'connect'}
          onConnect={(input) =>
            run('connect', async () => {
              if (!data.paired) await pairDevice(input.relayUrl, input.pairingCode, 'iPhone');
              const remote = await createRemoteIntegration({ name: 'Apple Pay', saveLocation: input.saveLocation, notify: input.notify });
              await session.services.shortcutIntegrations.connect(session.ctx, {
                name: 'Apple Pay',
                accountId: input.accountId,
                saveLocation: input.saveLocation,
                notify: input.notify,
                relayUrl: (await pairedRelayUrl()) ?? null,
                remoteIntegrationId: remote.integrationId,
                tokenPreview: remote.tokenPreview,
              });
              setIssued(remote);
              session.refresh();
            })
          }
        />
      )}

      <Text variant="caption" tone="faint">
        Siena nunca pide ni guarda el número de tu tarjeta, CVV, fecha de vencimiento, tokens de Apple Pay ni credenciales del banco. Solo recibe lo que tu atajo envía: importe, comercio, el nombre de la tarjeta en Wallet y la fecha.
      </Text>

      {data.admin ? <ShareShortcut installUrl={data.installUrl} onSaved={session.refresh} /> : null}

      <TokenSheet issued={issued} installUrl={data.installUrl} onClose={() => setIssued(null)} />

      <ConfirmSheet
        visible={confirm === 'rotate'}
        title="¿Regenerar token?"
        message="El token actual dejará de funcionar de inmediato. Tendrás que pegar el nuevo en tu atajo."
        confirmLabel="Regenerar"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void run('rotate', async () => {
            const next = await rotateRemoteToken(integration!.remoteIntegrationId!);
            await session.services.shortcutIntegrations.tokenRotated(session.ctx, integration!.id, next.tokenPreview);
            setIssued(next);
            session.refresh();
          });
        }}
      />
      <ConfirmSheet
        visible={confirm === 'disconnect'}
        title="¿Desconectar iOS Shortcuts?"
        message="Tu atajo dejará de poder enviar compras. Los gastos ya registrados se conservan."
        confirmLabel="Desconectar"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void run('disconnect', async () => {
            if (integration!.remoteIntegrationId) await revokeRemote(integration!.remoteIntegrationId).catch(() => undefined);
            await session.services.shortcutIntegrations.disconnect(session.ctx, integration!.id);
            toast({ message: 'iOS Shortcuts desconectado' });
            session.refresh();
          });
        }}
      />
      <ConfirmSheet
        visible={confirm === 'locations'}
        title="¿Borrar ubicaciones?"
        message="Se eliminará la ubicación guardada de todas tus compras. Los gastos no cambian."
        confirmLabel="Borrar ubicaciones"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void run('locations', async () => {
            const n = await session.services.imports.clearAllLocations(session.ctx);
            toast({ message: n === 1 ? 'Se borró 1 ubicación' : `Se borraron ${n} ubicaciones` });
          });
        }}
      />
    </Screen>
  );
}

function Setup({
  accounts,
  paired,
  relayUrl,
  busy,
  onConnect,
}: {
  accounts: Parameters<typeof AccountPicker>[0]['accounts'];
  paired: boolean;
  relayUrl: string | null;
  busy: boolean;
  onConnect: (input: { relayUrl: string; pairingCode: string; accountId: string; saveLocation: boolean; notify: boolean }) => void;
}) {
  const [url, setUrl] = useState(relayUrl ?? defaultRelayUrl());
  const [code, setCode] = useState('');
  const [picked, setAccountId] = useState<string | null>(null);
  const accountId = picked ?? accounts.find((a) => a.type === 'CREDIT_CARD')?.id ?? accounts[0]?.id ?? null;
  const [saveLocation, setSaveLocation] = useState(false);
  const [notify, setNotify] = useState(true);
  return (
    <>
      <SectionTitle title="Conectar" />
      <Card style={{ gap: space.md }}>
        {!paired ? (
          <>
            <Field label="Servidor de Siena" hint="La dirección donde instalaste Siena, con https://">
              <Input value={url} onChangeText={setUrl} placeholder="https://siena.tu-dominio" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
            </Field>
            <Field label="Código de emparejamiento" hint="Lo definiste al instalar el servidor (SIENA_RELAY_PAIRING_CODE). Solo se pide una vez.">
              <Input value={code} onChangeText={setCode} placeholder="Código" autoCapitalize="none" autoCorrect={false} secureTextEntry />
            </Field>
          </>
        ) : null}
        <Field label="Cuando reciba una compra desde este atajo, registrar en:">
          <AccountPicker accounts={accounts} value={accountId} onChange={setAccountId} />
        </Field>
        <PrivacyToggles saveLocation={saveLocation} notify={notify} onSaveLocation={setSaveLocation} onNotify={setNotify} />
        <Button
          label="Conectar y generar token"
          busy={busy}
          disabled={!accountId || (!paired && (!url.trim() || code.trim().length < 12))}
          onPress={() => accountId && onConnect({ relayUrl: url, pairingCode: code, accountId, saveLocation, notify })}
        />
      </Card>
    </>
  );
}

function PrivacyToggles({ saveLocation, notify, onSaveLocation, onNotify }: { saveLocation: boolean; notify: boolean; onSaveLocation: (v: boolean) => void; onNotify: (v: boolean) => void }) {
  return (
    <>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text>Guardar ubicación de compras</Text>
          <Text variant="caption" tone="muted">
            La ubicación solamente se almacena cuando el atajo la obtiene después de una compra y esta opción está activada. Nunca hay rastreo continuo ni se comparte.
          </Text>
        </View>
        <Toggle value={saveLocation} onValueChange={onSaveLocation} accessibilityLabel="Guardar ubicación de compras" />
      </Row>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text>Notificaciones</Text>
          <Text variant="caption" tone="muted">Te avisamos «Siena detectó un gasto» para revisarlo con un toque.</Text>
        </View>
        <Toggle value={notify} onValueChange={onNotify} accessibilityLabel="Notificaciones de compras" />
      </Row>
    </>
  );
}

function StatusRow({ label, value, tone }: { label: string; value: string; tone?: 'positive' | 'warning' | 'muted' }) {
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text tone="muted">{label}</Text>
      <Text variant="label" tone={tone === 'muted' ? 'muted' : tone ?? 'default'}>{value}</Text>
    </Row>
  );
}

function Connected({
  integration,
  accounts,
  relayUrl,
  remote,
  remoteError,
  busy,
  testResult,
  onTest,
  onChange,
  cards,
  onAssignCard,
  onRotate,
  onDisconnect,
  onClearLocations,
}: {
  integration: ShortcutIntegration;
  accounts: Parameters<typeof AccountPicker>[0]['accounts'];
  relayUrl: string | null;
  remote: Awaited<ReturnType<typeof remoteStatus>> | null;
  remoteError: string | null;
  busy: string | null;
  testResult: 'ok' | 'waiting' | null;
  onTest: () => void;
  onChange: (patch: { accountId?: string; saveLocation?: boolean; notify?: boolean; autoRegister?: boolean }) => void;
  cards: readonly { card: string; purchases: number; accountId: string }[];
  onAssignCard: (card: string, accountId: string) => void;
  onRotate: () => void;
  onDisconnect: () => void;
  onClearLocations: () => void;
}) {
  const account = accounts.find((a) => a.id === integration.accountId);
  const lastContact = [remote?.lastUsedAt, integration.lastEventAt, integration.lastTestAt].filter((x): x is string => !!x).sort().at(-1) ?? null;
  return (
    <>
      <SectionTitle title="Estado" />
      <Card style={{ gap: space.md }}>
        <StatusRow label="Estado" value={remoteError ? 'Sin conexión con el servidor' : remote?.revoked ? 'Token revocado' : 'Conectado'} tone={remoteError || remote?.revoked ? 'warning' : 'positive'} />
        <StatusRow label="Última comunicación" value={lastContact ? formatTimeAgo(lastContact) : 'Aún ninguna'} tone="muted" />
        <StatusRow label="Cuenta predeterminada" value={account?.name ?? '—'} />
        <StatusRow label="Guardar ubicación" value={integration.saveLocation ? 'Activado' : 'Desactivado'} />
        <StatusRow label="Notificaciones" value={integration.notify ? 'Activadas' : 'Desactivadas'} />
        <StatusRow label="Registro automático" value={integration.autoRegister ? 'Activado' : 'Confirmar dudosas'} />
        <StatusRow label="Token" value={integration.tokenPreview ? `•••• ${integration.tokenPreview}` : '—'} tone="muted" />
        {relayUrl ? <Text variant="caption" tone="faint">Servidor: {relayUrl}</Text> : null}
        {remoteError ? <Text variant="caption" tone="warning">{remoteError}</Text> : null}
        {remote?.lastError ? (
          <Banner tone="warning">
            El servidor rechazó la última compra{remote.lastError.at ? ` (${formatTimeAgo(remote.lastError.at)})` : ''}: {remote.lastError.message}. Revisa en tu automatización que «amount» use la variable «Amount» de la transacción, con tipo Texto.
          </Banner>
        ) : null}
        <Divider />
        <Button kind="secondary" label="Enviar gasto de prueba" icon="check" busy={busy === 'test'} onPress={onTest} />
        {testResult === 'ok' ? (
          <Banner tone="accent">Todo funciona correctamente. La prueba no se registró como gasto.</Banner>
        ) : testResult === 'waiting' ? (
          <Banner tone="warning">Enviamos la prueba, pero aún no regresó. Revisa tu conexión y vuelve a intentarlo.</Banner>
        ) : null}
        {integration.lastTestAt ? <Text variant="caption" tone="muted">Última prueba recibida: {formatTimeAgo(integration.lastTestAt)}</Text> : null}
      </Card>

      <SectionTitle title="Cuenta y privacidad" />
      <Card style={{ gap: space.md }}>
        <Field label="Cuando reciba una compra desde este atajo, registrar en:" hint={cards.length > 0 ? 'Salvo las tarjetas que asignes abajo.' : undefined}>
          <AccountPicker accounts={accounts} value={integration.accountId} onChange={(accountId) => onChange({ accountId })} />
        </Field>
        <PrivacyToggles
          saveLocation={integration.saveLocation}
          notify={integration.notify}
          onSaveLocation={(saveLocation) => onChange({ saveLocation })}
          onNotify={(notify) => onChange({ notify })}
        />
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text>Registro automático</Text>
            <Text variant="caption" tone="muted">
              {integration.autoRegister
                ? 'Activado: cada compra se registra sola con la mejor categoría que Siena encuentre (o sin categoría) y no te pide confirmarla.'
                : 'Desactivado: la compra se registra y, si Siena no reconoce el comercio, te pide confirmar su categoría en «Revisar compra».'}
            </Text>
          </View>
          <Toggle value={integration.autoRegister} onValueChange={(autoRegister) => onChange({ autoRegister })} accessibilityLabel="Registro automático de compras" />
        </Row>
        <Button kind="ghost" label="Borrar ubicaciones guardadas" onPress={onClearLocations} />
      </Card>

      <SectionTitle title="Tarjetas de Wallet" />
      <Card style={{ gap: space.md }}>
        {account?.type === 'CASH' ? (
          <Banner tone="warning">
            Las compras con Apple Pay de tarjetas sin asignar se registran en {account.name}, pero Apple Pay nunca usa efectivo. Asigna cada tarjeta a su cuenta (las compras anteriores se mueven) o cambia arriba la cuenta predeterminada.
          </Banner>
        ) : null}
        {cards.length === 0 ? (
          <Text variant="caption" tone="muted">
            Si tu atajo manda la tarjeta (campo «card»), aquí eliges en qué cuenta se registra cada una: por ejemplo Nu en tu tarjeta Nu y Banorte en la de Banorte. Aparecen después de su primera compra.
          </Text>
        ) : (
          cards.map((c, i) => {
            // Still in the default account: the account its name points to, one tap away (its purchases move too).
            const guess = c.accountId === integration.accountId ? matchCardAccount(c.card, accounts) : null;
            const suggested = guess && guess.id !== c.accountId ? guess : null;
            return (
            <View key={c.card} style={{ gap: space.xs }}>
              {i > 0 ? <Divider /> : null}
              <Text variant="label">{c.card}</Text>
              <Text variant="caption" tone="muted">{c.purchases === 1 ? '1 compra' : `${c.purchases} compras`} · se registra en {accounts.find((a) => a.id === c.accountId)?.name ?? '—'}</Text>
              {suggested ? (
                <Button kind="secondary" icon="check" label={`Registrar en ${suggested.name}`} onPress={() => onAssignCard(c.card, suggested.id)} />
              ) : null}
              <AccountPicker accounts={accounts} value={c.accountId} onChange={(accountId) => accountId !== c.accountId && onAssignCard(c.card, accountId)} />
            </View>
            );
          })
        )}
      </Card>

      <SectionTitle title="Acciones" />
      <Card style={{ gap: space.sm }}>
        <Button kind="secondary" label="Ver guía" onPress={() => router.push('/integrations/ios-shortcuts-guide')} />
        <Button kind="secondary" label="Regenerar token" busy={busy === 'rotate'} onPress={onRotate} />
        <Button kind="danger" label="Desconectar" busy={busy === 'disconnect'} onPress={onDisconnect} />
      </Card>
    </>
  );
}

/** The token is shown exactly once, right after it is issued. */
function TokenSheet({ issued, installUrl, onClose }: { issued: IssuedToken | null; installUrl: string | null; onClose: () => void }) {
  const p = usePalette();
  const toast = useToast();
  const [endpoint, setEndpoint] = useState<string | null>(null);
  useEffect(() => {
    if (issued) void transactionsEndpoint().then(setEndpoint);
  }, [issued]);
  const copy = async (text: string, what: string) => {
    await Clipboard.setStringAsync(text);
    toast({ message: `${what} copiado` });
  };
  return (
    <Sheet visible={!!issued} onClose={onClose} title="Tu token para Atajos">
      <Text tone="muted">Cópialo ahora y pégalo en tu atajo. Por seguridad no volveremos a mostrarlo; si lo pierdes, genera otro.</Text>
      <View style={{ backgroundColor: p.surface2, borderRadius: radius.md, padding: space.md }}>
        <RNText selectable style={{ fontFamily: 'monospace', fontSize: 13, color: p.text }} accessibilityLabel="Token">{issued?.token ?? ''}</RNText>
      </View>
      {installUrl ? (
        <>
          <Button
            label="Copiar token e instalar atajo"
            icon="wallet"
            onPress={() => {
              if (!issued) return;
              // Both inside the tap: browsers only allow clipboard and opening a page from a gesture.
              void copy(issued.token, 'Token');
              void Linking.openURL(installUrl);
            }}
          />
          <Text variant="caption" tone="muted">
            Atajos te pedirá el token al instalar: pégalo después de «Bearer ». Después crea la automatización «Wallet» como dice la guía (Diccionario + Ejecutar atajo).
          </Text>
          <CopyButton text={issued?.token ?? ''} label="Solo copiar token" copiedLabel="Token copiado" />
        </>
      ) : (
        <CopyButton kind="primary" text={issued?.token ?? ''} label="Copiar token" copiedLabel="Token copiado" />
      )}
      {endpoint ? (
        <>
          <Text variant="caption" tone="muted">Dirección para «Obtener contenido de URL»:</Text>
          <RNText selectable style={{ fontFamily: 'monospace', fontSize: 12, color: p.textMuted }}>{endpoint}</RNText>
          <CopyButton text={endpoint} label="Copiar dirección" copiedLabel="Dirección copiada" />
        </>
      ) : null}
      <Button
        kind="ghost"
        label="Ya lo guardé · Ver guía"
        onPress={() => {
          onClose();
          router.push('/integrations/ios-shortcuts-guide');
        }}
      />
    </Sheet>
  );
}

const ICLOUD_SHORTCUT = /^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}$/;

/**
 * Admins: the Apple Pay Shortcut shared from an iPhone as an iCloud link, so
 * friends install it in one tap (Atajos asks each one for their own token).
 */
function ShareShortcut({ installUrl, onSaved }: { installUrl: string | null; onSaved: () => void }) {
  const toast = useToast();
  const [url, setUrl] = useState(installUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (value: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await setShortcutInstallUrl(value);
      toast({ message: value ? 'Listo: aparecerá «Instalar atajo» al conectar' : 'Enlace quitado' });
      if (!value) setUrl('');
      onSaved();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const clean = url.trim().replace(/\/$/, '');
  return (
    <>
      <SectionTitle title="Compartir el atajo (administrador)" />
      <Card style={{ gap: space.md }}>
        <Text variant="caption" tone="muted">
          Para que tus amigos no armen el envío a mano: crea un atajo normal «Siena · Apple Pay» que reciba cualquier entrada, lea amount, merchant y card con «Obtener valor de diccionario» de la Entrada del atajo y los envíe con «Obtener contenido de URL». Pon los encabezados como «Pregunta de importación» (respuesta predeterminada: Authorization = «Bearer » sin token) y compártelo con «Copiar enlace de iCloud». Pega aquí el enlace.
        </Text>
        <Field label="Enlace de iCloud del atajo">
          <Input value={url} onChangeText={setUrl} placeholder="https://www.icloud.com/shortcuts/…" autoCapitalize="none" autoCorrect={false} keyboardType="url" accessibilityLabel="Enlace de iCloud del atajo" />
        </Field>
        {error ? <Banner tone="negative">{error}</Banner> : null}
        <Button label="Guardar enlace" busy={busy} disabled={!ICLOUD_SHORTCUT.test(clean) || clean === installUrl} onPress={() => void save(clean)} />
        {installUrl ? <Button kind="ghost" label="Quitar enlace" onPress={() => void save(null)} /> : null}
      </Card>
    </>
  );
}
