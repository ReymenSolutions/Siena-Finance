import type { Account, Category, LocalDate } from '@siena/domain';
import { ACCOUNT_TYPE_LABELS, addDays, isLocalDate } from '@siena/domain';
import { useState } from 'react';
import { View } from 'react-native';
import { formatLongDate } from '../data/format';
import { Chip, ChipGroup, Input, Text } from '../ui/primitives';
import { Select } from '../ui/select';
import { space } from '../ui/theme';

export function AccountPicker({
  accounts,
  value,
  onChange,
  filter,
  withPurpose = false,
}: {
  accounts: readonly Account[];
  value: string | null;
  onChange: (id: string) => void;
  filter?: (a: Account) => boolean;
  /** Also offer «Me deben», «Debo» and «Metas» (transfers, recurring transfers). */
  withPurpose?: boolean;
}) {
  const list = accounts.filter((a) => a.archivedAt === null && a.deletedAt === null && (withPurpose || a.purpose === null) && (!filter || filter(a)));
  if (list.length === 0) return <Text tone="muted" variant="caption">No hay cuentas disponibles.</Text>;
  return (
    <Select
      label="Cuenta"
      title="Elige la cuenta"
      placeholder="Elegir cuenta…"
      value={value}
      onChange={(id) => id && onChange(id)}
      options={list.map((a) => ({ id: a.id, label: `${a.name}${a.last4 ? ` ·${a.last4}` : ''}`, subtitle: `${ACCOUNT_TYPE_LABELS[a.type]} · ${a.currency}` }))}
    />
  );
}

/**
 * Categories as chips: frequently used first, subcategories nested under
 * their parent when it is selected (spec §15: one tap in the common case).
 */
export function CategoryPicker({
  categories,
  kind,
  value,
  onChange,
  frequent = [],
}: {
  categories: readonly Category[];
  kind: 'EXPENSE' | 'INCOME';
  value: string | null;
  onChange: (id: string | null) => void;
  frequent?: readonly string[];
}) {
  const ofKind = categories.filter((c) => c.kind === kind && c.deletedAt === null);
  const roots = ofKind.filter((c) => c.parentId === null);
  const selected = ofKind.find((c) => c.id === value);
  // The category on top: the chosen one, or the parent of the chosen subcategory.
  const root = selected ? (selected.parentId ? ofKind.find((c) => c.id === selected.parentId) ?? selected : selected) : null;
  const children = root ? ofKind.filter((c) => c.parentId === root.id) : [];
  const quick = frequent.map((id) => ofKind.find((c) => c.id === id)).filter((c): c is Category => !!c).slice(0, 6);
  return (
    <View style={{ gap: space.sm }}>
      {quick.length > 0 ? (
        <View style={{ gap: 6 }}>
          <Text variant="caption" tone="muted">Frecuentes</Text>
          <ChipGroup>
            {quick.map((c) => (
              <Chip key={`q${c.id}`} icon={c.icon} label={c.name} selected={value === c.id} onPress={() => onChange(value === c.id ? null : c.id)} />
            ))}
          </ChipGroup>
          <Text variant="caption" tone="muted">Todas las categorías</Text>
        </View>
      ) : null}
      <Select
        label="Categoría"
        title="Elige la categoría"
        placeholder="Elegir categoría…"
        clearLabel="Sin categoría"
        value={root?.id ?? null}
        onChange={(id) => onChange(id)}
        options={roots.map((c) => {
          const n = ofKind.filter((x) => x.parentId === c.id).length;
          return { id: c.id, label: c.name, icon: c.icon, ...(n > 0 ? { subtitle: `${n} ${n === 1 ? 'subcategoría' : 'subcategorías'}` } : {}) };
        })}
      />
      {/* Its subcategories, right below: visible as soon as the category has any. */}
      {root && children.length > 0 ? (
        <View style={{ gap: 6 }}>
          <Text variant="caption" tone="muted">Subcategoría de {root.name}</Text>
          <Select
            label={`Subcategoría de ${root.name}`}
            title={`Subcategorías de ${root.name}`}
            placeholder="Elegir subcategoría (opcional)…"
            clearLabel={`Solo ${root.name}`}
            value={selected && selected.parentId === root.id ? selected.id : null}
            onChange={(id) => onChange(id ?? root.id)}
            options={children.map((c) => ({ id: c.id, label: c.name, icon: c.icon }))}
          />
        </View>
      ) : null}
    </View>
  );
}

export function DatePicker({ value, onChange, today, presets = [] }: { value: LocalDate; onChange: (d: LocalDate) => void; today: LocalDate; presets?: readonly { label: string; date: LocalDate }[] }) {
  const yesterday = addDays(today, -1);
  const [custom, setCustom] = useState(value !== today && value !== yesterday && !presets.some((x) => x.date === value));
  const [text, setText] = useState(value);
  return (
    <View style={{ gap: space.sm }}>
      <ChipGroup>
        <Chip label="Hoy" selected={!custom && value === today} onPress={() => (setCustom(false), onChange(today))} />
        <Chip label="Ayer" selected={!custom && value === yesterday} onPress={() => (setCustom(false), onChange(yesterday))} />
        {presets.map((x) => (
          <Chip key={x.date} label={x.label} selected={!custom && value === x.date} onPress={() => (setCustom(false), onChange(x.date))} />
        ))}
        <Chip label="Otra fecha" selected={custom} onPress={() => setCustom(true)} />
      </ChipGroup>
      {custom ? (
        <>
          <Input
            value={text}
            accessibilityLabel="Fecha (AAAA-MM-DD)"
            placeholder="AAAA-MM-DD"
            keyboardType="numbers-and-punctuation"
            onChangeText={(t) => {
              setText(t);
              if (isLocalDate(t)) onChange(t);
            }}
          />
          {isLocalDate(text) ? <Text variant="caption" tone="muted">{formatLongDate(text)}</Text> : <Text variant="caption" tone="warning">Formato AAAA-MM-DD</Text>}
        </>
      ) : null}
    </View>
  );
}

export function parseTags(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#+/, '').trim())
    .filter(Boolean);
}

/** Optional date: «Sin fecha» or a typed AAAA-MM-DD, with quick picks. */
export function OptionalDatePicker({ value, onChange, today, presets = [], emptyLabel = 'Sin fecha' }: { value: LocalDate | null; onChange: (d: LocalDate | null) => void; today: LocalDate; presets?: readonly { label: string; date: LocalDate }[]; emptyLabel?: string }) {
  const [text, setText] = useState<string>(value ?? '');
  const [custom, setCustom] = useState(value !== null && !presets.some((p) => p.date === value));
  return (
    <View style={{ gap: space.sm }}>
      <ChipGroup>
        <Chip label={emptyLabel} selected={value === null && !custom} onPress={() => (setCustom(false), onChange(null))} />
        {presets.map((p) => (
          <Chip key={p.label} label={p.label} selected={!custom && value === p.date} onPress={() => (setCustom(false), onChange(p.date))} />
        ))}
        <Chip label="Otra fecha" selected={custom} onPress={() => setCustom(true)} />
      </ChipGroup>
      {custom ? (
        <>
          <Input
            value={text}
            accessibilityLabel="Fecha (AAAA-MM-DD)"
            placeholder={today}
            keyboardType="numbers-and-punctuation"
            onChangeText={(t) => {
              setText(t);
              onChange(isLocalDate(t) ? t : null);
            }}
          />
          {isLocalDate(text) ? <Text variant="caption" tone="muted">{formatLongDate(text)}</Text> : <Text variant="caption" tone="warning">Formato AAAA-MM-DD</Text>}
        </>
      ) : null}
    </View>
  );
}
