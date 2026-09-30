import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useReady } from '../data/session';
import type { ChatMessage } from '../features/ai';
import { aiAsk, buildAssistantContext, useAiAvailable } from '../features/ai';
import { AiPausedCard } from '../features/ai-lock';
import { useAiPaused } from '../features/ai-status';
import { today } from '../features/lookups';
import { Sheet } from '../ui/feedback';
import { Banner, Button, Card, Input, Loading, Row, Screen, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

const SUGGESTIONS = ['¿En qué gasté más este mes?', '¿Cómo voy contra el mes pasado?', '¿Cuánto me falta para mis metas?', '¿Qué pagos tengo pendientes?', 'Dame 3 ideas para ahorrar'];

/**
 * «Pregúntale a Siena» (Alpha 0.2): questions about your own finances. The
 * assistant sees a summary computed on the phone (totals, categories,
 * budgets, goals, debts), never your raw movements; the conversation lives
 * only on this screen.
 */
export default function Assistant() {
  const session = useReady();
  const p = usePalette();
  const available = useAiAvailable();
  const aiPaused = useAiPaused();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showContext, setShowContext] = useState<string | null>(null);
  const scroll = useRef<ScrollView>(null);

  if (available === null) return <Screen back title="Pregúntale a Siena"><Loading /></Screen>;
  if (aiPaused) {
    return (
      <Screen back title="Pregúntale a Siena">
        <AiPausedCard onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </Screen>
    );
  }
  if (!available) {
    return (
      <Screen back title="Pregúntale a Siena">
        <Card>
          <Text variant="heading">Activa Siena IA</Text>
          <Text tone="muted">Conecta tu servidor Siena y activa «IA en la nube» para hacer preguntas sobre tus finanzas.</Text>
          <Button label="Ir a Servidor Siena" onPress={() => router.replace('/server')} />
        </Card>
      </Screen>
    );
  }

  const context = async () => {
    const snap = await session.services.finance.snapshot(session.ctx);
    return buildAssistantContext(snap, session.services.finance.valuations(snap), today());
  };

  const ask = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setError(null);
    setQuestion('');
    const history = messages;
    setMessages([...history, { role: 'user', content: q }]);
    setBusy(true);
    try {
      const answer = await aiAsk(q, await context(), history);
      setMessages((m) => [...m, { role: 'assistant', content: answer }]);
    } catch (e) {
      setError(errorMessage(e));
      setMessages(history);
      setQuestion(q);
    } finally {
      setBusy(false);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    }
  };

  return (
    <Screen
      back
      title="Pregúntale a Siena"
      scroll={false}
      footer={
        <Row gap={space.sm}>
          <View style={{ flex: 1 }}>
            <Input value={question} onChangeText={setQuestion} placeholder="Escribe tu pregunta" accessibilityLabel="Pregunta" returnKeyType="send" onSubmitEditing={() => void ask(question)} />
          </View>
          <Button label="Enviar" busy={busy} disabled={!question.trim()} onPress={() => void ask(question)} />
        </Row>
      }
    >
      <ScrollView ref={scroll} contentContainerStyle={{ gap: space.md, paddingBottom: space.lg }} keyboardShouldPersistTaps="handled">
        {messages.length === 0 ? (
          <View style={{ gap: space.sm }}>
            <Text tone="muted">Pregunta sobre tus gastos, presupuestos, metas o deudas. Siena responde con tus cifras.</Text>
            {SUGGESTIONS.map((s) => (
              <Pressable key={s} accessibilityRole="button" onPress={() => void ask(s)} style={({ pressed }) => ({ padding: space.md, borderRadius: radius.md, backgroundColor: pressed ? p.border : p.surface2 })}>
                <Text>{s}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {messages.map((m, i) => (
          <View
            key={i}
            accessibilityLabel={`${m.role === 'user' ? 'Tú' : 'Siena'}: ${m.content}`}
            style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '88%',
              padding: space.md,
              borderRadius: radius.lg,
              backgroundColor: m.role === 'user' ? p.accentSoft : p.surface,
              borderWidth: m.role === 'user' ? 0 : 1,
              borderColor: p.border,
            }}
          >
            <Text>{m.content}</Text>
          </View>
        ))}
        {busy ? <Text tone="muted">Siena está pensando…</Text> : null}
        {error ? <Banner tone="negative">{error}</Banner> : null}
        <Pressable accessibilityRole="button" onPress={() => void context().then((c) => setShowContext(JSON.stringify(c, null, 2)))}>
          <Text variant="caption" tone="accent">¿Qué datos ve Siena IA?</Text>
        </Pressable>
        <Text variant="caption" tone="faint">Respuestas informativas; no son asesoría financiera ni de inversión.</Text>
      </ScrollView>
      <Sheet visible={showContext !== null} onClose={() => setShowContext(null)} title="Lo que se envía con cada pregunta">
        <Text variant="caption" tone="muted">Un resumen calculado en tu teléfono. No incluye tus movimientos uno por uno, notas ni números de cuenta. No se guarda en el servidor.</Text>
        <Text variant="mono">{showContext}</Text>
      </Sheet>
    </Screen>
  );
}
