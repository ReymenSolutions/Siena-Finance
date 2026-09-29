import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Text as RNText, View } from 'react-native';
import { ShortcutIllustration, shortcutMocks } from '../../features/shortcut-illustrations';
import { shortcutInstallUrl, transactionsEndpoint } from '../../features/shortcuts-relay';
import { useToast } from '../../ui/feedback';
import { Banner, Button, Card, Row, Screen, SectionTitle, Text } from '../../ui/primitives';
import { radius, space, usePalette } from '../../ui/theme';

/** iOS 17–18 call the trigger «Transacción»; iOS 26 renamed it «Wallet». Earlier versions lack it. */
function iosTrigger(): { name: string; supported: boolean; version: number | null } {
  if (Platform.OS !== 'ios') return { name: 'Wallet (iOS 26) o Transacción (iOS 17 y 18)', supported: true, version: null };
  const version = Number.parseInt(String(Platform.Version), 10);
  if (version < 17) return { name: 'Transacción', supported: false, version };
  return { name: version >= 26 ? 'Wallet' : 'Transacción', supported: true, version };
}

const BODY = `{
  "amount": «Importe»,
  "merchant": «Comercio»,
  "card": «Tarjeta o pase»,
  "paymentMethod": "APPLE_PAY"
}`;

function Step({ n, title, mock, children }: { n: number; title: string; mock: ReturnType<typeof shortcutMocks>[number]; children: React.ReactNode }) {
  const p = usePalette();
  return (
    <Card style={{ gap: space.sm }}>
      <Row gap={space.md} style={{ alignItems: 'center' }}>
        <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="label" style={{ color: p.accentText }}>{n}</Text>
        </View>
        <Text variant="heading" style={{ flex: 1 }}>{title}</Text>
      </Row>
      {children}
      <ShortcutIllustration step={n} mock={mock} />
    </Card>
  );
}

/** Step-by-step guide to create the Apple Pay automation (and the manual «Gasto rápido» shortcut). */
export default function IosShortcutsGuide() {
  const p = usePalette();
  const toast = useToast();
  const trigger = iosTrigger();
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [installUrl, setInstallUrl] = useState<string | null>(null);
  useEffect(() => {
    void transactionsEndpoint().then(setEndpoint);
    void shortcutInstallUrl().then(setInstallUrl);
  }, []);
  const copy = async (text: string, what: string) => {
    await Clipboard.setStringAsync(text);
    toast({ message: `${what} copiado` });
  };
  const mocks = shortcutMocks(trigger.name, endpoint);
  const mono = { fontFamily: 'monospace', fontSize: 12, color: p.text } as const;

  return (
    <Screen back title="Configurar automatización">
      {!trigger.supported ? (
        <Banner tone="warning">Tu iPhone tiene iOS {trigger.version}. La automatización de pagos requiere iOS 17 o posterior. Aún puedes usar el atajo manual «Gasto rápido».</Banner>
      ) : null}
      <Text tone="muted">
        Tarda unos 3 minutos. Siena solo recibe lo que iOS entrega al atajo: importe, comercio y el nombre de la tarjeta en Wallet (nunca su número). Funciona con pagos presenciales con Apple Pay; las compras en línea no activan la automatización.
      </Text>

      {installUrl ? (
        <Card style={{ gap: space.sm }}>
          <Text variant="heading">Opción rápida: instala el atajo</Text>
          <Text tone="muted">1. En Siena, conecta iOS Shortcuts (o «Regenerar token») y toca «Copiar token e instalar atajo».</Text>
          <Text tone="muted">2. En Atajos toca «Agregar atajo» y, cuando te pregunte, pega el token después de «Bearer ».</Text>
          <Text tone="muted">3. Automatización → Nueva → «{trigger.name}» → elige tus tarjetas → «Ejecutar inmediatamente» → «Nueva automatización en blanco».</Text>
          <Text tone="muted">4. Agrega «Diccionario» con tres textos: amount = Importe, merchant = Comercio, card = Tarjeta o pase (de la Entrada del atajo).</Text>
          <Text tone="muted">5. Agrega «Ejecutar atajo» → «Siena · Apple Pay», con Entrada = Diccionario.</Text>
          <Text variant="caption" tone="faint">Así te saltas los pasos de abajo, que sirven para armarlo a mano.</Text>
        </Card>
      ) : null}

      <Step n={1} mock={mocks[1]!} title="Abre Atajos">
        <Text tone="muted">Abre la app Atajos de tu iPhone.</Text>
      </Step>
      <Step n={2} mock={mocks[2]!} title="Ve a Automatización">
        <Text tone="muted">Toca la pestaña Automatización y luego «Nueva automatización» (o el botón +).</Text>
      </Step>
      <Step n={3} mock={mocks[3]!} title={`Elige «${trigger.name}»`}>
        <Text tone="muted">
          Es la automatización que se activa al acercar una tarjeta de Wallet. Marca «Ejecutar inmediatamente» para que no te pregunte cada vez.
        </Text>
      </Step>
      <Step n={4} mock={mocks[4]!} title="Selecciona tus tarjetas">
        <Text tone="muted">Elige las tarjetas con las que pagas. Si quieres, limita por categorías o comercios. Si mandas la tarjeta, en Siena eliges en qué cuenta se registra cada una; si no, todo va a la cuenta que elegiste.</Text>
      </Step>
      <Step n={5} mock={mocks[5]!} title="Usa los datos de la compra">
        <Text tone="muted">
          En la acción de envío usarás la «Entrada del atajo»: Importe, Comercio y Tarjeta o pase (en inglés: Amount, Merchant y Card or Pass). Si activaste la ubicación en Siena, agrega antes «Obtener ubicación actual» (opcional; la compra se guarda aunque falle).
        </Text>
      </Step>
      <Step n={6} mock={mocks[6]!} title="Envía la compra a Siena">
        <Text tone="muted">Agrega «Obtener contenido de URL» con:</Text>
        <Text variant="caption" tone="muted">Método: POST · Cuerpo: JSON</Text>
        <Text variant="caption" tone="muted">URL:</Text>
        <RNText selectable style={mono}>{endpoint ?? 'https://siena.tu-dominio/api/shortcuts/v1/transactions'}</RNText>
        {endpoint ? <Button kind="secondary" label="Copiar URL" onPress={() => void copy(endpoint, 'URL')} /> : null}
        <Text variant="caption" tone="muted">Encabezado: Authorization = Bearer «tu token» (el que copiaste al conectar).</Text>
        <Text variant="caption" tone="muted">Cuerpo:</Text>
        <View style={{ backgroundColor: p.surface2, borderRadius: radius.md, padding: space.md }}>
          <RNText selectable style={mono}>{BODY}</RNText>
        </View>
        <Text variant="caption" tone="faint">
          Todos los campos son de tipo Texto. Para cada valor toca «Seleccionar variable» → «Entrada del atajo» y elige la propiedad. Opcional al final: «Mostrar notificación» con el mensaje de la respuesta.
        </Text>
      </Step>
      <Step n={7} mock={mocks[7]!} title="Prueba la integración">
        <Text tone="muted">En Siena toca «Enviar gasto de prueba». O ejecuta tu atajo agregando "isTest": true al cuerpo: no afecta tus cifras.</Text>
        <Button kind="secondary" label="Ir a probar" onPress={() => router.back()} />
      </Step>

      <SectionTitle title="Atajo manual: Gasto rápido" />
      <Card style={{ gap: space.sm }}>
        <Text tone="muted">Usa el mismo token para registrar un gasto sin pagar con Apple Pay:</Text>
        <Text tone="muted">1. «Solicitar entrada» de tipo Número: «¿Cuánto gastaste?» (teclado numérico).</Text>
        <Text tone="muted">2. «Solicitar entrada» de tipo Texto: «¿Qué compraste?».</Text>
        <Text tone="muted">3. «Obtener contenido de URL» con la misma URL y encabezado, y el cuerpo:</Text>
        <View style={{ backgroundColor: p.surface2, borderRadius: radius.md, padding: space.md }}>
          <RNText selectable style={mono}>{`{ "amount": «Número», "merchant": «Texto», "paymentMethod": "MANUAL" }`}</RNText>
        </View>
      </Card>

      <SectionTitle title="Qué puede y qué no puede hacer iOS" />
      <Card style={{ gap: space.xs }}>
        {[
          'Se activa con pagos presenciales con Apple Pay (NFC). No con compras en línea o dentro de apps.',
          'iOS entrega importe, comercio y tarjeta. No entrega número de tarjeta, id del banco ni historial de Wallet.',
          'Con algunos bancos el importe o el comercio llegan vacíos o tarde; Siena lo registra como «Por revisar».',
          'La automatización puede activarse también con pagos rechazados: revisa si ves un gasto que no se cobró.',
          'Si el atajo corre dos veces seguidas con la misma compra, Siena la registra una sola vez.',
        ].map((line) => (
          <Row key={line} gap={space.sm} style={{ alignItems: 'flex-start' }}>
            <Text tone="muted">•</Text>
            <Text variant="caption" tone="muted" style={{ flex: 1 }}>{line}</Text>
          </Row>
        ))}
      </Card>
    </Screen>
  );
}
