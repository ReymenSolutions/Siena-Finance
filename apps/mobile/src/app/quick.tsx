import type { ParseResult, ParsedEntry } from '@siena/domain';
import { LocalRuleProvider, rememberedCategory } from '@siena/domain';
import { router, useLocalSearchParams } from 'expo-router';
import { goBack } from '../features/navigation';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatDay } from '../data/format';
import { useData, useReady } from '../data/session';
import { aiParse, useAiAvailable } from '../features/ai';
import { useAiPaused } from '../features/ai-status';
import { today } from '../features/lookups';
import { AccountPicker, CategoryPicker } from '../features/pickers';
import { hapticSuccess, useToast } from '../ui/feedback';
import { Banner, Button, Card, Field, Input, Row, Screen, Text } from '../ui/primitives';
import { space } from '../ui/theme';

const provider = new LocalRuleProvider();
const EXAMPLES = ['340 gasolina', '850 Costco', 'Recibí 18 mil de nómina', 'Gasté 250 de Uber y 430 cenando', 'NBIS 1 239'];

/**
 * "Registro rápido" (spec §2.1, §135): type a sentence, review what Siena
 * understood, confirm. Interpretation is local and deterministic; nothing is
 * saved without confirmation, and uncertain entries must be completed first.
 */
export default function QuickEntry() {
  const session = useReady();
  const toast = useToast();
  const day = today();
  const [text, setText] = useState('');
  const [overrides, setOverrides] = useState<Record<number, string | null>>({});
  const [accountId, setAccountId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { voice } = useLocalSearchParams<{ voice?: string }>();
  const aiAvailable = useAiAvailable();
  const aiPaused = useAiPaused();
  const [ai, setAi] = useState<{ text: string; result: ParseResult } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const { data } = useData(async (s) => {
    const [snapshot, settings] = await Promise.all([s.services.finance.snapshot(s.ctx), s.services.settings.getSettings(s.ctx)]);
    return { snapshot, settings };
  });

  const local = useMemo(() => {
    if (!data || !text.trim()) return null;
    return provider.parse(text, {
      today: day,
      baseCurrency: session.workspace.baseCurrency,
      categories: data.snapshot.categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
      assets: data.snapshot.assets.map((a) => ({ symbol: a.symbol, name: a.name, currency: a.currency })),
      rememberedCategory: (m) => rememberedCategory(m, data.snapshot.transactions),
    });
  }, [text, data, day, session.workspace.baseCurrency]);
  // The AI reading applies only to the exact text it interpreted.
  const usingAi = !!ai && ai.text === text;
  const result = usingAi ? ai.result : local;
  const interpretWithAi = async () => {
    if (!data) return;
    setAiBusy(true);
    setError(null);
    try {
      const r = await aiParse(text, {
        today: day,
        baseCurrency: session.workspace.baseCurrency,
        categories: data.snapshot.categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
        assets: data.snapshot.assets.map((a) => ({ symbol: a.symbol, name: a.name })),
      });
      setOverrides({});
      setAi({ text, result: r });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setAiBusy(false);
    }
  };
  const doubtful = !!local && (local.entries.length === 0 || local.unparsed.length > 0 || local.entries.some((e) => e.needsReview));

  const defaultAccount = accountId ?? data?.settings.defaultAccountId ?? data?.snapshot.accounts.find((a) => a.includeInLiquidity)?.id ?? null;
  const entries = result?.entries ?? [];
  const flows = entries.map((e, i) => ({ e, i })).filter((x): x is { e: Extract<ParsedEntry, { kind: 'transaction' }>; i: number } => x.e.kind === 'transaction');
  const investments = entries.filter((e): e is Extract<ParsedEntry, { kind: 'investment' }> => e.kind === 'investment');
  const categoryFor = (i: number, e: { categoryId: string | null }) => (i in overrides ? overrides[i]! : e.categoryId);
  const ready = flows.length > 0 && flows.every(({ e, i }) => categoryFor(i, e) !== null) && !!defaultAccount;

  const saveAll = async () => {
    setBusy(true);
    setError(null);
    try {
      const ids: string[] = [];
      for (const { e, i } of flows) {
        const input = {
          accountId: defaultAccount!,
          amount: e.amount,
          categoryId: categoryFor(i, e),
          merchantName: e.merchant,
          occurredOn: e.occurredOn,
          source: usingAi ? ('AI_TEXT' as const) : ('QUICK_ENTRY' as const),
        };
        const tx = e.type === 'INCOME' ? await session.services.transactions.recordIncome(session.ctx, input) : await session.services.transactions.recordExpense(session.ctx, input);
        ids.push(tx.id);
      }
      hapticSuccess();
      toast({
        message: ids.length === 1 ? 'Movimiento registrado' : `${ids.length} movimientos registrados`,
        action: { label: 'Deshacer', onPress: () => void Promise.all(ids.map((id) => session.services.transactions.deleteTransaction(session.ctx, id as never))).then(session.refresh) },
      });
      session.refresh();
      goBack();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const categoryName = (id: string | null) => data?.snapshot.categories.find((c) => c.id === id)?.name ?? 'Sin categoría';

  return (
    <Screen
      back
      title="Registro por frase"
      footer={flows.length > 0 ? <Button label={flows.length > 1 ? `Registrar ${flows.length} movimientos` : 'Registrar'} busy={busy} disabled={!ready} onPress={saveAll} /> : undefined}
    >
      <Input value={text} onChangeText={setText} autoFocus placeholder={voice ? 'Dicta tu movimiento…' : '340 gasolina'} accessibilityLabel="Escribe tu movimiento" returnKeyType="done" multiline style={{ fontSize: 20, minHeight: 56 }} />
      {voice && !text ? <Banner tone="accent">Toca el micrófono del teclado y di, por ejemplo: «gasté 250 en Uber y 430 cenando».</Banner> : null}
      {aiAvailable && text.trim() && !usingAi ? (
        aiPaused ? (
          // Paused by the admin: dimmed with a lock; the local rules keep working.
          <View style={{ opacity: 0.5, gap: 4 }}>
            <Button kind="secondary" icon="lock" label="Interpretar con IA · en pausa" disabled onPress={() => undefined} />
            <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>La IA está en pausa temporalmente. Las reglas locales siguen funcionando.</Text>
          </View>
        ) : (
          <Button kind={doubtful ? 'primary' : 'secondary'} icon="spark" label="Interpretar con IA" busy={aiBusy} onPress={() => void interpretWithAi()} />
        )
      ) : null}
      {usingAi ? <Text variant="caption" tone="accent">✦ Interpretado con IA · revisa antes de registrar</Text> : null}
      {!text ? (
        <View style={{ gap: space.sm }}>
          <Text variant="caption" tone="muted">Ejemplos</Text>
          {EXAMPLES.map((ex) => (
            <Pressable key={ex} accessibilityRole="button" onPress={() => setText(ex)} hitSlop={6}>
              <Text tone="accent">{ex}</Text>
            </Pressable>
          ))}
          <Text variant="caption" tone="faint">
            {aiAvailable
              ? 'Funciona sin Internet con reglas locales. Si no entiende algo, usa «Interpretar con IA».'
              : 'Funciona sin Internet con reglas locales. Activa «IA en la nube» en Servidor Siena para frases más libres.'}
          </Text>
        </View>
      ) : null}
      {flows.map(({ e, i }) => (
        <Card key={i}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="heading">{e.merchant ?? categoryName(categoryFor(i, e))}</Text>
            <Text variant="heading" tone={e.type === 'INCOME' ? 'positive' : 'default'}>{`${e.type === 'INCOME' ? '+' : '-'}$${e.amount}${e.currency && e.currency !== session.workspace.baseCurrency ? ` ${e.currency}` : ''}`}</Text>
          </Row>
          <Text variant="caption" tone="muted">
            {e.type === 'INCOME' ? 'Ingreso' : 'Gasto'} · {categoryName(categoryFor(i, e))} · {formatDay(e.occurredOn, day)}
          </Text>
          {categoryFor(i, e) === null && data ? (
            <Field label="¿Qué categoría?">
              <CategoryPicker categories={data.snapshot.categories} kind={e.type} value={null} onChange={(id) => setOverrides((o) => ({ ...o, [i]: id }))} />
            </Field>
          ) : null}
        </Card>
      ))}
      {investments.map((e, i) => (
        <Card key={`inv${i}`}>
          <Text variant="heading">{e.operation === 'BUY' ? 'Compra' : 'Venta'} · {e.symbol}</Text>
          <Text tone="muted">
            {e.quantity ? `${e.quantity} × ` : e.amountToInvest ? `$${e.amountToInvest} en ` : ''}
            {e.unitPrice ? `$${e.unitPrice}` : 'precio pendiente'}
            {e.currency ? ` ${e.currency}` : ''}
          </Text>
          {e.reasons.map((r) => (
            <Text key={r} variant="caption" tone="warning">{r}</Text>
          ))}
          <Button
            kind="secondary"
            label="Revisar y confirmar"
            onPress={() =>
              router.push({
                pathname: e.operation === 'BUY' ? '/investment/buy' : '/investment/sell',
                params: { symbol: e.symbol, quantity: e.quantity ?? '', price: e.unitPrice ?? '', amount: e.amountToInvest ?? '' },
              } as never)
            }
          />
        </Card>
      ))}
      {result && result.unparsed.length > 0 ? <Banner tone="warning">No entendí: {result.unparsed.join(' · ')}. Prueba con «monto + descripción».</Banner> : null}
      {flows.length > 0 && data ? (
        <Field label="Cuenta">
          <AccountPicker accounts={data.snapshot.accounts} value={defaultAccount} onChange={setAccountId} filter={(a) => a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT'} />
        </Field>
      ) : null}
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
