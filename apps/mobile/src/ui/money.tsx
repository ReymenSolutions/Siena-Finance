import { applyAmountEdit, formatAmountInput, minorUnitExponent, missingAmountDecimals } from '@siena/domain';
import { useReducer, useRef, useState } from 'react';
import type { StyleProp, TextStyle } from 'react-native';
import { Platform, Pressable, Text as RNText, TextInput, View } from 'react-native';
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
 * decimals not typed yet and the currency code are drawn in the muted tone,
 * so they are never part of what is edited. `value` and `onChange` carry the
 * canonical raw amount (`5000.5`), which the services turn into integer minor
 * units.
 *
 * No flicker: what the eye sees is a Text drawn in the same render as the
 * value. The real TextInput sits underneath with transparent text and only
 * provides the caret and the keyboard, so the native field's intermediate
 * states (the unformatted `5000` before JS answers, a rejected letter) are
 * never visible, nothing is measured after layout, and the caret is only
 * moved when an edit happens in the middle of the number.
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
  // Re-render once when a keystroke is rejected, so the native field drops it.
  const [, reconcile] = useReducer((n: number) => n + 1, 0);

  const formatted = formatAmountInput(value);
  const missing = missingAmountDecimals(value, decimals);
  const empty = value === '' || value === '-';
  const fontSize = amountFontSize(1 + formatted.length + missing.length + 1 + code.length);
  const font = { fontSize, fontWeight: '700' as const, fontVariant: ['tabular-nums' as const] };
  const autoTone = empty || focused ? p.textFaint : p.text;
  const webFocus = focused && Platform.OS === 'web';

  return (
    <Pressable
      accessible={false}
      onPress={() => input.current?.focus()}
      style={{
        minHeight: 72,
        borderRadius: radius.md,
        borderWidth: webFocus ? 2 : 1,
        borderColor: webFocus ? p.accentInk : p.border,
        backgroundColor: p.surface,
        paddingHorizontal: webFocus ? space.md - 1 : space.md,
        flexDirection: 'row',
        alignItems: 'center',
        overflow: 'hidden',
      }}
    >
      <RNText style={[font, { color: empty ? p.textFaint : p.text }]} maxFontSizeMultiplier={1.4}>$</RNText>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <RNText
          aria-hidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          numberOfLines={1}
          maxFontSizeMultiplier={1.4}
          style={[font, { position: 'absolute', left: 0, right: 0, color: p.text }]}
        >
          {formatted}
          <RNText style={{ color: autoTone }}>{missing}</RNText>
          <RNText style={{ color: p.textFaint }}> {code}</RNText>
        </RNText>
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
          selectionColor={p.text}
          cursorColor={p.text}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChangeText={(text) => {
            const edit = applyAmountEdit(formatted, text, { decimals, allowNegative });
            // Typing at the end (the usual case) leaves the caret alone; only a
            // mid-number edit places it next to the digit just typed.
            setSelection(edit.caret === edit.formatted.length ? undefined : { start: edit.caret, end: edit.caret });
            if (edit.raw !== value) onChange(edit.raw);
            else if (text !== edit.formatted) reconcile();
          }}
          style={[
            font,
            { color: 'transparent', padding: 0, margin: 0, width: '100%' },
            Platform.OS === 'web' ? ({ outlineStyle: 'none', caretColor: p.text } as object) : null,
          ]}
        />
      </View>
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
