import { applyAmountEdit, formatAmountInput, minorUnitExponent, missingAmountDecimals } from '@siena/domain';
import { useRef, useState } from 'react';
import type { StyleProp, TextStyle } from 'react-native';
import { Platform, Pressable, Text as RNText, TextInput } from 'react-native';
import { useSession } from '../data/session';
import { formatMoney, maskMoney } from '../data/format';
import { Input, Text } from './primitives';
import { radius, space, usePalette } from './theme';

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

/** Font size that keeps `$1,234,567.00 MXN` on one line on a phone. */
function amountFontSize(chars: number): number {
  if (chars <= 12) return 40;
  if (chars <= 15) return 32;
  if (chars <= 19) return 26;
  return 22;
}

function decimalsFor(currency: string): number {
  try {
    return minorUnitExponent(currency);
  } catch {
    return 2;
  }
}

/**
 * Amount-first input (spec §161). The person types plain digits; the field
 * shows `$5,000.00 MXN` as they go: thousands separators are live, the
 * decimals not typed yet and the currency code are drawn around the text in
 * the muted tone, so they are never part of what is edited. `value` and
 * `onChange` carry the canonical raw amount (`5000.5`), which the services
 * turn into integer minor units.
 */
export function MoneyInput({
  value,
  onChange,
  autoFocus,
  currency,
  allowNegative,
  accessibilityLabel = 'Monto',
}: {
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
  currency?: string;
  allowNegative?: boolean;
  accessibilityLabel?: string;
}) {
  const p = usePalette();
  const { workspace } = useSession();
  const code = currency ?? workspace?.baseCurrency ?? 'MXN';
  const decimals = decimalsFor(code);
  const input = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>(undefined);
  const [textWidth, setTextWidth] = useState(0);

  const formatted = formatAmountInput(value);
  const missing = missingAmountDecimals(value, decimals);
  const empty = value === '' || value === '-';
  const fontSize = amountFontSize(1 + formatted.length + missing.length + 1 + code.length);
  const font = { fontSize, fontWeight: '700' as const, fontVariant: ['tabular-nums' as const] };
  const autoTone = empty || focused ? p.textFaint : p.text;

  return (
    <Pressable
      accessible={false}
      onPress={() => input.current?.focus()}
      style={{
        minHeight: 72,
        borderRadius: radius.md,
        borderWidth: focused && Platform.OS === 'web' ? 2 : 1,
        borderColor: focused && Platform.OS === 'web' ? p.text : p.border,
        backgroundColor: p.surface,
        paddingHorizontal: focused && Platform.OS === 'web' ? space.md - 1 : space.md,
        flexDirection: 'row',
        alignItems: 'center',
        overflow: 'hidden',
      }}
    >
      <RNText style={[font, { color: empty ? p.textFaint : p.text }]} maxFontSizeMultiplier={1.4}>$</RNText>
      <TextInput
        ref={input}
        value={formatted}
        autoFocus={autoFocus}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={`Monto en ${code}`}
        keyboardType={allowNegative ? 'numbers-and-punctuation' : 'decimal-pad'}
        inputMode="decimal"
        maxFontSizeMultiplier={1.4}
        selection={selection}
        onSelectionChange={(e) => setSelection(e.nativeEvent.selection)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChangeText={(text) => {
          const edit = applyAmountEdit(formatted, text, { decimals, allowNegative });
          // Always re-render so a rejected character is removed from the native text.
          setSelection({ start: edit.caret, end: edit.caret });
          if (edit.raw !== value) onChange(edit.raw);
        }}
        style={[
          font,
          {
            color: p.text,
            padding: 0,
            margin: 0,
            // Grows with the text so the decimals and the currency sit right after it.
            // (+2 leaves room for the caret at the end while editing.)
            width: textWidth + 2,
            maxWidth: '100%',
          },
          Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
        ]}
      />
      <RNText style={[font, { color: autoTone }]} maxFontSizeMultiplier={1.4} numberOfLines={1}>
        {missing}
        <RNText style={{ color: p.textFaint }}> {code}</RNText>
      </RNText>
      {/* Invisible copy of the text, measured to size the input. */}
      <RNText
        aria-hidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        maxFontSizeMultiplier={1.4}
        numberOfLines={1}
        onLayout={(e) => setTextWidth(Math.ceil(e.nativeEvent.layout.width))}
        style={[font, { position: 'absolute', left: 0, top: 0, opacity: 0 }]}
      >
        {formatted}
      </RNText>
    </Pressable>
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
