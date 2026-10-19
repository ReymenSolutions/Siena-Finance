import type { MerchantRule } from '@siena/domain';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { CategoryPicker } from '../features/pickers';
import { ConfirmSheet, Sheet, useToast } from '../ui/feedback';
import { Banner, Button, Card, Divider, EmptyState, Field, Input, ListItem, LoadFailed, Loading, Row, Screen, SectionTitle, Text, Toggle } from '../ui/primitives';

/**
 * «Reglas de categorización»: when the merchant says X, the category is Y.
 * They apply to Apple Pay purchases, imported statements and the expense
 * forms, and always win over Siena's own guesses.
 */
export default function Rules() {
  const session = useReady();
  const toast = useToast();
  const [editing, setEditing] = useState<MerchantRule | 'new' | null>(null);
  const [merchant, setMerchant] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [applyToExisting, setApplyToExisting] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const [rules, categories] = await Promise.all([s.services.imports.merchantRules(s.ctx), s.services.categories.listCategories(s.ctx)]);
    return { rules: rules.filter((r) => r.source === 'USER'), categories };
  });
  if (!data) return <Screen back title="Reglas">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const categoryName = (id: string | null) => {
    const c = data.categories.find((x) => x.id === id);
    return c ? `${c.icon}  ${c.name}` : 'Sin categoría';
  };

  const open = (r: MerchantRule | 'new') => {
    setEditing(r);
    setError(null);
    setMerchant(r === 'new' ? '' : r.normalizedMerchant);
    setCategoryId(r === 'new' ? null : r.categoryId);
    setApplyToExisting(r === 'new');
  };

  const save = async () => {
    if (!categoryId) return setError('Elige una categoría');
    setBusy(true);
    setError(null);
    try {
      const r = await session.services.imports.saveMerchantRule(session.ctx, { merchant, categoryId, applyToExisting }, editing && editing !== 'new' ? editing.id : null);
      setEditing(null);
      toast({ message: r.recategorized > 0 ? `Regla guardada · ${r.recategorized} ${r.recategorized === 1 ? 'movimiento actualizado' : 'movimientos actualizados'}` : 'Regla guardada' });
      session.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title="Reglas de categorización">
      <Text tone="muted">Cuando un gasto sea de un comercio, Siena usa la categoría que elijas. Aplica a compras con Apple Pay, estados de cuenta importados y al registrar a mano.</Text>
      {data.rules.length === 0 ? (
        <EmptyState title="Sin reglas" message="Por ejemplo: OXXO → Supermercado, Spotify → Suscripciones. Siena también aprende sola cuando corriges una compra." action={{ label: 'Crear regla', onPress: () => open('new') }} />
      ) : (
        <>
          <SectionTitle title={`${data.rules.length} ${data.rules.length === 1 ? 'regla' : 'reglas'}`} />
          <Card>
            {data.rules.map((r, i) => (
              <View key={r.id}>
                {i > 0 ? <Divider /> : null}
                <ListItem title={r.normalizedMerchant} subtitle={`→ ${categoryName(r.categoryId)}${r.hits > 0 ? ` · aprendida de ${r.hits} ${r.hits === 1 ? 'corrección' : 'correcciones'}` : ''}`} onPress={() => open(r)} />
              </View>
            ))}
          </Card>
          <Button icon="plus" label="Nueva regla" onPress={() => open('new')} />
        </>
      )}

      <Sheet visible={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Nueva regla' : 'Editar regla'}>
        <Field label="Si el comercio dice" hint="También cuenta si aparece dentro del nombre: «OXXO» aplica a «OXXO INSURGENTES 12».">
          <Input value={merchant} onChangeText={setMerchant} placeholder="OXXO" accessibilityLabel="Comercio" autoFocus={editing === 'new'} />
        </Field>
        <Field label="Usar la categoría">
          <CategoryPicker categories={data.categories} kind="EXPENSE" value={categoryId} onChange={setCategoryId} />
        </Field>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text>Aplicar a gastos anteriores</Text>
            <Text variant="caption" tone="muted">Cambia la categoría de los gastos que ya tienes de ese comercio.</Text>
          </View>
          <Toggle value={applyToExisting} onValueChange={setApplyToExisting} accessibilityLabel="Aplicar a gastos anteriores" />
        </Row>
        {error ? <Banner tone="negative">{error}</Banner> : null}
        <Button label="Guardar" busy={busy} disabled={!merchant.trim() || !categoryId} onPress={save} />
        {editing && editing !== 'new' ? <Button kind="danger" label="Eliminar regla" onPress={() => setConfirm(true)} /> : null}
      </Sheet>
      <ConfirmSheet
        visible={confirm}
        title="¿Eliminar regla?"
        message="Tus movimientos no cambian. Las próximas compras de ese comercio se clasificarán solas otra vez."
        confirmLabel="Eliminar"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          try {
            if (editing && editing !== 'new') await session.services.imports.deleteMerchantRule(session.ctx, editing.id);
            setEditing(null);
            session.refresh();
          } catch (e) {
            setError(errorMessage(e));
          }
        }}
      />
    </Screen>
  );
}
