import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useToast } from '../ui/feedback';
import { Row, Text, Toggle } from '../ui/primitives';
import { aiCloudEnabled, refreshAiCloud, setAiCloud } from './ai';

/**
 * «IA en la nube» on or off, with what it sends. With an account the choice is
 * the account's (all its devices, and the server enforces it); on by default.
 */
export function AiCloudRow({ signedIn }: { signedIn: boolean }) {
  const toast = useToast();
  const [on, setOn] = useState(aiCloudEnabled());
  useEffect(() => {
    let alive = true;
    void refreshAiCloud(true).then(() => alive && setOn(aiCloudEnabled()));
    return () => {
      alive = false;
    };
  }, []);
  const change = (next: boolean) => {
    setOn(next);
    setAiCloud(next).catch((e: unknown) => {
      setOn(!next);
      void setAiCloud(!next).catch(() => undefined);
      toast({ message: errorMessage(e) });
    });
  };
  return (
    <View style={{ gap: 6 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Text>IA en la nube</Text>
          <Text variant="caption" tone="muted">
            {on ? 'Activada' : 'Desactivada'}
            {signedIn ? ' en todos tus dispositivos' : ' en este dispositivo'}
          </Text>
        </View>
        <Toggle value={on} accessibilityLabel="IA en la nube" onValueChange={change} />
      </Row>
      <Text variant="caption" tone="muted">
        Para el registro por frase, leer recibos y estados de cuenta en PDF, y «Pregúntale a Siena», se envía a tu servidor Siena solo lo necesario (el texto que escribes, la foto o el PDF, o un resumen de tus cifras), y él lo pasa a la IA
        (Claude, de Anthropic). No se guarda y siempre confirmas antes de registrar. Apagada, nada tuyo sale hacia la IA; todo lo demás de Siena funciona igual.
      </Text>
    </View>
  );
}
