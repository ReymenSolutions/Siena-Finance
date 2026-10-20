import type { ContingencyPlan, ContingencyPreview, PlanPeriodKind } from '@siena/domain';
import { formatMinor } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatDayMonth } from '../data/format';
import { useData, useReady } from '../data/session';
import { ConfirmSheet, hapticSuccess, useToast } from '../ui/feedback';
import { MoneyInput } from '../ui/money';
import { Banner, Button, Card, Chip, ChipGroup, Divider, Field, Input, ListItem, LoadFailed, Loading, Screen, SectionTitle, Segmented, Text, Toggle } from '../ui/primitives';
import { space } from '../ui/theme';

const COUNTS: Record<PlanPeriodKind, number[]> = { BIWEEKLY: [2, 3, 4, 6, 8, 12], MONTHLY: [2, 3, 4, 6, 12] };
const UNIT: Record<PlanPeriodKind, { one: string; many: string }> = { BIWEEKLY: { one: 'quincena', many: 'quincenas' }, MONTHLY: { one: 'mes', many: 'meses' } };

/**
 * «Plan de imprevistos»: a big unplanned expense (the car at the shop) breaks a budget. This spreads it over the
 * next fortnights or months by trimming the budgets that can give, and the usual budgets come back by themselves.
 */
export default function Imprevistos() {
  const session = useReady();
  const toast = useToast();
  const base = session.workspace.baseCurrency;
  const [amount, setAmount] = useState('');
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<PlanPeriodKind>('BIWEEKLY');
  const [count, setCount] = useState(4);
  const [protectedIds, setProtectedIds] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toCancel, setToCancel] = useState<ContingencyPlan | null>(null);

  const typed = amount.trim().length > 0;
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const plans = await s.services.contingency.list(s.ctx);
    let preview: ContingencyPreview | null = null;
    let problem: string | null = null;
    if (typed) {
      try {
        preview = await s.services.contingency.preview(s.ctx, { amount, label: label || 'Imprevisto', periodKind: kind, periodCount: count, ...(protectedIds ? { protectedBudgetIds: protectedIds } : {}) });
      } catch (e) {
        problem = errorMessage(e);
      }
    }
    const budgets = (await s.services.budgets.listBudgets(s.ctx)).map((b) => ({ id: b.id as string, name: b.name }));
    return { plans, preview, problem, budgets };
  }, [amount, label, kind, count, protectedIds]);

  if (!data) return <Screen back title="Plan de imprevistos">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const { preview } = data;
  const effectiveProtected = protectedIds ?? preview?.protectedBudgets.map((b) => b.budgetId) ?? [];
  const toggle = (id: string, canGive: boolean) => {
    const next = new Set(effectiveProtected);
    if (canGive) next.add(id);
    else next.delete(id);
    setProtectedIds([...next]);
  };
  const unit = UNIT[kind];

  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      await session.services.contingency.apply(session.ctx, { amount, label: label.trim() || 'Imprevisto', periodKind: kind, periodCount: count, ...(protectedIds ? { protectedBudgetIds: protectedIds } : {}) });
      hapticSuccess();
      toast({ message: 'Plan aplicado: tus presupuestos se ajustan solos' });
      session.refresh();
      setAmount('');
      setLabel('');
      setProtectedIds(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      back
      title="Plan de imprevistos"
      footer={preview ? <Button label="Aplicar plan" busy={busy} disabled={!preview.feasible || !label.trim()} onPress={() => void apply()} /> : undefined}
    >
      <Text tone="muted">
        Si un gasto fuerte se salió de tu presupuesto (el carro en el taller, una urgencia), Siena lo reparte en las siguientes {UNIT[kind].many} recortando un poco los presupuestos que pueden dar, y luego todo vuelve a su monto normal.
      </Text>

      {data.plans.length > 0 ? (
        <>
          <SectionTitle title="Planes activos" />
          <Card>
            {data.plans.map((p, i) => {
              const last = p.adjustments.reduce((max, a) => (a.end > max ? a.end : max), p.createdOn);
              return (
                <View key={p.id}>
                  {i > 0 ? <Divider /> : null}
                  <ListItem
                    title={p.label}
                    subtitle={`${formatMinor(BigInt(p.amountMinor), base)} en ${new Set(p.adjustments.map((a) => a.start)).size} ${p.periodKind === 'BIWEEKLY' ? 'quincenas' : 'meses'} · hasta ${formatDayMonth(last)}`}
                    onPress={() => setToCancel(p)}
                  />
                </View>
              );
            })}
          </Card>
          <Text variant="caption" tone="faint">Toca un plan para cancelarlo: tus presupuestos vuelven a su monto de siempre.</Text>
        </>
      ) : null}

      <SectionTitle title="Nuevo imprevisto" />
      <Field label="¿Cuánto fue?">
        <MoneyInput value={amount} onChange={setAmount} currency={base} accessibilityLabel="Monto del imprevisto" />
      </Field>
      <Field label="¿Qué fue?">
        <Input value={label} onChangeText={setLabel} placeholder="Ej. Taller del carro" accessibilityLabel="Qué fue el imprevisto" maxLength={80} />
      </Field>
      <Field label="Repartirlo por">
        <Segmented<PlanPeriodKind>
          value={kind}
          onChange={(v) => {
            setKind(v);
            setCount(COUNTS[v].includes(count) ? count : COUNTS[v][1]!);
          }}
          options={[
            { value: 'BIWEEKLY', label: 'Quincenas' },
            { value: 'MONTHLY', label: 'Meses' },
          ]}
        />
      </Field>
      <Field label={`¿En cuántas ${unit.many}?`}>
        <ChipGroup>
          {COUNTS[kind].map((n) => (
            <Chip key={n} label={`${n}`} selected={count === n} onPress={() => setCount(n)} />
          ))}
        </ChipGroup>
      </Field>

      {data.problem ? <Banner tone="warning">{data.problem}</Banner> : null}

      {preview ? (
        <>
          <Card>
            <Text variant="label" tone="muted">Cada {unit.one} apartas</Text>
            <Text variant="title">{formatMinor(preview.requiredPerPeriodMinor, base)}</Text>
            <Text variant="caption" tone="muted">Tus presupuestos ajustables pueden dar hasta {formatMinor(preview.capacityPerPeriodMinor, base)} por {unit.one}.</Text>
          </Card>
          {!preview.feasible ? (
            <Banner tone="warning">
              {preview.suggestedPeriods
                ? `Con tus presupuestos no alcanza en ${count} ${unit.many}. Prueba con ${preview.suggestedPeriods} ${unit.many} o más, o deja que se ajusten más presupuestos (abajo).`
                : 'Ningún presupuesto puede dar. Activa alguno abajo o crea presupuestos por categoría.'}
            </Banner>
          ) : null}
          <SectionTitle title="Cómo queda" />
          <Card>
            {preview.periods.map((p, i) => (
              <View key={p.range.start}>
                {i > 0 ? <Divider /> : null}
                <ListItem
                  title={`${formatDayMonth(p.range.start)} – ${formatDayMonth(p.range.end)}`}
                  subtitle={p.cuts.map((c) => `${c.name}: −${formatMinor(c.cutMinor, base)} → ${formatMinor(c.newAmountMinor, base)}`).join('\n') || 'Sin recortes'}
                  right={<Text variant="label">{formatMinor(p.absorbMinor, base)}</Text>}
                />
              </View>
            ))}
          </Card>
          <Text variant="caption" tone="faint">El periodo en curso no se toca: el imprevisto ya cayó en él. Al terminar el plan, tus presupuestos vuelven a su monto de siempre.</Text>

          <SectionTitle title="Presupuestos que pueden ajustarse" />
          <Card>
            {data.budgets.map((b, i) => (
              <View key={b.id}>
                {i > 0 ? <Divider /> : null}
                <ListItem
                  title={b.name}
                  subtitle={effectiveProtected.includes(b.id) ? 'Protegido: no se toca' : 'Puede recortarse un poco'}
                  right={<Toggle value={!effectiveProtected.includes(b.id)} onValueChange={(v) => toggle(b.id, !v)} accessibilityLabel={`Ajustar ${b.name}`} />}
                />
              </View>
            ))}
          </Card>
          {!label.trim() ? <Text variant="caption" tone="muted" style={{ marginTop: space.xs }}>Dile qué fue para poder aplicar el plan.</Text> : null}
        </>
      ) : null}

      {error ? <Banner tone="negative">{error}</Banner> : null}
      <ConfirmSheet
        visible={toCancel !== null}
        title="¿Cancelar este plan?"
        message="Tus presupuestos vuelven a su monto de siempre desde ahora. Lo que ya gastaste no cambia."
        confirmLabel="Cancelar plan"
        onClose={() => setToCancel(null)}
        onConfirm={async () => {
          const plan = toCancel;
          setToCancel(null);
          if (!plan) return;
          try {
            await session.services.contingency.cancel(session.ctx, plan.id);
            toast({ message: 'Plan cancelado' });
            session.refresh();
          } catch (e) {
            setError(errorMessage(e));
          }
        }}
      />
      {preview === null && !data.problem && data.plans.length === 0 ? <Button kind="ghost" label="Ver mis presupuestos" onPress={() => router.push('/budget')} /> : null}
    </Screen>
  );
}
