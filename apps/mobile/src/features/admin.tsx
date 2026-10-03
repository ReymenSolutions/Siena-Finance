import { useState } from 'react';
import { errorMessage } from '../data/errors';
import { Sheet, useToast } from '../ui/feedback';
import { Banner, Button, Field, Input, ListItem, Text, Toggle } from '../ui/primitives';
import { setAiPausedKnown, useAiPaused } from './ai-status';
import { authCall } from './shortcuts-relay';

/** Administration pieces shared by «Administración» and «Usuarios». */

/**
 * Admins: pause the AI for everyone on this server (costs under control while
 * starting). While paused the server refuses every AI call and the app shows
 * AI features dimmed with a lock; nothing else changes.
 */
export function AiPauseRow() {
  const paused = useAiPaused();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const change = async (next: boolean) => {
    setBusy(true);
    try {
      await authCall('/settings/ai-pause', { method: 'PUT', body: { paused: next } });
      setAiPausedKnown(next);
      toast({ message: next ? 'IA en pausa para todos' : 'IA reanudada' });
    } catch (e) {
      toast({ message: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <ListItem
      title="Pausar IA para todos"
      subtitle={paused ? 'En pausa: nadie puede usar funciones con IA (recibos, asistente, interpretar frases). No se gasta nada.' : 'Activa: cada cuenta usa su límite del mes. Páusala para controlar costos.'}
      right={<Toggle value={paused} disabled={busy} onValueChange={(v) => void change(v)} accessibilityLabel="Pausar IA para todos" />}
    />
  );
}

/** The AI uses a month of each plan on this server (admins are never limited). */
export function QuotasSheet({ current, onClose, onDone }: { current: { free: number; plus: number }; onClose: () => void; onDone: () => void }) {
  const [free, setFree] = useState(String(current.free));
  const [plus, setPlus] = useState(String(current.plus));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = /^\d{1,6}$/.test(free.trim()) && /^\d{1,6}$/.test(plus.trim());
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await authCall('/settings/ai', { method: 'PUT', body: { free: Number(free.trim()), plus: Number(plus.trim()) } });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible onClose={onClose} title="Límites de IA">
      <Text variant="caption" tone="muted">
        Usos de IA al mes por cuenta. Una frase o una pregunta cuenta 1, un recibo 2 y un estado de cuenta en PDF 5. Se reinician el día 1. Los administradores no tienen límite.
      </Text>
      <Field label="Plan gratis">
        <Input value={free} onChangeText={setFree} keyboardType="number-pad" accessibilityLabel="Usos al mes del plan gratis" />
      </Field>
      <Field label="Siena+">
        <Input value={plus} onChangeText={setPlus} keyboardType="number-pad" accessibilityLabel="Usos al mes de Siena+" />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Guardar" busy={busy} disabled={!valid || busy} onPress={() => void save()} />
    </Sheet>
  );
}
