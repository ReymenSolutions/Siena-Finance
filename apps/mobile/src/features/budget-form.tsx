import type { Budget, BudgetPeriod } from '@siena/domain';
import { BUDGET_PERIOD_LABELS, BUDGET_PERIODS, formatMinor } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { ConfirmSheet, hapticSuccess, useToast } from '../ui/feedback';
import { MoneyInput } from '../ui/money';
import { Banner, Button, Chip, ChipGroup, Field, Input, Loading, Screen, Segmented } from '../ui/primitives';

const THRESHOLDS = [50, 75, 90, 100];

export function BudgetForm({ existing }: { existing?: Budget }) {
  const session = useReady();
  const toast = useToast();
  const { data: categories } = useData((s) => s.services.categories.listCategories(s.ctx));
  const [name, setName] = useState(existing?.name ?? '');
  const [scope, setScope] = useState<'GLOBAL' | 'CATEGORIES'>(existing?.scope ?? 'CATEGORIES');
  const [selected, setSelected] = useState<string[]>([...(existing?.categoryIds ?? [])]);
  const [amount, setAmount] = useState(existing ? formatMinor(existing.amountMinor, session.workspace.baseCurrency) : '');
  const [period, setPeriod] = useState<BudgetPeriod>(existing?.period ?? 'MONTHLY');
  const [start, setStart] = useState(existing?.customStart ?? '');
  const [end, setEnd] = useState(existing?.customEnd ?? '');
  const [alerts, setAlerts] = useState<number[]>([...(existing?.alertThresholds ?? THRESHOLDS)]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!categories) return <Screen back title="Presupuesto"><Loading /></Screen>;
  const roots = categories.filter((c) => c.kind === 'EXPENSE' && c.parentId === null);
  const autoName = scope === 'GLOBAL' ? 'Global' : selected.map((id) => categories.find((c) => c.id === id)?.name).filter(Boolean).join(' + ');

  const save = async () => {
    setBusy(true);
    setError(null);
    const input = {
      name: name.trim() || autoName || 'Presupuesto',
      scope,
      categoryIds: selected,
      amount,
      period,
      customStart: period === 'CUSTOM' ? start : null,
      customEnd: period === 'CUSTOM' ? end : null,
      alertThresholds: alerts,
    };
    try {
      if (existing) await session.services.budgets.updateBudget(session.ctx, existing.id, input);
      else await session.services.budgets.createBudget(session.ctx, input);
      hapticSuccess();
      toast({ message: existing ? 'Presupuesto actualizado' : 'Presupuesto creado' });
      session.refresh();
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title={existing ? 'Editar presupuesto' : 'Nuevo presupuesto'} footer={<Button label="Guardar" busy={busy} disabled={!amount} onPress={save} />}>
      <MoneyInput value={amount} onChange={setAmount} autoFocus={!existing} />
      <Segmented options={[{ value: 'CATEGORIES', label: 'Por categorías' }, { value: 'GLOBAL', label: 'Global' }]} value={scope} onChange={setScope} />
      {scope === 'CATEGORIES' ? (
        <Field label="Categorías" hint="Incluye sus subcategorías. Puedes elegir varias.">
          <ChipGroup>
            {roots.map((c) => (
              <Chip key={c.id} icon={c.icon} label={c.name} selected={selected.includes(c.id)} onPress={() => setSelected((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]))} />
            ))}
          </ChipGroup>
        </Field>
      ) : null}
      <Field label="Periodo">
        <ChipGroup>
          {BUDGET_PERIODS.map((p) => <Chip key={p} label={BUDGET_PERIOD_LABELS[p]} selected={period === p} onPress={() => setPeriod(p)} />)}
        </ChipGroup>
      </Field>
      {period === 'CUSTOM' ? (
        <>
          <Field label="Inicio (AAAA-MM-DD)"><Input value={start} onChangeText={setStart} placeholder="2026-12-01" /></Field>
          <Field label="Fin (AAAA-MM-DD)"><Input value={end} onChangeText={setEnd} placeholder="2026-12-31" /></Field>
        </>
      ) : null}
      <Field label="Nombre" hint={autoName ? `Si lo dejas vacío: ${autoName}` : undefined}>
        <Input value={name} onChangeText={setName} placeholder="Restaurantes" />
      </Field>
      <Field label="Avisarme al llegar a">
        <ChipGroup>
          {THRESHOLDS.map((t) => (
            <Chip key={t} label={`${t}%`} selected={alerts.includes(t)} onPress={() => setAlerts((a) => (a.includes(t) ? a.filter((x) => x !== t) : [...a, t]))} />
          ))}
        </ChipGroup>
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      {existing ? <Button kind="danger" label="Eliminar presupuesto" onPress={() => setConfirm(true)} /> : null}
      <ConfirmSheet
        visible={confirm}
        title="¿Eliminar presupuesto?"
        message="Tus movimientos no se modifican."
        confirmLabel="Eliminar"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          await session.services.budgets.deleteBudget(session.ctx, existing!.id);
          session.refresh();
          router.back();
        }}
      />
    </Screen>
  );
}
