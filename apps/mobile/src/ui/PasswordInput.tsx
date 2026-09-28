import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Icon } from './Icon';
import { Input } from './primitives';
import { usePalette } from './theme';

/**
 * Password field with a «show / hide» eye. Autofill hints tell the password
 * manager whether this is the current password or a new one (so it offers to
 * save or generate one). Hidden by default; paste is always allowed.
 */
export function PasswordInput({
  value,
  onChangeText,
  label,
  kind = 'current',
  placeholder,
  onSubmitEditing,
  autoFocus,
}: {
  value: string;
  onChangeText: (v: string) => void;
  label: string;
  kind?: 'current' | 'new';
  placeholder?: string;
  onSubmitEditing?: () => void;
  autoFocus?: boolean;
}) {
  const p = usePalette();
  const [visible, setVisible] = useState(false);
  return (
    <View style={{ justifyContent: 'center' }}>
      <Input
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={!visible}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        autoComplete={kind === 'new' ? 'new-password' : 'current-password'}
        textContentType={kind === 'new' ? 'newPassword' : 'password'}
        accessibilityLabel={label}
        maxLength={256}
        {...(placeholder ? { placeholder } : {})}
        {...(onSubmitEditing ? { onSubmitEditing } : {})}
        {...(autoFocus ? { autoFocus } : {})}
        style={{ paddingRight: 52 }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={visible ? `Ocultar ${label.toLowerCase()}` : `Mostrar ${label.toLowerCase()}`}
        accessibilityState={{ selected: visible }}
        hitSlop={8}
        onPress={() => setVisible((v) => !v)}
        style={{ position: 'absolute', right: 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name={visible ? 'eyeOff' : 'eye'} size={20} color={p.textMuted} />
      </Pressable>
    </View>
  );
}

/** 0–4, a guide only (the server enforces the real rules). */
export function passwordStrength(pw: string): number {
  if (pw.length < 12) return pw.length === 0 ? 0 : 1;
  let score = 2;
  if (pw.length >= 16) score++;
  if (/\s/.test(pw) || (/[a-z]/i.test(pw) && /\d/.test(pw) && /[^a-z0-9\s]/i.test(pw))) score++;
  if (new Set(pw).size < 6) score = 1;
  return Math.min(4, score);
}

export const STRENGTH_LABELS = ['', 'Muy corta', 'Aceptable', 'Buena', 'Excelente'] as const;
