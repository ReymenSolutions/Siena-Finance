import type { Category } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { ConfirmSheet, Sheet } from '../ui/feedback';
import { Banner, Button, Card, Chip, ChipGroup, Divider, Field, Input, ListItem, Loading, Screen, Segmented, Text } from '../ui/primitives';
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
  const [error, setError] = useState<string | null>(null);
  const { data } = useData((s) => s.services.categories.listCategories(s.ctx));
  if (!data) return <Screen back title="Categorías"><Loading /></Screen>;
  const roots = data.filter((c) => c.kind === kind && c.parentId === null);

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
            {data.filter((s) => s.parentId === c.id).map((s) => (
              <View key={s.id} style={{ paddingLeft: 28 }}>
                <ListItem title={`${s.icon}  ${s.name}`} subtitle="Subcategoría" onPress={() => open(s)} />
              </View>
            ))}
          </View>
        ))}
      </Card>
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
          <ChipGroup>
            <Chip label="Ninguna" selected={parentId === null} onPress={() => setParentId(null)} />
            {roots.filter((r) => editing === 'new' || r.id !== editing?.id).map((r) => (
              <Chip key={r.id} label={r.name} selected={parentId === r.id} onPress={() => setParentId(r.id)} />
            ))}
          </ChipGroup>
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
      <Text variant="caption" tone="faint">Toca una categoría para editar su nombre, icono, color o nivel.</Text>
      <Button kind="ghost" label="Reglas de categorización" onPress={() => router.push('/rules')} />
    </Screen>
  );
}
