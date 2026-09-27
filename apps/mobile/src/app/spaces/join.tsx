import { router } from 'expo-router';
import { useState } from 'react';
import { errorMessage } from '../../data/errors';
import { useReady } from '../../data/session';
import { QrScanner } from '../../features/QrScanner';
import { joinSharedSpace, parseInvite } from '../../features/spaces';
import { hapticSuccess, useToast } from '../../ui/feedback';
import { Banner, Button, Card, Field, Input, Screen, Text } from '../../ui/primitives';

export default function JoinSpace() {
  const session = useReady();
  const toast = useToast();
  const [text, setText] = useState('');
  const [name, setName] = useState(session.user?.displayName ?? '');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  let preview: string | null = null;
  try {
    preview = text.trim() ? parseInvite(text).n : null;
  } catch {
    preview = null;
  }

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      const w = await joinSharedSpace(session, text, name);
      hapticSuccess();
      toast({ message: `Te uniste a «${w.name}»` });
      router.dismissTo('/');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title="Unirme a un espacio" footer={<Button label="Unirme" busy={busy} disabled={!text.trim() || !name.trim()} onPress={() => void join()} />}>
      {scanning ? (
        <QrScanner
          accept={(data) => data.includes('siena-inv:')}
          onScan={(data) => {
            setText(data);
            setScanning(false);
          }}
          onCancel={() => setScanning(false)}
        />
      ) : (
        <Button kind="secondary" label="Escanear código QR" onPress={() => setScanning(true)} />
      )}
      <Field label="Invitación" hint="O pega el mensaje completo que te enviaron.">
        <Input value={text} onChangeText={setText} multiline autoCapitalize="none" autoCorrect={false} placeholder="Te invito a «Casa» en Siena…" accessibilityLabel="Invitación" style={{ minHeight: 110 }} />
      </Field>
      {preview !== null ? (
        <Card>
          <Text>Espacio: «{preview || 'Compartido'}»</Text>
          <Text variant="caption" tone="muted">Solo tendrás acceso a este espacio, no a las finanzas personales de nadie.</Text>
        </Card>
      ) : null}
      <Field label="Tu nombre en el espacio">
        <Input value={name} onChangeText={setName} accessibilityLabel="Tu nombre en el espacio" />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
