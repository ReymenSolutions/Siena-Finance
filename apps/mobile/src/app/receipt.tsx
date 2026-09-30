import type { LocalDate } from '@siena/domain';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatLongDate } from '../data/format';
import { useData, useReady } from '../data/session';
import type { ReceiptScan } from '../features/ai';
import { aiReceipt, useAiAvailable } from '../features/ai';
import { AiPausedCard } from '../features/ai-lock';
import { useAiPaused } from '../features/ai-status';
import { today } from '../features/lookups';
import { Banner, Button, Card, Divider, Loading, Row, Screen, Text } from '../ui/primitives';
import { radius, space } from '../ui/theme';

const MAX_BASE64 = 3_900_000;

/**
 * «Escanear recibo» (Alpha 0.2): a photo of the ticket goes to your Siena
 * server, Claude reads merchant, total, date and items, and you review it in
 * the normal expense form before anything is saved. Nothing is stored on
 * the server.
 */
export default function Receipt() {
  const session = useReady();
  const day = today();
  const available = useAiAvailable();
  const aiPaused = useAiPaused();
  const { data: categories } = useData(async (s) => (await s.services.finance.snapshot(s.ctx)).categories);
  const [preview, setPreview] = useState<string | null>(null);
  const [scan, setScan] = useState<ReceiptScan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (available === null || !categories) return <Screen back title="Escanear recibo"><Loading /></Screen>;
  if (aiPaused) {
    return (
      <Screen back title="Escanear recibo">
        <AiPausedCard onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </Screen>
    );
  }
  if (!available) {
    return (
      <Screen back title="Escanear recibo">
        <Card>
          <Text variant="heading">Activa Siena IA</Text>
          <Text tone="muted">Para leer recibos, conecta tu servidor Siena y activa «IA en la nube». La foto se procesa en tu servidor y no se guarda.</Text>
          <Button label="Ir a Servidor Siena" onPress={() => router.replace('/server')} />
        </Card>
      </Screen>
    );
  }

  const pick = async (from: 'camera' | 'library') => {
    setError(null);
    setScan(null);
    try {
      if (from === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return setError('Siena necesita permiso de cámara para leer el recibo.');
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.45, base64: true, allowsEditing: false };
      const result = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset?.base64) return setError('No se pudo leer la imagen.');
      if (asset.base64.length > MAX_BASE64) return setError('La foto es muy pesada. Intenta más cerca del recibo o con menos resolución.');
      const mediaType = asset.mimeType === 'image/png' || asset.mimeType === 'image/webp' ? asset.mimeType : 'image/jpeg';
      setPreview(asset.uri);
      setBusy(true);
      const r = await aiReceipt(asset.base64, mediaType, {
        today: day,
        baseCurrency: session.workspace.baseCurrency,
        categories: categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
      });
      setScan(r);
      if (!r.entry) setError('No encontramos un total en la imagen. Prueba con una foto más clara del ticket.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const category = scan?.entry?.categoryId ? categories.find((c) => c.id === scan.entry!.categoryId)?.name : null;
  const review = () => {
    const e = scan!.entry!;
    router.replace({
      pathname: '/expense/new',
      params: {
        amount: e.amount,
        ...(e.merchant ? { merchant: e.merchant } : {}),
        ...(e.categoryId ? { categoryId: e.categoryId } : {}),
        date: e.occurredOn,
        source: 'RECEIPT',
        ...(scan!.items.length ? { note: scan!.items.slice(0, 12).map((i) => `${i.name} $${i.amount}`).join(' · ').slice(0, 480) } : {}),
      },
    } as never);
  };

  return (
    <Screen back title="Escanear recibo">
      <Text tone="muted">Toma una foto del ticket completo. Siena leerá el comercio, el total, la fecha y los artículos; tú revisas antes de guardar.</Text>
      <Row gap={space.sm}>
        <Button label="Tomar foto" icon="plus" busy={busy} onPress={() => void pick('camera')} style={{ flex: 1 }} />
        <Button kind="secondary" label="Elegir de fotos" disabled={busy} onPress={() => void pick('library')} style={{ flex: 1 }} />
      </Row>
      {preview ? <Image source={{ uri: preview }} style={{ width: '100%', height: 220, borderRadius: radius.md }} resizeMode="contain" accessibilityLabel="Foto del recibo" /> : null}
      {busy ? <Text tone="muted">Leyendo recibo…</Text> : null}
      {scan?.entry ? (
        <Card>
          <Text variant="label" tone="muted">Siena encontró</Text>
          <Text variant="title">${scan.entry.amount}{scan.entry.currency && scan.entry.currency !== session.workspace.baseCurrency ? ` ${scan.entry.currency}` : ''}</Text>
          <Text>{scan.entry.merchant ?? 'Comercio sin nombre'}</Text>
          <Text variant="caption" tone="muted">
            {formatLongDate(scan.entry.occurredOn as LocalDate)}
            {category ? ` · ${category}` : ' · sin categoría'}
          </Text>
          {scan.items.length > 0 ? (
            <View style={{ gap: 2 }}>
              <Divider />
              {scan.items.slice(0, 12).map((i, idx) => (
                <Row key={idx} style={{ justifyContent: 'space-between' }}>
                  <Text variant="caption" style={{ flex: 1 }} numberOfLines={1}>{i.name}</Text>
                  <Text variant="caption" tone="muted">${i.amount}</Text>
                </Row>
              ))}
              {scan.items.length > 12 ? <Text variant="caption" tone="faint">+{scan.items.length - 12} artículos</Text> : null}
            </View>
          ) : null}
          {scan.entry.reasons.length ? <Text variant="caption" tone="warning">{scan.entry.reasons.join(' · ')}</Text> : null}
          <Button label="Revisar y guardar" onPress={review} />
        </Card>
      ) : null}
      {error ? <Banner tone="warning">{error}</Banner> : null}
      <Text variant="caption" tone="faint">La foto se envía a tu servidor Siena solo para leerla y no se guarda ahí.</Text>
    </Screen>
  );
}
