import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatShortDate } from '../data/format';
import { useData } from '../data/session';
import type { BillingMethod } from '../features/billing';
import { billingInfo, openBillingPortal, startCheckout } from '../features/billing';
import type { PurchaseChoice } from '../features/siena-plus-purchase';
import { PurchaseOptions } from '../features/siena-plus-purchase';
import { aiUsage, redeemPromoCode } from '../features/shortcuts-relay';
import { refreshAiStatus } from '../features/ai-status';
import { Sheet, useToast } from '../ui/feedback';
import { Icon } from '../ui/Icon';
import { SienaLogo } from '../ui/Logo';
import { Banner, Button, Card, Field, Input, LoadFailed, Loading, Row, Screen, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

/**
 * «Siena+»: what it adds and how to buy it: a subscription that renews by itself, a month, or a single
 * payment (a year or for life), by card or Mercado Pago — or with a promo code. The card is typed on the
 * provider's page: Siena never sees it. The plan changes when the provider confirms the payment to the
 * server, so on coming back this screen waits a few seconds for it.
 */
export default function SienaPlus() {
  const p = usePalette();
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const { data, error, reload: reloadData } = useData(async () => ({ usage: await aiUsage(), billing: await billingInfo() }), [version]);
  const [redeeming, setRedeeming] = useState(false);
  const [paying, setPaying] = useState<BillingMethod | 'portal' | null>(null);
  // Coming back from the payment page: ?pago=ok (paid), pendiente (OXXO/SPEI not paid yet) or cancelado.
  const { pago } = useLocalSearchParams<{ pago?: string }>();
  const waiting = pago === 'ok' && data?.usage.plan !== 'PLUS';
  const confirming = pago === 'ok';
  useEffect(() => {
    if (!confirming) return;
    // The confirmation reaches the server a moment after the payment (also when it extends a Siena+ the person
    // already has): look again every 2 s for ~30 s.
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      setVersion((v) => v + 1);
      if (tries >= 15) clearInterval(timer);
    }, 2000);
    return () => clearInterval(timer);
  }, [confirming]);
  useEffect(() => {
    if (pago === 'ok' && data?.usage.plan === 'PLUS') void refreshAiStatus(true);
  }, [pago, data?.usage.plan]);

  if (error) return <Screen back title="Siena+"><Banner tone="warning">{errorMessage(error)}</Banner></Screen>;
  if (!data) return <Screen back title="Siena+">{error ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;

  const { usage, billing } = data;
  const plans = usage.plans ?? { free: 25, plus: 300 };
  const plus = usage.plan === 'PLUS';
  const payable = !!billing && (billing.available || !!billing.oneTime?.available);
  const forLife = plus && usage.quota !== null && !usage.planUntil; // nothing left to buy
  const pay = async (choice: PurchaseChoice) => {
    setPaying(choice.method);
    try {
      await startCheckout(choice.interval, choice.method, choice.renew);
    } catch (e) {
      toast({ message: errorMessage(e) });
      setPaying(null);
    }
  };
  const manage = async () => {
    setPaying('portal');
    try {
      await openBillingPortal();
    } catch (e) {
      toast({ message: errorMessage(e) });
      setPaying(null);
    }
  };
  const benefits = [
    { title: `${plans.plus} usos de IA al mes`, body: `En el plan gratis son ${plans.free}. Se renuevan cada día 1.` },
    { title: 'Registra con una frase', body: 'Escribe o dicta «súper 850, gasolina 950» y Siena lo entiende con IA.' },
    { title: 'Escanea tus recibos', body: 'Una foto del ticket y Siena llena monto, comercio y categoría.' },
    { title: 'Pregúntale a Siena', body: '«¿Cuánto gasté en comida este mes?» y respuestas sobre tus finanzas.' },
    { title: 'Apoyas a Siena', body: 'Ayudas a cubrir el servidor y la IA, y a que siga mejorando.' },
  ];

  return (
    <Screen back title="">
      <View style={{ alignItems: 'center', gap: space.sm }}>
        <SienaLogo size={72} />
        <Text variant="display" accessibilityRole="header">Siena+</Text>
        <Text tone="muted" style={{ textAlign: 'center' }}>Más IA para registrar y entender tus finanzas en segundos.</Text>
      </View>

      {waiting ? <Banner tone="accent">Estamos confirmando tu pago. Esto tarda solo unos segundos…</Banner> : null}
      {pago === 'pendiente' && !plus ? (
        <Banner tone="accent">Tu pago está pendiente. En cuanto Mercado Pago lo confirme, Siena+ se activa solo; con OXXO o transferencia puede tardar unas horas. No necesitas hacer nada más aquí.</Banner>
      ) : null}
      {pago === 'ok' && plus ? <Banner tone="accent">¡Gracias por suscribirte! Siena+ ya está activo en tu cuenta.</Banner> : null}
      {pago === 'cancelado' && !plus ? <Banner tone="warning">No se hizo ningún cobro. Cuando quieras, puedes suscribirte otra vez.</Banner> : null}
      {plus ? (
        <Banner tone="accent">
          {usage.quota === null ? 'Administras este servidor: ya tienes todo sin límite.' : usage.planUntil ? `Tienes Siena+ hasta el ${formatShortDate(usage.planUntil)}.` : 'Tienes Siena+ sin fecha de fin.'}
        </Banner>
      ) : null}

      <View style={{ gap: space.md }}>
        {benefits.map((b) => (
          <Row key={b.title} gap={space.md} style={{ alignItems: 'flex-start' }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: p.accentSoft, alignItems: 'center', justifyContent: 'center', marginTop: 2 }}>
              <Icon name="check" size={16} color={p.accentInk} />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="label">{b.title}</Text>
              <Text variant="caption" tone="muted">{b.body}</Text>
            </View>
          </Row>
        ))}
      </View>

      {billing?.paying ? (
        <Banner tone="accent">Tu suscripción está activa y se renueva sola. Puedes cambiar tu tarjeta, ver tus facturas o cancelarla cuando quieras.</Banner>
      ) : forLife ? (
        <Banner tone="accent">Tu Siena+ es de por vida: no necesitas volver a pagar.</Banner>
      ) : billing && payable ? (
        <PurchaseOptions billing={billing} paying={paying} onPay={(choice) => void pay(choice)} />
      ) : (
        <>
          <PurchaseOptions billing={null} preview paying={null} onPay={() => undefined} />
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            El pago dentro de Siena llega muy pronto. Mientras, activa Siena+ con un código que te dé quien administra tu servidor.
          </Text>
        </>
      )}
      {billing?.canManage ? <Button kind={billing.paying ? 'primary' : 'secondary'} label={billing.paying ? 'Administrar suscripción' : 'Ver mis pagos y facturas'} busy={paying === 'portal'} disabled={paying !== null} onPress={() => void manage()} /> : null}
      <Button kind="secondary" icon="spark" label="Tengo un código promocional" onPress={() => setRedeeming(true)} />
      <Card style={{ borderRadius: radius.md }}>
        <Text variant="caption" tone="faint" style={{ textAlign: 'center' }}>
          Siena nunca tendrá anuncios ni venderá tus datos, en ningún plan. Todo lo básico —cuentas, movimientos, presupuestos, Apple Pay y reportes— es gratis y sin límite.
        </Text>
      </Card>

      <RedeemSheet
        visible={redeeming}
        onClose={() => setRedeeming(false)}
        onDone={(until) => {
          setRedeeming(false);
          setVersion((v) => v + 1);
          void refreshAiStatus(true);
          toast({ message: until ? `¡Listo! Tienes Siena+ hasta el ${formatShortDate(until)}` : '¡Listo! Tienes Siena+' });
        }}
      />
    </Screen>
  );
}

function RedeemSheet({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: (until: string | null) => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const redeem = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await redeemPromoCode(code);
      setCode('');
      onDone(r.planUntil);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Código promocional">
      <Text variant="caption" tone="muted">Escribe el código que te dieron. Suma sus días de Siena+ a los que ya tengas.</Text>
      <Field label="Código">
        <Input value={code} onChangeText={(t) => setCode(t.toUpperCase())} placeholder="SIENA-XXXXXX" autoCapitalize="characters" autoCorrect={false} accessibilityLabel="Código promocional" />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Canjear" busy={busy} disabled={code.trim().length < 4 || busy} onPress={() => void redeem()} />
    </Sheet>
  );
}
