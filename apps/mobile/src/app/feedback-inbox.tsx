import { useState } from 'react';
import { Image, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatTimeAgo } from '../data/format';
import { useData } from '../data/session';
import type { FeedbackItem } from '../features/feedback';
import { FEEDBACK_KIND_LABEL } from '../features/feedback';
import { authCall } from '../features/shortcuts-relay';
import { ConfirmSheet, Sheet, useToast } from '../ui/feedback';
import { Banner, Button, Card, Divider, EmptyState, LoadFailed, Loading, Row, Screen, Segmented, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

/**
 * «Comentarios» (administrators): bugs and suggestions sent from «Enviar
 * comentario», with their screenshot. Mark them as read or resolved.
 */
export default function FeedbackInbox() {
  const p = usePalette();
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const { data, error, reload: reloadData } = useData(() => authCall<{ items: FeedbackItem[] }>('/feedback').then((r) => r.items), [version]);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [image, setImage] = useState<{ id: string; uri: string | null } | null>(null);
  const [deleting, setDeleting] = useState<FeedbackItem | null>(null);
  const reload = () => setVersion((v) => v + 1);

  if (error) return <Screen back title="Comentarios"><Banner tone="negative">{errorMessage(error)}</Banner></Screen>;
  if (!data) return <Screen back title="Comentarios">{error ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;

  const open = data.filter((f) => f.status !== 'DONE');
  const shown = filter === 'open' ? open : data;
  const setStatus = async (f: FeedbackItem, status: FeedbackItem['status'], message?: string) => {
    try {
      await authCall(`/feedback/${f.id}`, { method: 'PATCH', body: { status } });
      if (message) toast({ message });
      reload();
    } catch (e) {
      toast({ message: errorMessage(e) });
    }
  };
  const showImage = async (f: FeedbackItem) => {
    setImage({ id: f.id, uri: null });
    try {
      const r = await authCall<{ type: string; data: string }>(`/feedback/${f.id}/image`);
      setImage({ id: f.id, uri: `data:${r.type};base64,${r.data}` });
      if (f.status === 'NEW') void setStatus(f, 'READ');
    } catch (e) {
      setImage(null);
      toast({ message: errorMessage(e) });
    }
  };

  return (
    <Screen back title="Comentarios">
      <Text tone="muted">Fallos y sugerencias que envían las personas desde Más → Enviar comentario.</Text>
      <Segmented
        options={[
          { value: 'open', label: `Pendientes (${open.length})` },
          { value: 'all', label: `Todos (${data.length})` },
        ]}
        value={filter}
        onChange={setFilter}
      />
      {shown.length === 0 ? (
        <EmptyState title={filter === 'open' ? 'Nada pendiente' : 'Sin comentarios'} message="Cuando alguien envíe un fallo o una sugerencia aparecerá aquí, y te avisaremos." />
      ) : (
        <Card>
          {shown.map((f, i) => (
            <View key={f.id} style={{ gap: 6, opacity: f.status === 'DONE' ? 0.6 : 1 }}>
              {i > 0 ? <Divider /> : null}
              <Row gap={space.sm} style={{ alignItems: 'center' }}>
                <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: f.kind === 'BUG' ? p.surface2 : p.accentSoft }}>
                  <Text variant="caption" style={{ fontWeight: '800', color: f.kind === 'BUG' ? p.warning : p.accentInk }}>{FEEDBACK_KIND_LABEL[f.kind]}</Text>
                </View>
                {f.status === 'NEW' ? <Text variant="caption" style={{ color: p.accentInk, fontWeight: '800' }}>Nuevo</Text> : f.status === 'DONE' ? <Text variant="caption" tone="muted">Resuelto</Text> : null}
                <Text variant="caption" tone="muted" style={{ marginLeft: 'auto' }}>{formatTimeAgo(f.createdAt)}</Text>
              </Row>
              <Text>{f.message}</Text>
              <Text variant="caption" tone="muted">
                {[f.from ? `${f.from.name} · ${f.from.email}` : 'Cuenta eliminada', f.screen ? `Pantalla: ${f.screen}` : null, f.platform, f.appVersion ? `v${f.appVersion}` : null].filter(Boolean).join(' · ')}
              </Text>
              <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
                {f.hasImage ? <Button kind="secondary" label="Ver captura" onPress={() => void showImage(f)} /> : null}
                {f.status !== 'DONE' ? (
                  <Button kind="ghost" label="Marcar resuelto" onPress={() => void setStatus(f, 'DONE', 'Marcado como resuelto')} />
                ) : (
                  <Button kind="ghost" label="Reabrir" onPress={() => void setStatus(f, 'READ')} />
                )}
                {f.status === 'NEW' && !f.hasImage ? <Button kind="ghost" label="Marcar leído" onPress={() => void setStatus(f, 'READ')} /> : null}
                <Button kind="ghost" label="Eliminar" onPress={() => setDeleting(f)} />
              </Row>
            </View>
          ))}
        </Card>
      )}
      <Sheet visible={image !== null} onClose={() => setImage(null)} title="Captura">
        {image?.uri ? (
          <Image source={{ uri: image.uri }} style={{ width: '100%', height: 520, borderRadius: radius.md }} resizeMode="contain" accessibilityLabel="Captura del comentario" />
        ) : (
          <Loading />
        )}
      </Sheet>
      <ConfirmSheet
        visible={deleting !== null}
        title="¿Eliminar comentario?"
        message="Se borra del servidor, con su captura."
        confirmLabel="Eliminar"
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          const f = deleting!;
          setDeleting(null);
          void authCall(`/feedback/${f.id}`, { method: 'DELETE' })
            .then(() => (toast({ message: 'Comentario eliminado' }), reload()))
            .catch((e: unknown) => toast({ message: errorMessage(e) }));
        }}
      />
    </Screen>
  );
}
