import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { kv as Storage } from '../data/kv';
import { Sheet, useToast } from '../ui/feedback';
import { Icon } from '../ui/Icon';
import { Button, Field, Input, Row, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

export interface SavedFilter<T> {
  readonly id: string;
  readonly name: string;
  readonly value: T;
}

const MAX = 12;
const keyFor = (scope: string, owner: string) => `siena.filters.${scope}.${owner}`;

function read<T>(key: string): SavedFilter<T>[] {
  try {
    const raw = Storage.getItemSync(key);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? (list.filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string' && 'value' in f) as SavedFilter<T>[]) : [];
  } catch {
    return [];
  }
}

/**
 * Filters a person saved on one screen (`scope`), per space (`owner`), on
 * this device: tap one to apply it again.
 */
export function useSavedFilters<T>(scope: string, owner: string): { filters: SavedFilter<T>[]; save: (name: string, value: T) => void; remove: (id: string) => void } {
  const key = keyFor(scope, owner);
  const [filters, setFilters] = useState<SavedFilter<T>[]>(() => read<T>(key));
  const write = useCallback(
    (next: SavedFilter<T>[]) => {
      setFilters(next);
      try {
        Storage.setItemSync(key, JSON.stringify(next));
      } catch {
        // Storage full or blocked: they stay for this visit.
      }
    },
    [key],
  );
  return {
    filters,
    // Same name: replaces it (renaming is saving again).
    save: (name, value) => write([{ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, value }, ...filters.filter((f) => f.name.toLowerCase() !== name.toLowerCase())].slice(0, MAX)),
    remove: (id) => write(filters.filter((f) => f.id !== id)),
  };
}

/**
 * Saved filters as chips (tap: apply; ×: delete) and «Guardar filtro» for
 * the current one. `current` null means there is nothing to save yet.
 */
export function SavedFiltersBar<T>({
  saved,
  current,
  activeId,
  onApply,
  suggestName,
}: {
  saved: ReturnType<typeof useSavedFilters<T>>;
  current: T | null;
  activeId: string | null;
  onApply: (filter: SavedFilter<T>) => void;
  suggestName?: string;
}) {
  const p = usePalette();
  const toast = useToast();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  if (saved.filters.length === 0 && current === null) return null;
  return (
    <View style={{ gap: space.sm }}>
      <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
        {saved.filters.map((f) => {
          const on = f.id === activeId;
          return (
            <Row
              key={f.id}
              gap={4}
              style={{ borderRadius: radius.pill, borderWidth: 1, borderColor: on ? p.accent : p.border, backgroundColor: on ? p.accentSoft : p.surface, paddingLeft: 12, paddingRight: 4, minHeight: 36 }}
            >
              <Pressable accessibilityRole="button" accessibilityLabel={`Aplicar filtro ${f.name}`} onPress={() => onApply(f)} hitSlop={6}>
                <Row gap={6}>
                  <Text style={{ color: on ? p.accentInk : p.accentInk }}>★</Text>
                  <Text variant="label" style={{ color: on ? p.accentInk : p.text }}>{f.name}</Text>
                </Row>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Borrar filtro ${f.name}`}
                hitSlop={6}
                onPress={() => {
                  saved.remove(f.id);
                  toast({ message: `Filtro «${f.name}» borrado` });
                }}
                style={{ padding: 6 }}
              >
                <Icon name="close" size={14} color={p.textMuted} />
              </Pressable>
            </Row>
          );
        })}
        {current !== null ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setName(suggestName ?? '');
              setNaming(true);
            }}
            style={{ borderRadius: radius.pill, borderWidth: 1, borderStyle: 'dashed', borderColor: p.accent, paddingHorizontal: 12, minHeight: 36, justifyContent: 'center' }}
          >
            <Text variant="label" tone="accent">+ Guardar filtro</Text>
          </Pressable>
        ) : null}
      </Row>
      <Sheet visible={naming} onClose={() => setNaming(false)} title="Guardar filtro">
        <Text variant="caption" tone="muted">Aparecerá arriba para aplicarlo con un toque. Se guarda en este dispositivo.</Text>
        <Field label="Nombre">
          <Input value={name} onChangeText={setName} placeholder="Ej. Comida de este mes" maxLength={30} autoFocus accessibilityLabel="Nombre del filtro" />
        </Field>
        <Button
          label="Guardar"
          disabled={!name.trim() || current === null}
          onPress={() => {
            if (current === null) return;
            saved.save(name.trim(), current);
            setNaming(false);
            toast({ message: `Filtro «${name.trim()}» guardado` });
          }}
        />
      </Sheet>
    </View>
  );
}
