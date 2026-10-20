import type { Category, DuplicateGroup } from '@siena/domain';
import { Select } from '../ui/select';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { ConfirmSheet, Sheet } from '../ui/feedback';
import { Banner, Button, Card, ChipGroup, Divider, Field, Input, ListItem, LoadFailed, Loading, Screen, Segmented, Text } from '../ui/primitives';
import { radius, usePalette } from '../ui/theme';

const COLORS = ['#E07A5F', '#81B29A', '#3D5A80', '#6D597A', '#F2CC8F', '#E63946', '#2A9D8F', '#F4A261', '#457B9D', '#9B5DE5', '#00B4D8', '#588157', '#BC6C25', '#FF006E', '#495057', '#ADB5BD'];

/** Categories (spec §30): create, edit, delete, icon, colour, subcategories. */
export default function Categories() {
  const session = useReady();
  const p = usePalette();
  const [kind, setKind] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('•');
  const [color, setColor] = useState(COLORS[0]!);
  const [parentId, setParentId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => ({ categories: await s.services.categories.listCategories(s.ctx), duplicates: await s.services.categories.duplicates(s.ctx) }));
  if (!data) return <Screen back title="Categorías">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const all = data.categories;
  const duplicates: DuplicateGroup[] = data.duplicates;
  const extra = duplicates.reduce((n, g) => n + g.removable.length, 0);
  const roots = all.filter((c) => c.kind === kind && c.parentId === null);

  const open = (c: Category | 'new', parent: string | null = null) => {
    setEditing(c);
    setError(null);
    setName(c === 'new' ? '' : c.name);
    setIcon(c === 'new' ? '•' : c.icon);
    setColor(c === 'new' ? COLORS[0]! : c.color);
    setParentId(c === 'new' ? parent : c.parentId);
  };

  const save = async () => {
    try {
      if (editing === 'new') await session.services.categories.createCategory(session.ctx, { name, kind, icon, color, parentId });
      else if (editing) await session.services.categories.updateCategory(session.ctx, editing.id, { name, icon, color, parentId });
      setEditing(null);
      session.refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen back title="Categorías">
      <Segmented options={[{ value: 'EXPENSE', label: 'Gastos' }, { value: 'INCOME', label: 'Ingresos' }]} value={kind} onChange={setKind} />
      <Card>
        {roots.map((c, i) => (
          <View key={c.id}>
            {i > 0 ? <Divider /> : null}
            <ListItem title={`${c.icon}  ${c.name}`} leading={<View style={{ width: 10, height: 10, borderRadius: radius.pill, backgroundColor: c.color }} />} onPress={() => open(c)} />
            {all.filter((s) => s.parentId === c.id).map((s) => (
              <View key={s.id} style={{ paddingLeft: 28 }}>
                <ListItem title={`${s.icon}  ${s.name}`} subtitle="Subcategoría" onPress={() => open(s)} />
              </View>
            ))}
          </View>
        ))}
      </Card>
      {extra > 0 ? (
        <Card>
          <Text variant="heading">Categorías repetidas</Text>
          <Text tone="muted">Hay {extra} {extra === 1 ? 'categoría repetida' : 'categorías repetidas'} que no usa ningún movimiento, presupuesto ni regla. Suele pasar cuando un dispositivo nuevo empieza de cero.</Text>
          <Button kind="secondary" label="Revisar y limpiar" onPress={() => setCleaning(true)} />
        </Card>
      ) : null}
      <Button icon="plus" label="Nueva categoría" onPress={() => open('new')} />
      <Sheet visible={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Nueva categoría' : 'Editar categoría'}>
        <Field label="Nombre"><Input value={name} onChangeText={setName} autoFocus /></Field>
        <Field label="Icono (emoji)"><Input value={icon} onChangeText={(t) => setIcon(t.slice(0, 4) || '•')} /></Field>
        <Field label="Color">
          <ChipGroup>
            {COLORS.map((c) => (
              <Pressable
                key={c}
                accessibilityRole="button"
                accessibilityLabel={`Color ${c}`}
                aria-selected={c === color}
                onPress={() => setColor(c)}
                style={{ width: 36, height: 36, borderRadius: radius.pill, backgroundColor: c, borderWidth: 3, borderColor: c === color ? p.text : 'transparent' }}
              />
            ))}
          </ChipGroup>
        </Field>
        <Field label="Dentro de" hint="Opcional: conviértela en subcategoría">
          <Select label="Dentro de" placeholder="Ninguna" clearLabel="Ninguna" value={parentId} onChange={setParentId} options={roots.filter((r) => editing === 'new' || r.id !== editing?.id).map((r) => ({ id: r.id, label: r.name, icon: r.icon }))} />
        </Field>
        {error ? <Banner tone="negative">{error}</Banner> : null}
        <Button label="Guardar" disabled={!name.trim()} onPress={save} />
        {editing && editing !== 'new' ? <Button kind="danger" label="Eliminar" onPress={() => setConfirm(true)} /> : null}
      </Sheet>
      <ConfirmSheet
        visible={confirm}
        title="¿Eliminar categoría?"
        message="Sus movimientos se conservan y aparecerán como «Sin categoría». Las subcategorías suben un nivel."
        confirmLabel="Eliminar"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          if (editing && editing !== 'new') await session.services.categories.deleteCategory(session.ctx, editing.id);
          setEditing(null);
          session.refresh();
        }}
      />
      <ConfirmSheet
        visible={cleaning}
        title="¿Quitar las categorías repetidas?"
        message={`Se quitarán ${extra}: ${duplicates.slice(0, 8).map((g) => `${g.name}${g.removable.length > 1 ? ` (×${g.removable.length})` : ''}`).join(', ')}${duplicates.length > 8 ? ` y ${duplicates.length - 8} más` : ''}. Siempre se conserva la que ya usas. Tus movimientos no cambian.`}
        confirmLabel="Quitar repetidas"
        onClose={() => setCleaning(false)}
        onConfirm={async () => {
          setCleaning(false);
          try {
            await session.services.categories.removeDuplicates(session.ctx);
          } catch (e) {
            setError(errorMessage(e));
          }
          session.refresh();
        }}
      />
      <Text variant="caption" tone="faint">Toca una categoría para editar su nombre, icono, color o nivel.</Text>
      <Button kind="ghost" label="Reglas de categorización" onPress={() => router.push('/rules')} />
    </Screen>
  );
}
