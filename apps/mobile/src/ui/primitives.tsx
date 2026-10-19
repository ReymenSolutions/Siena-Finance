import type { ReactNode } from 'react';
import { createContext, useContext, useRef, useState } from 'react';
import type { StyleProp, TextInputProps, TextStyle, ViewStyle } from 'react-native';
import { ActivityIndicator, Pressable, ScrollView, Switch, Text as RNText, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { IconName } from './Icon';
import { Icon } from './Icon';
import { goBack } from '../features/navigation';
import { pressMotion } from './motion';
import { MotionCard } from './MotionCard';
import { cardShadow } from './premium';
import { usePullToRefresh } from './pull-refresh';
import { radius, space, usePalette } from './theme';

type Variant = 'display' | 'title' | 'heading' | 'body' | 'label' | 'caption' | 'mono';

const SIZES: Record<Variant, TextStyle> = {
  display: { fontSize: 34, fontWeight: '700', letterSpacing: -0.8 },
  title: { fontSize: 24, fontWeight: '700', letterSpacing: -0.4 },
  heading: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 15 },
  label: { fontSize: 13, fontWeight: '600', letterSpacing: 0.2 },
  caption: { fontSize: 12 },
  mono: { fontSize: 15, fontVariant: ['tabular-nums'] },
};

export function Text({
  variant = 'body',
  tone = 'default',
  style,
  children,
  numberOfLines,
  accessibilityRole,
}: {
  accessibilityRole?: 'header' | 'text';
  variant?: Variant;
  tone?: 'default' | 'muted' | 'faint' | 'accent' | 'positive' | 'negative' | 'warning' | 'inverse';
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  numberOfLines?: number;
}) {
  const p = usePalette();
  const color = {
    default: p.text,
    muted: p.textMuted,
    faint: p.textFaint,
    accent: p.accentInk,
    positive: p.positive,
    negative: p.negative,
    warning: p.warning,
    inverse: p.accentText,
  }[tone];
  return (
    <RNText accessibilityRole={accessibilityRole} numberOfLines={numberOfLines} maxFontSizeMultiplier={1.6} style={[SIZES[variant], { color, fontVariant: ['tabular-nums'] }, style]}>
      {children}
    </RNText>
  );
}

/** Lets a gesture inside a screen (dragging to reorder) stop the page from scrolling under the finger. */
const ScrollLockContext = createContext<(locked: boolean) => void>(() => undefined);
export const useScrollLock = () => useContext(ScrollLockContext);

export function Screen({
  title,
  children,
  back = false,
  right,
  scroll = true,
  footer,
}: {
  title?: string;
  children: ReactNode;
  back?: boolean;
  right?: ReactNode;
  scroll?: boolean;
  footer?: ReactNode;
}) {
  const p = usePalette();
  const header =
    title || back || right ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md, gap: space.sm }}>
        {back ? (
          <IconButton icon="back" label="Volver" onPress={goBack} />
        ) : null}
        <View style={{ flex: 1 }}>{title ? <Text variant="title" accessibilityRole="header">{title}</Text> : null}</View>
        {right}
      </View>
    ) : null;
  const [locked, setLocked] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const pull = usePullToRefresh(scrollRef);
  const body = scroll ? (
    pull.wrap(
      <ScrollView
        ref={scrollRef}
        {...(locked ? {} : pull.scrollProps)}
        scrollEnabled={!locked}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 120, gap: space.lg }}
        keyboardShouldPersistTaps="handled"
      >
        <ScrollLockContext.Provider value={setLocked}>{children}</ScrollLockContext.Provider>
      </ScrollView>,
    )
  ) : (
    <View style={{ flex: 1, paddingHorizontal: space.lg }}>{children}</View>
  );
  return (
    <MotionCard kind={back ? 'stack' : 'tab'}>
      <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }} edges={['top', 'left', 'right']}>
        {header}
        {body}
        {footer ? <View style={{ padding: space.lg, borderTopWidth: 1, borderTopColor: p.border, backgroundColor: p.bg }}>{footer}</View> : null}
      </SafeAreaView>
    </MotionCard>
  );
}

export function Card({ children, style, onPress, accessibilityLabel }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string }) {
  const p = usePalette();
  const base: ViewStyle = {
    backgroundColor: p.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    borderWidth: 1,
    borderColor: p.scheme === 'dark' ? 'rgba(255,255,255,0.07)' : p.border,
    gap: space.sm,
    ...cardShadow(p),
  };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => [base, style, pressMotion(pressed, { scale: 0.985, opacity: 0.88 })]}>
      {children}
    </Pressable>
  );
}

export function Row({ children, style, gap = space.sm }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  icon,
  disabled,
  busy,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const p = usePalette();
  const bg = { primary: p.accent, secondary: p.surface2, ghost: 'transparent', danger: 'transparent' }[kind];
  const fg = { primary: p.accentText, secondary: p.text, ghost: p.accentInk, danger: p.negative }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled || !!busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: 50,
          borderRadius: radius.md,
          backgroundColor: kind === 'primary' && pressed ? p.accentPressed : bg,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: space.sm,
          paddingHorizontal: space.lg,
          ...pressMotion(pressed, { scale: 0.97, opacity: kind !== 'primary' ? 0.8 : 1 }),
          ...(disabled ? { opacity: 0.45 } : {}),
          borderWidth: kind === 'danger' ? 1 : 0,
          borderColor: p.negative,
        },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} color={fg} size={20} /> : null}
      <RNText style={{ color: fg, fontSize: 16, fontWeight: '600' }}>{label}</RNText>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, color }: { icon: IconName; label: string; onPress: () => void; color?: string }) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? p.surface2 : 'transparent', ...pressMotion(pressed, { scale: 0.9 }) })}
    >
      <Icon name={icon} color={color ?? p.text} />
    </Pressable>
  );
}

/** UX-001: what a `Field` says about its input, so a screen reader announces the visible label (and the error). */
interface FieldMeta {
  readonly label: string;
  readonly hint: string | undefined;
  readonly error: string | null | undefined;
}
const FieldContext = createContext<FieldMeta | null>(null);

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  return (
    <FieldContext.Provider value={{ label, hint, error }}>
      <View style={{ gap: 6 }}>
        <Text variant="label" tone="muted">{label}</Text>
        {children}
        {error ? <Text variant="caption" tone="negative">{error}</Text> : hint ? <Text variant="caption" tone="faint">{hint}</Text> : null}
      </View>
    </FieldContext.Provider>
  );
}

export function Input(props: TextInputProps & { big?: boolean }) {
  const p = usePalette();
  const { big, style, ...rest } = props;
  const field = useContext(FieldContext);
  // The enclosing Field's label names the input unless the caller gave its own; the error/hint is its description.
  const description = field ? (field.error ?? field.hint) : undefined;
  return (
    <TextInput
      placeholderTextColor={p.textFaint}
      maxFontSizeMultiplier={1.4}
      {...(field && rest.accessibilityLabel === undefined && rest['aria-label'] === undefined ? { accessibilityLabel: field.label } : {})}
      {...(field?.error ? { 'aria-invalid': true } : {})}
      {...(description && rest.accessibilityHint === undefined ? { accessibilityHint: description } : {})}
      {...rest}
      style={[
        {
          minHeight: 48,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: p.border,
          backgroundColor: p.surface,
          color: p.text,
          paddingHorizontal: space.md,
          fontSize: big ? 40 : 16,
          fontWeight: big ? '700' : '400',
          // Single line: centred by minHeight. Several lines start at the top, so they need their own padding.
          paddingVertical: big || rest.multiline ? space.md : 0,
          ...(rest.multiline ? { textAlignVertical: 'top' as const } : {}),
        },
        style,
      ]}
    />
  );
}

export function Chip({ label, selected, onPress, icon }: { label: string; selected?: boolean; onPress: () => void; icon?: string }) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      aria-selected={!!selected}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        ...pressMotion(pressed, { scale: 0.95 }),
        paddingHorizontal: space.md,
        minHeight: 38,
        justifyContent: 'center',
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: selected ? p.accent : p.border,
        backgroundColor: selected ? p.accentSoft : p.surface,
      })}
    >
      <RNText style={{ color: selected ? p.accentInk : p.text, fontSize: 14, fontWeight: selected ? '600' : '400' }}>
        {icon ? `${icon} ` : ''}
        {label}
      </RNText>
    </Pressable>
  );
}

export function ChipGroup({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{children}</View>;
}

export function Segmented<T extends string>({ options, value, onChange }: { options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const p = usePalette();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: p.surface2, borderRadius: radius.md, padding: 3 }}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            aria-selected={active}
            onPress={() => onChange(o.value)}
            style={({ pressed }) => ({ flex: 1, minHeight: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? p.surface : 'transparent', ...pressMotion(pressed, { scale: 0.96 }) })}
          >
            <RNText style={{ color: active ? p.text : p.textMuted, fontWeight: active ? '600' : '400', fontSize: 14 }}>{o.label}</RNText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ProgressBar({
  value,
  tone = 'accent',
  trackColor,
  fillColor,
}: {
  value: number;
  tone?: 'accent' | 'warning' | 'negative';
  /** For bars drawn on a colored surface (e.g. the accent hero card). */
  trackColor?: string;
  fillColor?: string;
}) {
  const p = usePalette();
  const color = fillColor ?? { accent: p.accent, warning: p.warning, negative: p.negative }[tone];
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      style={{ height: 8, borderRadius: radius.pill, backgroundColor: trackColor ?? p.surface2, overflow: 'hidden' }}
    >
      <View style={{ width: `${pct * 100}%`, height: '100%', backgroundColor: color, borderRadius: radius.pill }} />
    </View>
  );
}

export function ListItem({
  title,
  subtitle,
  right,
  leading,
  onPress,
  onLongPress,
  disabled,
  accessibilityLabel,
  accessibilityActions,
  onAccessibilityAction,
}: {
  title: string;
  subtitle?: string | null;
  right?: ReactNode;
  leading?: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityActions?: { name: string; label: string }[];
  onAccessibilityAction?: (name: string) => void;
}) {
  const p = usePalette();
  const content = (
    <>
      {leading}
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} tone={disabled ? 'faint' : 'default'}>{title}</Text>
        {subtitle ? <Text variant="caption" tone="muted" numberOfLines={2}>{subtitle}</Text> : null}
      </View>
      {right}
      {onPress && !disabled ? <Icon name="chevron" size={18} color={p.textFaint} /> : null}
    </>
  );
  const style: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.sm };
  if (!onPress || disabled) return <View style={style} accessibilityLabel={accessibilityLabel}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction ? (e) => onAccessibilityAction(e.nativeEvent.actionName) : undefined}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={({ pressed }) => [style, pressMotion(pressed, { scale: 0.99, opacity: 0.7 })]}
    >
      {content}
    </Pressable>
  );
}

export function Divider() {
  const p = usePalette();
  return <View style={{ height: 1, backgroundColor: p.border }} />;
}

export function SectionTitle({ title, action }: { title: string; action?: { label: string; onPress: () => void } }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginTop: space.sm }}>
      <Text variant="heading">{title}</Text>
      {action ? (
        <Pressable accessibilityRole="button" onPress={action.onPress} hitSlop={10}>
          <Text variant="label" tone="accent">{action.label}</Text>
        </Pressable>
      ) : null}
    </Row>
  );
}

export function EmptyState({ title, message, action }: { title: string; message?: string; action?: { label: string; onPress: () => void } }) {
  return (
    <Card style={{ alignItems: 'center', paddingVertical: space.xxl }}>
      <Text variant="heading" style={{ textAlign: 'center' }}>{title}</Text>
      {message ? <Text tone="muted" style={{ textAlign: 'center' }}>{message}</Text> : null}
      {action ? <Button label={action.label} onPress={action.onPress} style={{ marginTop: space.sm, alignSelf: 'stretch' }} /> : null}
    </Card>
  );
}

/** UX-004: a screen whose data failed to load: says so and offers to try again (nothing stored is touched). */
export function LoadFailed({ onRetry, stale }: { onRetry: () => void; stale?: boolean }) {
  if (stale) {
    return (
      <>
        <Banner tone="warning">No se pudo actualizar; lo que ves puede estar desactualizado. Tus datos guardados no cambiaron.</Banner>
        <Button label="Reintentar" kind="secondary" onPress={onRetry} />
      </>
    );
  }
  return <EmptyState title="No se pudo cargar" message="Tus datos guardados no cambiaron. Intenta de nuevo." action={{ label: 'Reintentar', onPress: onRetry }} />;
}

export function Banner({ tone = 'muted', children }: { tone?: 'muted' | 'warning' | 'negative' | 'accent'; children: ReactNode }) {
  const p = usePalette();
  const color = { muted: p.textMuted, warning: p.warning, negative: p.negative, accent: p.accentInk }[tone];
  return (
    <View style={{ borderRadius: radius.md, borderWidth: 1, borderColor: color, padding: space.md, backgroundColor: p.surface }}>
      <Text variant="caption" style={{ color }}>{children}</Text>
    </View>
  );
}

export function Loading() {
  const p = usePalette();
  return (
    <View style={{ padding: space.xxl, alignItems: 'center' }}>
      <ActivityIndicator color={p.accentInk} />
    </View>
  );
}

/** Switch in Siena colours (the platform default is a generic teal/blue). */
export function Toggle({ value, onValueChange, disabled, accessibilityLabel }: { value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean; accessibilityLabel: string }) {
  const p = usePalette();
  return (
    <Switch
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      trackColor={{ false: p.border, true: p.accent }}
      thumbColor={value ? p.accentText : p.surface}
      ios_backgroundColor={p.border}
      {...({ activeThumbColor: p.accentText } as object)}
    />
  );
}
