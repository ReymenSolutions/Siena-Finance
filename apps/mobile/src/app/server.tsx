import { router } from 'expo-router';
import { useState } from 'react';
import { errorMessage } from '../data/errors';
import { formatTimeAgo } from '../data/format';
import { useData } from '../data/session';
import { aiCloudEnabled, setAiCloud } from '../features/ai';
import { lastMarketRefresh, marketAutoEnabled, setMarketAuto, useMarketRefresh } from '../features/market';
import { defaultRelayUrl, deviceName, forgetDevice, pairDevice, pairedRelayUrl } from '../features/shortcuts-relay';
import { ConfirmSheet, useToast } from '../ui/feedback';
import { Banner, Button, Card, Field, Input, Loading, Row, Screen, SectionTitle, Text, Toggle } from '../ui/primitives';

/**
 * «Servidor Siena»: your own server (deploy/siena). One pairing enables
 * automatic prices and exchange rates (Alpha 0.4) and the Apple Pay relay.
 */
export default function Server() {
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const { data: url } = useData(() => pairedRelayUrl(), [version]);
  const [input, setInput] = useState(defaultRelayUrl());
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [auto, setAuto] = useState(marketAutoEnabled());
  const [aiOn, setAiOn] = useState(aiCloudEnabled());
  const refresh = useMarketRefresh();
  const last = refresh.result?.at ?? lastMarketRefresh();

  if (url === undefined) return <Screen back title="Servidor Siena"><Loading /></Screen>;

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      await pairDevice(input, code, deviceName());
      setCode('');
      setVersion((v) => v + 1);
      toast({ message: 'Conectado a tu servidor' });
      await refresh.run();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title="Servidor Siena">
      {url ? (
        <>
          <Card>
            <Text variant="label" tone="muted">Conectado</Text>
            <Text>{url}</Text>
            <Text variant="caption" tone="muted">Este teléfono guarda su credencial en el llavero. Tus datos financieros siguen en el teléfono.</Text>
          </Card>
          <SectionTitle title="Precios y tipos de cambio" />
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ flex: 1 }}>Actualizar automáticamente</Text>
              <Toggle value={auto} accessibilityLabel="Actualizar precios automáticamente" onValueChange={(v) => (setAuto(v), setMarketAuto(v))} />
            </Row>
            <Text variant="caption" tone="muted">
              Al abrir Siena (cada 15 minutos como máximo) se actualizan los precios de tus acciones y favoritos, y los tipos de cambio de las monedas que usas. Sin conexión se mantienen los últimos.
            </Text>
            <Text variant="caption" tone="muted">{last ? `Última actualización: ${formatTimeAgo(last).toLowerCase()}` : 'Aún no se ha actualizado.'}</Text>
            {refresh.result?.problems.length ? <Banner tone="warning">{refresh.result.problems.join(' · ')}</Banner> : null}
            <Button kind="secondary" label="Actualizar ahora" busy={refresh.busy} onPress={() => void refresh.run()} />
          </Card>
          <SectionTitle title="Siena IA" />
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ flex: 1 }}>IA en la nube</Text>
              <Toggle value={aiOn} accessibilityLabel="IA en la nube" onValueChange={(v) => (setAiOn(v), setAiCloud(v))} />
            </Row>
            <Text variant="caption" tone="muted">
              Frases libres en el registro rápido, lectura de recibos y «Pregúntale a Siena». Tu servidor usa Claude (Anthropic) con la clave que configuraste. Solo se envía lo necesario: el texto que escribes, la foto del recibo o un resumen de tus cifras. Nada se guarda en el servidor y siempre confirmas antes de registrar.
            </Text>
          </Card>
          <SectionTitle title="Sincronización" />
          <Card onPress={() => router.push('/sync')} accessibilityLabel="Abrir sincronización">
            <Text>Tus datos en todos tus dispositivos</Text>
            <Text variant="caption" tone="muted">Cifrados en el teléfono con tu frase secreta; tu servidor no puede leerlos.</Text>
          </Card>
          <Button kind="ghost" label="Desconectar este teléfono" onPress={() => setConfirm(true)} />
        </>
      ) : (
        <>
          <Text tone="muted">
            Conecta Siena con tu servidor (deploy/siena) para tener precios de acciones y tipos de cambio automáticos, y registrar compras de Apple Pay con Atajos.
          </Text>
          <Field label="Dirección del servidor">
            <Input value={input} onChangeText={setInput} placeholder="https://siena.tu-dominio" autoCapitalize="none" autoCorrect={false} keyboardType="url" accessibilityLabel="Dirección del servidor" />
          </Field>
          <Field label="Código de emparejamiento" hint="Lo definiste al instalar el servidor (SIENA_RELAY_PAIRING_CODE). Solo se pide una vez.">
            <Input value={code} onChangeText={setCode} placeholder="Código" autoCapitalize="none" autoCorrect={false} secureTextEntry accessibilityLabel="Código de emparejamiento" />
          </Field>
          {error ? <Banner tone="negative">{error}</Banner> : null}
          <Button label="Conectar" busy={busy} disabled={!input || !code} onPress={() => void connect()} />
        </>
      )}
      <ConfirmSheet
        visible={confirm}
        title="¿Desconectar este teléfono?"
        message="Dejarán de actualizarse los precios y de llegar compras de Apple Pay. Tus datos no se borran. Para volver a conectar necesitarás el código de emparejamiento."
        confirmLabel="Desconectar"
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          void forgetDevice().then(() => setVersion((v) => v + 1));
        }}
      />
    </Screen>
  );
}
