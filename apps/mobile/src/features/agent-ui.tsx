import type { ChatResponse } from '@siena/domain';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Card, Chip, ChipGroup, Row, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';
import type { AgentMessage } from './siena-agent';

/** Plain-Spanish labels for what the agent reports, so no screen shows codes like AI_UNAVAILABLE. */
export const DATA_QUALITY: Record<ChatResponse['dataQualityState'], string> = {
  READY: 'Datos completos',
  PARTIAL_DATA: 'Datos parciales',
  STALE_DATA: 'Datos desactualizados',
  PROVIDER_ERROR: 'Falló el proveedor de datos',
  INSUFFICIENT_DATA: 'Datos insuficientes',
};
export const AI_STATE: Record<ChatResponse['aiState'], string> = {
  NOT_REQUESTED: 'Sin IA en esta respuesta',
  READY: 'Respuesta con IA',
  AI_UNAVAILABLE: 'IA no disponible',
  ERROR: 'Error de IA',
};
export const RECOMMENDATION: Record<NonNullable<ChatResponse['recommendation']>, string> = {
  FAVORABLE: 'Panorama favorable',
  MIXED: 'Panorama mixto',
  UNFAVORABLE: 'Panorama desfavorable',
  RECOMMENDATIONS_AVAILABLE: 'Hay propuestas disponibles',
  NO_RECOMMENDATION: 'Sin recomendación',
};
const MESSAGE_STATE: Record<string, string> = { PENDING: 'Pensando…', ERROR: 'No se pudo completar', CANCELLED: 'Consulta cancelada' };
const FRESHNESS: Record<string, string> = { READY: 'actual', PARTIAL: 'parcial', STALE: 'desactualizado', UNAVAILABLE: 'no disponible' };
const TOOL_STATE: Record<string, string> = { READY: 'listo', PARTIAL: 'parcial', UNAVAILABLE: 'no disponible', ERROR: 'con error' };

/** A short section that opens and closes, for everything a first-time user does not need on screen. */
export function Collapsible({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={title} onPress={() => setOpen((v) => !v)}>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text variant="label">{title}</Text>
            {hint && !open ? <Text variant="caption" tone="muted">{hint}</Text> : null}
          </View>
          <Text variant="caption" tone="accent">{open ? 'Ocultar ▲' : 'Ver ▼'}</Text>
        </Row>
      </Pressable>
      {open ? children : null}
    </Card>
  );
}

/** Tappable suggestions that fill the message box and never send by themselves; the one now in the box shows selected (green). */
export function Suggestions({ items, onPick, disabled, current }: { items: readonly string[]; onPick: (text: string) => void; disabled?: boolean; current?: string }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="label" tone="muted">Puedes preguntar</Text>
      <ChipGroup>
        {items.map((t) => (
          <Chip key={t} label={t} selected={current !== undefined && current.trim() === t} onPress={() => (disabled ? undefined : onPick(t))} />
        ))}
      </ChipGroup>
    </View>
  );
}

/** One message: the person's on the right, Siena's on the left with its sections, caveats and (folded) evidence. */
export function Bubble({ message, hidden, children }: { message: AgentMessage; hidden: boolean; children?: ReactNode }) {
  const p = usePalette();
  const mine = message.role === 'user';
  const r = message.response;
  const state = MESSAGE_STATE[message.state];
  return (
    <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: space.xs }}>
      <View
        style={{
          maxWidth: '92%',
          backgroundColor: mine ? p.accentSoft : p.surface,
          borderColor: mine ? 'transparent' : p.border,
          borderWidth: mine ? 0 : 1,
          borderRadius: radius.lg,
          padding: space.md,
          gap: space.sm,
        }}
      >
        <Text variant="caption" tone="muted">{mine ? 'Tú' : 'Siena'}{state ? ` · ${state}` : ''}</Text>
        {message.text || hidden ? <Text>{hidden ? 'Contenido oculto por privacidad' : message.text}</Text> : null}
        {r ? (
          <>
            {r.recommendation ? <Text variant="label">{RECOMMENDATION[r.recommendation]}{r.recommendationReason && !hidden ? ` · ${r.recommendationReason}` : ''}</Text> : null}
            {!hidden ? r.sections.map((section, i) => (
              <View key={i} style={{ gap: 2 }}>
                <Text variant="label">{section.title}</Text>
                <Text>{section.text}</Text>
              </View>
            )) : null}
            {r.missingCriticalData.map((v, i) => <Text key={`m${i}`} tone="warning">{v}</Text>)}
            {r.warnings.map((v, i) => <Text key={`w${i}`} tone="warning">{v}</Text>)}
            <Text variant="caption" tone="faint">{DATA_QUALITY[r.dataQualityState]} · {AI_STATE[r.aiState]}</Text>
            {children}
            {r.toolResultsSummary.length || r.evidenceRefs.length ? <Evidence response={r} /> : null}
          </>
        ) : null}
      </View>
    </View>
  );
}

/** Where an answer came from, folded away until asked for. */
function Evidence({ response }: { response: ChatResponse }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: space.xs }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Ver de dónde salió esta respuesta" onPress={() => setOpen((v) => !v)}>
        <Text variant="caption" tone="accent">{open ? 'Ocultar de dónde salió' : 'Ver de dónde salió'}</Text>
      </Pressable>
      {open ? (
        <>
          {response.toolResultsSummary.map((t, i) => <Text key={`t${i}`} variant="caption" tone="muted">• {t.summary} ({TOOL_STATE[t.state] ?? t.state})</Text>)}
          {response.evidenceRefs.map((e) => <Text key={e.id} variant="caption" tone="muted">• {e.source} · {FRESHNESS[e.freshness] ?? e.freshness} · {e.timestamp ? new Date(e.timestamp).toLocaleString('es-MX') : 'sin fecha verificable'}</Text>)}
        </>
      ) : null}
    </View>
  );
}
