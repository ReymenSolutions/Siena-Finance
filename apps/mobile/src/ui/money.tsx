import type { StyleProp, TextStyle } from 'react-native';
import { useSession } from '../data/session';
import { formatMoney, maskMoney } from '../data/format';
import { Input, Text } from './primitives';

/**
 * Every amount in the app goes through here, so the privacy mode (spec §53)
 * applies everywhere at once. Colour is never the only signal: signs are
 * always shown for flows (spec §115, §166).
 */
export function Amount({
  minor,
  currency,
  variant = 'body',
  signed,
  tone,
  style,
  sensitive = true,
}: {
  minor: bigint;
  currency: string;
  variant?: 'display' | 'title' | 'heading' | 'body' | 'label' | 'caption';
  signed?: boolean;
  tone?: 'default' | 'muted' | 'positive' | 'negative' | 'accent' | 'warning';
  style?: StyleProp<TextStyle>;
  sensitive?: boolean;
}) {
  const { prefs, workspace } = useSession();
  const base = workspace?.baseCurrency;
  const masked = sensitive ? maskMoney(currency, prefs.privacy, base) : null;
  const text = masked ?? formatMoney(minor, currency, { signed, ...(base ? { baseCurrency: base } : {}) });
  return (
    <Text variant={variant} tone={tone} style={style} numberOfLines={1}>
      {text}
    </Text>
  );
}

/** Amount-first input: numeric keypad, no currency symbol required (spec §161). */
export function MoneyInput({
  value,
  onChange,
  autoFocus,
  currency,
  placeholder = '0',
  allowNegative,
  accessibilityLabel = 'Monto',
}: {
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
  currency?: string;
  placeholder?: string;
  allowNegative?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Input
      big
      value={value}
      autoFocus={autoFocus}
      accessibilityLabel={accessibilityLabel}
      placeholder={`$${placeholder}${currency ? ` ${currency}` : ''}`}
      keyboardType={allowNegative ? 'numbers-and-punctuation' : 'decimal-pad'}
      inputMode="decimal"
      onChangeText={(t) => onChange(t.replace(allowNegative ? /[^0-9.,-]/g : /[^0-9.,]/g, '').replace(/,/g, ''))}
    />
  );
}

export function QuantityInput({ value, onChange, placeholder = '1', accessibilityLabel = 'Cantidad' }: { value: string; onChange: (v: string) => void; placeholder?: string; accessibilityLabel?: string }) {
  return (
    <Input
      value={value}
      accessibilityLabel={accessibilityLabel}
      placeholder={placeholder}
      keyboardType="decimal-pad"
      inputMode="decimal"
      onChangeText={(t) => onChange(t.replace(/[^0-9.]/g, ''))}
    />
  );
}
