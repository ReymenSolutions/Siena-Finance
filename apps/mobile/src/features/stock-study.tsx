import type { WatchItem, WatchStudy } from '@siena/domain';
import { CAP_TIER_LABELS, CAP_TIERS, EMPTY_STUDY, STUDY_CRITERIA, studyProgress } from '@siena/domain';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { errorMessage } from '../data/errors';
import type { useReady } from '../data/session';
import { hapticSuccess, useToast } from '../ui/feedback';
import { Banner, Button, Card, Chip, ChipGroup, Field, Input, Text } from '../ui/primitives';
import { space } from '../ui/theme';

/** «Estudio de la empresa»: the six points to check before buying one stock, each with why it matters. */
export function StockStudy({ item, session }: { item: WatchItem; session: ReturnType<typeof useReady> }) {
  const toast = useToast();
  const [study, setStudy] = useState<WatchStudy>(item.study ?? EMPTY_STUDY);
  const [why, setWhy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { done, total } = studyProgress(study);
  const set = (key: keyof WatchStudy, value: string) => setStudy((s) => ({ ...s, [key]: value }));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await session.services.watchlist.update(session.ctx, item.id, { study });
      hapticSuccess();
      toast({ message: 'Estudio guardado' });
      session.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Text variant="heading">Estudio de la empresa</Text>
      <Text variant="caption" tone="muted">{done} de {total} puntos revisados. Antes de comprar una acción individual, responde estos seis puntos con tus propias palabras.</Text>
      {STUDY_CRITERIA.map((c) => (
        <Field key={c.key} label={c.label}>
          <Text variant="caption" tone="muted">{c.question}</Text>
          {c.key === 'capTier' ? (
            <ChipGroup>
              {CAP_TIERS.map((t) => <Chip key={t} label={CAP_TIER_LABELS[t]} selected={study.capTier === t} onPress={() => set('capTier', study.capTier === t ? '' : t)} />)}
            </ChipGroup>
          ) : (
            <Input value={study[c.key]} onChangeText={(t) => set(c.key, t)} accessibilityLabel={c.label} maxLength={c.key === 'country' || c.key === 'sector' ? 60 : 300} multiline={c.key !== 'country' && c.key !== 'sector'} />
          )}
          <Pressable accessibilityRole="button" accessibilityLabel={`¿Por qué importa ${c.label}?`} onPress={() => setWhy(why === c.key ? null : c.key)}>
            <Text variant="caption" tone="accent">{why === c.key ? 'Ocultar' : '¿Por qué importa?'}</Text>
          </Pressable>
          {why === c.key ? <Text variant="caption" tone="muted">{c.why}</Text> : null}
        </Field>
      ))}
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Guardar estudio" busy={busy} onPress={() => void save()} />
    </Card>
  );
}

/** Short guide for the list screen: how people usually pick stocks, and when an ETF is the simpler path. */
export function HowToChoose() {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <Pressable accessibilityRole="button" accessibilityLabel="Cómo elegir una acción" onPress={() => setOpen((v) => !v)}>
        <Text variant="heading">Cómo elegir una acción</Text>
        <Text variant="caption" tone="accent">{open ? 'Ocultar' : 'Ver la guía'}</Text>
      </Pressable>
      {open ? (
        <View style={{ gap: space.sm }}>
          <Text tone="muted">Las acciones se eligen por su potencial de crecimiento, y se comparan por país, por sector y por nivel de capitalización. Así evitas que todo tu dinero dependa de un solo lugar o de un solo tipo de empresa.</Text>
          {STUDY_CRITERIA.map((c) => <View key={c.key}><Text variant="label">{c.label}</Text><Text variant="caption" tone="muted">{c.why}</Text></View>)}
          <Text variant="label">¿Y los ETFs?</Text>
          <Text variant="caption" tone="muted">Un ETF compra por ti muchas empresas a la vez, así que ya reparte por país, sector y tamaño. Estudiarlo es más sencillo. Una acción individual exige seguir las noticias y los resultados de esa empresa; si no quieres hacerlo, un ETF suele ser la opción más simple. Muchas personas combinan: ETFs como base y pocas acciones por convicción.</Text>
        </View>
      ) : null}
    </Card>
  );
}
