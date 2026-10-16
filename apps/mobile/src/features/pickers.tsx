import type { Account, Category, LocalDate } from '@siena/domain';
import { addDays, isLocalDate } from '@siena/domain';
import { useState } from 'react';
import { View } from 'react-native';
import { formatLongDate } from '../data/format';
import { Chip, ChipGroup, Input, Text } from '../ui/primitives';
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
    <ChipGroup>
      {list.map((a) => (
        <Chip key={a.id} label={`${a.name}${a.last4 ? ` ·${a.last4}` : ''}`} selected={value === a.id} onPress={() => onChange(a.id)} />
      ))}
    </ChipGroup>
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
  const [expanded, setExpanded] = useState<string | null>(null);
  const ofKind = categories.filter((c) => c.kind === kind && c.deletedAt === null);
  const roots = ofKind.filter((c) => c.parentId === null);
  const selected = ofKind.find((c) => c.id === value);
  const openParent = expanded ?? selected?.parentId ?? (selected && ofKind.some((c) => c.parentId === selected.id) ? selected.id : null);
  const children = openParent ? ofKind.filter((c) => c.parentId === openParent) : [];
  const quick = frequent.map((id) => ofKind.find((c) => c.id === id)).filter((c): c is Category => !!c).slice(0, 6);
  return (
    <View style={{ gap: space.sm }}>
      {quick.length > 0 ? (
        <ChipGroup>
          {quick.map((c) => (
            <Chip key={`q${c.id}`} icon={c.icon} label={c.name} selected={value === c.id} onPress={() => onChange(value === c.id ? null : c.id)} />
          ))}
        </ChipGroup>
      ) : null}
      <ChipGroup>
        {roots.map((c) => (
          <Chip
            key={c.id}
            icon={c.icon}
            label={c.name}
            selected={value === c.id || selected?.parentId === c.id}
            onPress={() => {
              setExpanded(ofKind.some((x) => x.parentId === c.id) ? c.id : null);
              onChange(value === c.id ? null : c.id);
            }}
          />
        ))}
      </ChipGroup>
      {children.length > 0 ? (
        <View style={{ gap: 6 }}>
          <Text variant="caption" tone="muted">Subcategoría</Text>
          <ChipGroup>
            {children.map((c) => (
              <Chip key={c.id} icon={c.icon} label={c.name} selected={value === c.id} onPress={() => onChange(c.id)} />
            ))}
          </ChipGroup>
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
export function OptionalDatePicker({ value, onChange, today, presets = [] }: { value: LocalDate | null; onChange: (d: LocalDate | null) => void; today: LocalDate; presets?: readonly { label: string; date: LocalDate }[] }) {
  const [text, setText] = useState<string>(value ?? '');
  const [custom, setCustom] = useState(value !== null && !presets.some((p) => p.date === value));
  return (
    <View style={{ gap: space.sm }}>
      <ChipGroup>
        <Chip label="Sin fecha" selected={value === null && !custom} onPress={() => (setCustom(false), onChange(null))} />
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
