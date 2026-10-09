import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useSession } from '../data/session';
import { Sheet, useToast } from '../ui/feedback';
import type { IconName } from '../ui/Icon';
import { Icon } from '../ui/Icon';
import { Button, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';
import { AiLockBadge } from './ai-lock';
import { aiLockMessage, useAiPaused } from './ai-status';

export interface AddAction {
  readonly id: string;
  readonly label: string;
  readonly glyph: string;
  readonly href?: string;
  readonly soon?: string;
}

export const ADD_ACTIONS: readonly AddAction[] = [
  { id: 'expense', label: 'Gasto', glyph: '−', href: '/expense/new' },
  { id: 'income', label: 'Ingreso', glyph: '+', href: '/income/new' },
  { id: 'transfer', label: 'Transferencia', glyph: '⇄', href: '/transfer/new' },
  { id: 'accounts', label: 'Cuentas', glyph: 'icon:bank', href: '/accounts' },
  { id: 'debts', label: 'Deudas', glyph: 'icon:wallet', href: '/debts' },
  { id: 'investments', label: 'Inversiones', glyph: 'icon:trend', href: '/investments' },
  { id: 'lend', label: 'Me deben', glyph: '↩', href: '/debts/new?kind=RECEIVABLE' },
  { id: 'buy', label: 'Compra de acción', glyph: '▲', href: '/investment/buy' },
  { id: 'sell', label: 'Venta de acción', glyph: '↗', href: '/investment/sell' },
  { id: 'quickExpense', label: 'Gasto rápido', glyph: 'bolt', href: '/gasto-rapido' },
  { id: 'quickIncome', label: 'Ingreso rápido', glyph: 'icon:bolt', href: '/ingreso-rapido' },
  { id: 'contingency', label: 'Imprevisto', glyph: 'icon:alert', href: '/imprevistos' },
  { id: 'quick', label: 'Registro por frase', glyph: '✎', href: '/quick' },
  { id: 'frequent', label: 'Frecuente', glyph: '★', href: '/frequent' },
  { id: 'dividend', label: 'Dividendo', glyph: '✦', href: '/investment/dividend' },
  { id: 'voice', label: 'Dictar a Siena', glyph: '🎙', href: '/quick?voice=1' },
  { id: 'receipt', label: 'Escanear recibo', glyph: '⌗', href: '/receipt' },
  { id: 'assistant', label: 'Pregúntale a Siena', glyph: '✦', href: '/assistant' },
];

/**
 * Default layout (spec §7), three per row. Gasto, Ingreso, Dividendo, Me deben,
 * Dictar, Escanear recibo and Pregúntale a Siena are available under Personalizar.
 */
export const DEFAULT_ADD_MENU = ['accounts', 'transfer', 'debts', 'quick', 'quickExpense', 'frequent', 'sell', 'buy', 'investments'];

/** Saved with the menu when «Cuentas» is hidden, so it is not added back. */
const HIDDEN_ACCOUNTS = '~accounts';

/**
 * A saved menu from before «Deudas» and «Inversiones» existed: where «Me deben»
 * was, both shortcuts appear instead (it stays available under Personalizar).
 * Once the menu is saved again it has no 'lend', so hiding them sticks.
 */
export function addMenuOrder(saved: readonly string[] | null): string[] {
  if (!saved) return DEFAULT_ADD_MENU;
  const i = saved.indexOf('lend');
  let order = i < 0 || saved.includes('debts') ? [...saved] : [...saved.slice(0, i), 'debts', ...(saved.includes('investments') ? [] : ['investments']), ...saved.slice(i + 1)];
  // «Cuentas» arrived later: saved menus get it before «Deudas» unless it was hidden on purpose.
  if (!order.includes('accounts') && !order.includes(HIDDEN_ACCOUNTS)) {
    const at = order.indexOf('debts');
    order = at < 0 ? [...order, 'accounts'] : [...order.slice(0, at), 'accounts', ...order.slice(at)];
  }
  return order.filter((id) => id !== HIDDEN_ACCOUNTS);
}

/** What to store for a menu: remembers that «Cuentas» was hidden on purpose. */
export function addMenuToSave(order: readonly string[]): string[] {
  return order.includes('accounts') ? [...order] : [...order, HIDDEN_ACCOUNTS];
}

/** Visible actions in the user's order (spec §7: "permitir personalizar estas acciones"). */
export function useAddMenuActions(): AddAction[] {
  const { prefs } = useSession();
  const order = addMenuOrder(prefs.addMenu);
  return order.map((id) => ADD_ACTIONS.find((a) => a.id === id)).filter((a): a is AddAction => !!a);
}

/** The central "+" (spec §7). Voice and receipts are shown but clearly not available yet (spec §132). */
/** What spends real AI (locked while an admin has it paused). */
const AI_ACTIONS = new Set(['receipt', 'assistant']);

export function AddMenu({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const p = usePalette();
  const actions = useAddMenuActions();
  const aiPaused = useAiPaused();
  const toast = useToast();
  return (
    <Sheet visible={visible} onClose={onClose} title="Registrar">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {actions.map((a) => {
          const locked = aiPaused && AI_ACTIONS.has(a.id);
          return (
          <Pressable
            key={a.id}
            accessibilityRole="button"
            accessibilityLabel={a.soon ? `${a.label}, disponible en ${a.soon}` : locked ? `${a.label}, en pausa` : a.label}
            accessibilityState={{ disabled: !!a.soon || locked }}
            disabled={!!a.soon}
            onPress={() => {
              onClose();
              if (locked) return toast({ message: aiLockMessage() });
              if (a.href) router.push(a.href as never);
            }}
            style={({ pressed }) => ({
              width: '31.5%',
              minHeight: 92,
              borderRadius: radius.md,
              backgroundColor: p.surface,
              borderWidth: 1,
              borderColor: p.border,
              padding: space.sm + 2,
              // Icon and name centered in the tile.
              alignItems: 'center',
              justifyContent: 'flex-start',
              paddingTop: space.md,
              gap: space.sm,
              opacity: a.soon || locked ? 0.45 : pressed ? 0.75 : 1,
            })}
          >
            {locked ? (
              <View style={{ position: 'absolute', top: 6, right: 6 }}>
                <AiLockBadge />
              </View>
            ) : null}
            {/* Same height for every icon and two lines for every name: icons line up across the row. */}
            <View style={{ height: 32, alignItems: 'center', justifyContent: 'center' }}>
            {a.glyph === 'bolt' ? (
              <Icon name="bolt" size={26} color={p.highlight} />
            ) : a.glyph.startsWith('icon:') ? (
              <Icon name={a.glyph.slice(5) as IconName} size={24} color={p.accentInk} />
            ) : (
              <Text variant="title" tone="accent">{a.glyph}</Text>
            )}
            </View>
            <View style={{ alignItems: 'center', minHeight: 32, justifyContent: 'center' }}>
              <Text variant="label" numberOfLines={2} style={{ fontSize: 12, textAlign: 'center' }}>{a.label}</Text>
              {a.soon ? <Text variant="caption" tone="faint" style={{ textAlign: 'center' }}>{a.soon}</Text> : null}
            </View>
          </Pressable>
          );
        })}
      </View>
      <Button
        kind="ghost"
        label="Personalizar"
        onPress={() => {
          onClose();
          router.push('/add-menu-settings');
        }}
      />
    </Sheet>
  );
}
