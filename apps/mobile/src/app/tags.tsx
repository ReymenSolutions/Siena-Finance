import type { Tag } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { ConfirmSheet, Sheet } from '../ui/feedback';
import { Banner, Button, Card, Divider, EmptyState, Field, Input, ListItem, LoadFailed, Loading, Screen } from '../ui/primitives';

/** Independent tags (spec §31). Created while registering: "#ViajeCancun". */
export default function Tags() {
  const session = useReady();
  const [editing, setEditing] = useState<Tag | null>(null);
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    return snapshot.tags.map((t) => ({ tag: t, count: snapshot.transactions.filter((tx) => tx.deletedAt === null && tx.tagIds.includes(t.id)).length }));
  });
  if (!data) return <Screen back title="Etiquetas">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  return (
    <Screen back title="Etiquetas">
      {data.length === 0 ? (
        <EmptyState title="Sin etiquetas" message="Agrégalas al registrar un movimiento, por ejemplo #ViajeCancun o #Trabajo." action={{ label: 'Registrar gasto', onPress: () => router.push('/expense/new') }} />
      ) : (
        <Card>
          {data.map(({ tag, count }, i) => (
            <View key={tag.id}>
              {i > 0 ? <Divider /> : null}
              <ListItem title={`#${tag.name}`} subtitle={`${count} movimiento(s)`} onPress={() => (setEditing(tag), setName(tag.name), setError(null))} />
            </View>
          ))}
        </Card>
      )}
      <Sheet visible={editing !== null} onClose={() => setEditing(null)} title="Editar etiqueta">
        <Field label="Nombre"><Input value={name} onChangeText={setName} autoCapitalize="none" /></Field>
        {error ? <Banner tone="negative">{error}</Banner> : null}
        <Button
          label="Guardar"
          onPress={async () => {
            try {
              await session.services.tags.renameTag(session.ctx, editing!.id, name);
              setEditing(null);
              session.refresh();
            } catch (e) {
              setError(errorMessage(e));
            }
          }}
        />
        <Button kind="danger" label="Eliminar etiqueta" onPress={() => setConfirm(true)} />
      </Sheet>
      <ConfirmSheet
        visible={confirm}
        title="¿Eliminar etiqueta?"
        message="Los movimientos no se eliminan; solo dejarán de mostrar esta etiqueta."
        confirmLabel="Eliminar"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          await session.services.tags.deleteTag(session.ctx, editing!.id);
          setEditing(null);
          session.refresh();
        }}
      />
    </Screen>
  );
}
