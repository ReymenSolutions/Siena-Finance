import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Icon } from './Icon';
import { Sheet } from './feedback';
import { Button, Text } from './primitives';
import { radius, space, usePalette } from './theme';

export interface SelectOption<T extends string = string> {
  readonly id: T;
  readonly label: string;
  readonly subtitle?: string;
  readonly icon?: string;
  /** Shown indented (a subcategory under its parent). */
  readonly indent?: boolean;
}

/** The closed field: what is chosen (or the placeholder) and a chevron, like a «select» on the web. */
function Trigger({ text, placeholder, onPress, label, disabled }: { text: string | null; placeholder: string; onPress: () => void; label: string; disabled?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${text ?? 'sin elegir'}. Toca para ver las opciones`}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, paddingHorizontal: space.md, opacity: disabled ? 0.5 : 1 }}
    >
      <Text numberOfLines={1} style={{ flex: 1 }} tone={text ? 'default' : 'muted'}>{text ?? placeholder}</Text>
      <View style={{ transform: [{ rotate: '90deg' }] }}>
        <Icon name="chevron" size={18} color={p.textMuted} />
      </View>
    </Pressable>
  );
}

function OptionRow({ option, selected, multi, onPress }: { option: SelectOption; selected: boolean; multi: boolean; onPress: () => void }) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole={multi ? 'checkbox' : 'radio'}
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={option.label}
      onPress={onPress}
      style={({ pressed }) => ({ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: option.indent ? space.lg : 0, backgroundColor: pressed ? p.surface2 : 'transparent', borderRadius: radius.md })}
    >
      {option.icon ? <Text>{option.icon}</Text> : null}
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: selected ? '700' : '400' }}>{option.label}</Text>
        {option.subtitle ? <Text variant="caption" tone="muted">{option.subtitle}</Text> : null}
      </View>
      <View style={{ width: 24, height: 24, borderRadius: multi ? 6 : radius.pill, borderWidth: 2, borderColor: selected ? p.accentInk : p.border, backgroundColor: selected && multi ? p.accentInk : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        {selected ? multi ? <Icon name="check" size={14} color={p.bg} /> : <View style={{ width: 12, height: 12, borderRadius: radius.pill, backgroundColor: p.accentInk }} /> : null}
      </View>
    </Pressable>
  );
}

/**
 * A field with several options, as a list: it shows the chosen one and, on tap, opens the full list to pick from
 * (instead of laying every option out as chips). `clearLabel` adds an option that leaves it empty.
 */
export function Select<T extends string = string>({
  options,
  value,
  onChange,
  label,
  placeholder = 'Elegir…',
  title,
  clearLabel,
  disabled,
}: {
  options: readonly SelectOption<T>[];
  value: T | null;
  onChange: (id: T | null) => void;
  label: string;
  placeholder?: string;
  title?: string;
  clearLabel?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.id === value);
  const pick = (id: T | null) => {
    setOpen(false);
    onChange(id);
  };
  return (
    <>
      <Trigger text={chosen ? `${chosen.icon ? `${chosen.icon}  ` : ''}${chosen.label}` : clearLabel && value === null ? clearLabel : null} placeholder={placeholder} label={label} onPress={() => setOpen(true)} disabled={disabled} />
      <Sheet visible={open} onClose={() => setOpen(false)} title={title ?? label}>
        {clearLabel ? <OptionRow option={{ id: '', label: clearLabel }} selected={value === null} multi={false} onPress={() => pick(null)} /> : null}
        {options.map((o) => (
          <OptionRow key={o.id} option={o} selected={o.id === value} multi={false} onPress={() => pick(o.id)} />
        ))}
      </Sheet>
    </>
  );
}

/** Like `Select`, choosing several: the list stays open while ticking and closes with «Listo». */
export function MultiSelect<T extends string = string>({
  options,
  value,
  onChange,
  label,
  placeholder = 'Todas',
  title,
}: {
  options: readonly SelectOption<T>[];
  value: readonly T[];
  onChange: (ids: T[]) => void;
  label: string;
  placeholder?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const names = value.map((id) => options.find((o) => o.id === id)?.label).filter(Boolean) as string[];
  const text = names.length === 0 ? null : names.length <= 2 ? names.join(', ') : `${names.length} seleccionadas`;
  return (
    <>
      <Trigger text={text} placeholder={placeholder} label={label} onPress={() => setOpen(true)} />
      <Sheet visible={open} onClose={() => setOpen(false)} title={title ?? label}>
        {options.map((o) => (
          <OptionRow key={o.id} option={o} selected={value.includes(o.id)} multi onPress={() => onChange(value.includes(o.id) ? value.filter((x) => x !== o.id) : [...value, o.id])} />
        ))}
        {value.length > 0 ? <Button kind="ghost" label="Quitar selección" onPress={() => onChange([])} /> : null}
        <Button label="Listo" onPress={() => setOpen(false)} />
      </Sheet>
    </>
  );
}
