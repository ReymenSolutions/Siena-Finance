import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatShortDate } from '../data/format';
import { useData } from '../data/session';
import { aiUsage, redeemPromoCode } from '../features/shortcuts-relay';
import { refreshAiStatus } from '../features/ai-status';
import { Sheet, useToast } from '../ui/feedback';
import { Icon } from '../ui/Icon';
import { SienaLogo } from '../ui/Logo';
import { Banner, Button, Card, Field, Input, Loading, Row, Screen, Segmented, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

/** Prices shown for Siena+ (MXN). Payments arrive in phase 3; until then, promo codes. */
const PRICES = { monthly: 49, annual: 399 } as const;
const ANNUAL_DISCOUNT = Math.round((1 - PRICES.annual / (PRICES.monthly * 12)) * 100);

/**
 * «Siena+»: what it adds, monthly or annual, and a promo code to redeem.
 * Paying in the app comes later (phase 3); today Siena+ comes from a code or
 * from the server's administrator.
 */
export default function SienaPlus() {
  const p = usePalette();
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const { data, error } = useData(() => aiUsage(), [version]);
  const [period, setPeriod] = useState<'monthly' | 'annual'>('annual');
  const [redeeming, setRedeeming] = useState(false);

  if (error) return <Screen back title="Siena+"><Banner tone="warning">{errorMessage(error)}</Banner></Screen>;
  if (!data) return <Screen back title="Siena+"><Loading /></Screen>;

  const plans = data.plans ?? { free: 25, plus: 300 };
  const plus = data.plan === 'PLUS';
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

      {plus ? (
        <Banner tone="accent">
          {data.quota === null ? 'Administras este servidor: ya tienes todo sin límite.' : data.planUntil ? `Tienes Siena+ hasta el ${formatShortDate(data.planUntil)}.` : 'Tienes Siena+ sin fecha de fin.'}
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

      <Segmented
        options={[
          { value: 'monthly', label: 'Mensual' },
          { value: 'annual', label: `Anual  −${ANNUAL_DISCOUNT}%` },
        ]}
        value={period}
        onChange={setPeriod}
      />
      <View style={{ alignItems: 'center', gap: 2 }}>
        <Row gap={space.xs} style={{ alignItems: 'flex-end' }}>
          <Text variant="display" style={{ fontSize: 48, lineHeight: 54 }}>${period === 'monthly' ? PRICES.monthly : PRICES.annual}</Text>
          <Text tone="muted" style={{ marginBottom: 8 }}>MXN {period === 'monthly' ? '/ mes' : '/ año'}</Text>
        </Row>
        {period === 'annual' ? <Text tone="accent">solo ${(PRICES.annual / 12).toFixed(2)} al mes</Text> : <Text tone="muted">Cancela cuando quieras</Text>}
      </View>

      <Button kind="secondary" icon="spark" label="Tengo un código promocional" onPress={() => setRedeeming(true)} />
      <Button label="Suscribirse" disabled onPress={() => undefined} />
      <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
        El pago dentro de Siena llega muy pronto. Mientras, activa Siena+ con un código que te dé quien administra tu servidor.
      </Text>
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
