import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, View } from 'react-native';
import { errorMessage } from '../data/errors';
import type { FeedbackKind, Screenshot } from '../features/feedback';
import { appVersion, pickScreenshot, sendFeedback } from '../features/feedback';
import { hapticSuccess } from '../ui/feedback';
import { Icon } from '../ui/Icon';
import { Banner, Button, Card, Field, Input, Row, Screen, Segmented, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

/**
 * «Enviar comentario»: report a bug or suggest an improvement to whoever
 * runs this Siena, with an optional screenshot. It goes to the server's
 * administrators (Más → Administración → Comentarios).
 */
export default function SendFeedback() {
  const p = usePalette();
  const params = useLocalSearchParams<{ from?: string }>();
  const [kind, setKind] = useState<FeedbackKind>('BUG');
  const [message, setMessage] = useState('');
  const [screen, setScreen] = useState(params.from ?? '');
  const [image, setImage] = useState<Screenshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const attach = async () => {
    setError(null);
    try {
      const picked = await pickScreenshot();
      if (picked) setImage(picked);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendFeedback({ kind, message, screen, image });
      hapticSuccess();
      setSent(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Screen back title="Enviar comentario">
        <Card style={{ alignItems: 'center', gap: space.md }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" color={p.accentText} size={28} />
          </View>
          <Text variant="heading">¡Gracias!</Text>
          <Text tone="muted" style={{ textAlign: 'center' }}>
            {kind === 'BUG' ? 'Recibimos tu reporte. Lo revisaremos para corregirlo.' : 'Recibimos tu comentario. Nos ayuda a mejorar Siena.'}
          </Text>
          <Button label="Volver" onPress={() => (router.canGoBack() ? router.back() : router.replace('/more' as never))} />
          <Button kind="ghost" label="Enviar otro" onPress={() => (setSent(false), setMessage(''), setImage(null))} />
        </Card>
      </Screen>
    );
  }

  const placeholder =
    kind === 'BUG' ? '¿Qué pasó y qué esperabas que pasara? Ej. «Al guardar un gasto en Nu, el saldo no cambió».' : kind === 'IDEA' ? '¿Qué te gustaría que hiciera Siena?' : 'Cuéntanos';
  return (
    <Screen back title="Enviar comentario" footer={<Button icon="check" label="Enviar" busy={busy} disabled={message.trim().length < 3 || busy} onPress={() => void send()} />}>
      <Text tone="muted">Reporta un fallo o sugiere una mejora. Lo lee quien administra Siena; no se envía ningún dato de tus finanzas, solo lo que escribas y la captura que elijas.</Text>
      <Segmented
        options={[
          { value: 'BUG', label: 'Fallo' },
          { value: 'IDEA', label: 'Sugerencia' },
          { value: 'OTHER', label: 'Otro' },
        ]}
        value={kind}
        onChange={setKind}
      />
      <Field label={kind === 'BUG' ? '¿Qué pasó?' : 'Tu comentario'}>
        <Input value={message} onChangeText={setMessage} placeholder={placeholder} multiline numberOfLines={5} maxLength={2000} style={{ minHeight: 120, textAlignVertical: 'top' }} accessibilityLabel="Comentario" />
      </Field>
      {kind === 'BUG' ? (
        <Field label="¿En qué pantalla? (opcional)">
          <Input value={screen} onChangeText={setScreen} placeholder="Ej. Inicio, Metas, Importar estado de cuenta" maxLength={120} accessibilityLabel="Pantalla" />
        </Field>
      ) : null}
      {image ? (
        // Only the screenshot itself, at its own shape and outlined: no empty box around it.
        <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
          <Image
            source={{ uri: image.uri }}
            style={{ width: 120, height: Math.min(260, 120 / (image.aspect || 0.5)), borderRadius: radius.md, borderWidth: 1, borderColor: p.border }}
            resizeMode="cover"
            accessibilityLabel="Evidencia adjunta"
          />
          <View style={{ flex: 1, gap: space.xs }}>
            <Text variant="label">Evidencia adjunta</Text>
            <Text variant="caption" tone="muted">Revisa que no muestre algo que no quieras compartir.</Text>
            <Button kind="ghost" label="Cambiar" onPress={() => void attach()} />
            <Button kind="ghost" label="Quitar" onPress={() => setImage(null)} />
          </View>
        </Row>
      ) : (
        <Button kind="secondary" icon="plus" label="Subir evidencia (captura)" onPress={() => void attach()} />
      )}
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Text variant="caption" tone="faint">Versión {appVersion()}</Text>
    </Screen>
  );
}
