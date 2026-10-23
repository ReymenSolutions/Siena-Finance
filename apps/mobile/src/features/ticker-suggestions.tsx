import type { SymbolMatch } from '@siena/domain';
import { Pressable, View } from 'react-native';
import { ActivityIndicator } from 'react-native';
import { Card, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

/** One row of the list: a stock the person already has, or a match from the market search. */
export interface TickerOption {
  readonly symbol: string;
  readonly name: string;
  readonly detail: string | null;
  readonly mine: boolean;
  readonly match: SymbolMatch | null;
}

/** What the list says while there is no answer, no result or no way to search. */
export function suggestionStatus(input: { query: string; searching: boolean; failed: boolean; paired: boolean | null; count: number }): string {
  const q = `«${input.query}»`;
  if (input.count > 0) return input.searching ? `Buscando más para ${q}…` : `${input.count} ${input.count === 1 ? 'coincidencia' : 'coincidencias'} para ${q}. Toca una para elegirla.`;
  if (input.searching) return `Buscando ${q}…`;
  if (input.failed) return 'No se pudo buscar ahora. Escribe el ticker completo o inténtalo de nuevo.';
  if (input.paired === false) return 'Conecta tu servidor de precios (Más → Sincronización) para buscar acciones por nombre o ticker.';
  return `Sin resultados para ${q}. Revisa el ticker o prueba con el nombre de la empresa.`;
}

/**
 * Autocomplete under the ticker field: it shows what is found while the person types (their own stocks first, then the
 * market search), what it is searching, or that nothing matched — instead of a closed list that may or may not appear.
 */
export function TickerSuggestions({ query, options, searching, failed, paired, onPick }: { query: string; options: readonly TickerOption[]; searching: boolean; failed: boolean; paired: boolean | null; onPick: (option: TickerOption) => void }) {
  const p = usePalette();
  const status = suggestionStatus({ query, searching, failed, paired, count: options.length });
  return (
    <Card style={{ gap: space.xs, paddingVertical: space.sm }} accessibilityLabel="Sugerencias de tickers">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        {searching ? <ActivityIndicator size="small" color={p.textMuted} /> : null}
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>{status}</Text>
      </View>
      {options.map((o) => (
        <Pressable
          key={`${o.mine ? 'mine' : 'mkt'}:${o.symbol}`}
          accessibilityRole="button"
          accessibilityLabel={`Elegir ${o.symbol}, ${o.name}`}
          onPress={() => onPick(o)}
          style={({ pressed }) => ({ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm, borderRadius: radius.md, backgroundColor: pressed ? p.surface2 : 'transparent' })}
        >
          <Text style={{ fontWeight: '700', minWidth: 64 }}>{o.symbol}</Text>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1}>{o.name}</Text>
            {o.detail || o.mine ? <Text variant="caption" tone="muted" numberOfLines={1}>{[o.mine ? 'En tus activos' : null, o.detail].filter(Boolean).join(' · ')}</Text> : null}
          </View>
        </Pressable>
      ))}
    </Card>
  );
}
