import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef } from 'react';
import { View } from 'react-native';
import { Button, Text } from '../ui/primitives';
import { radius } from '../ui/theme';

/** Reads a QR once; only codes that pass `accept` are delivered. */
export function QrScanner({ accept, onScan, onCancel }: { accept: (data: string) => boolean; onScan: (data: string) => void; onCancel: () => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const done = useRef(false);
  if (!permission) return null;
  if (!permission.granted) {
    return (
      <View style={{ gap: 8 }}>
        <Text tone="muted">Siena necesita la cámara para leer el código QR de la invitación. Solo se usa mientras esta pantalla está abierta.</Text>
        <Button label="Permitir cámara" onPress={() => void requestPermission()} />
        <Button kind="ghost" label="Cancelar" onPress={onCancel} />
      </View>
    );
  }
  return (
    <View style={{ gap: 8 }}>
      <View style={{ height: 300, borderRadius: radius.lg, overflow: 'hidden' }}>
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={(result) => {
            if (done.current || !accept(result.data)) return;
            done.current = true;
            onScan(result.data);
          }}
        />
      </View>
      <Text variant="caption" tone="muted">Apunta al código QR que te muestran en el otro teléfono.</Text>
      <Button kind="ghost" label="Cancelar" onPress={onCancel} />
    </View>
  );
}
