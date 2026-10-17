import type { Budget, BudgetPeriod } from '@siena/domain';
import { addDays, BUDGET_PERIOD_LABELS, BUDGET_PERIODS, diffDays, formatMinor, isRecurring } from '@siena/domain';
import { goBack } from './navigation';
import { useState } from 'react';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { today } from './lookups';
import { DatePicker } from './pickers';
import { ConfirmSheet, hapticSuccess, useToast } from '../ui/feedback';
import { MoneyInput } from '../ui/money';
import { MultiSelect, Select } from '../ui/select';
import { View } from 'react-native';
import { Banner, Button, Chip, ChipGroup, Field, Input, Loading, Row, Screen, Segmented, Text, Toggle } from '../ui/primitives';
import { space } from '../ui/theme';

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
  const [start, setStart] = useState(existing?.customStart ?? today());
  const [end, setEnd] = useState(existing?.customEnd ?? addDays(today(), 14));
  // «Convertir en recurrente»: on for a new budget, so it does not have to be created again every period.
  const [recurring, setRecurring] = useState(existing ? isRecurring(existing) : true);
  // A new budget starts at zero today; «inicio del periodo» counts what was already spent in the period.
  const [startMode, setStartMode] = useState<'today' | 'period' | 'date'>(existing ? (existing.startsOn ? 'date' : 'period') : 'today');
  const [startDate, setStartDate] = useState(existing?.startsOn ?? today());
  const [finishing, setFinishing] = useState(false);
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
      recurring,
      startsOn: period === 'CUSTOM' ? null : startMode === 'today' ? today() : startMode === 'date' ? startDate : null,
      alertThresholds: alerts,
    };
    try {
      if (existing) await session.services.budgets.updateBudget(session.ctx, existing.id, input);
      else await session.services.budgets.createBudget(session.ctx, input);
      hapticSuccess();
      toast({ message: existing ? 'Presupuesto actualizado' : 'Presupuesto creado' });
      session.refresh();
      goBack();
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
          <MultiSelect label="Categorías" placeholder="Elegir categorías…" value={selected} onChange={setSelected} options={roots.map((c) => ({ id: c.id, label: c.name, icon: c.icon }))} />
        </Field>
      ) : null}
      <Field label="Periodo">
        <Select label="Periodo" value={period} onChange={(v) => v && setPeriod(v as BudgetPeriod)} options={BUDGET_PERIODS.map((x) => ({ id: x, label: BUDGET_PERIOD_LABELS[x] }))} />
      </Field>
      {period === 'CUSTOM' ? (
        <>
          <Field label="Desde"><DatePicker value={start} onChange={setStart} today={today()} /></Field>
          <Field label="Hasta" hint={end >= start ? `${diffDays(start, end) + 1} días` : 'Debe ser después del inicio'}><DatePicker value={end} onChange={setEnd} today={today()} /></Field>
        </>
      ) : null}
      {period !== 'CUSTOM' ? (
        <Field label="Empieza a contar" hint={startMode === 'today' ? 'Parte de cero hoy: no cuenta lo gastado antes.' : startMode === 'date' ? 'Cuenta lo gastado desde ese día (por ejemplo, el día que te depositaron la quincena).' : 'Cuenta también lo que ya gastaste en este periodo.'}>
          <ChipGroup>
            <Chip label="Desde hoy" selected={startMode === 'today'} onPress={() => setStartMode('today')} />
            <Chip label="Inicio del periodo" selected={startMode === 'period'} onPress={() => setStartMode('period')} />
            <Chip label="Desde otra fecha" selected={startMode === 'date'} onPress={() => setStartMode('date')} />
          </ChipGroup>
          {startMode === 'date' ? <DatePicker value={startDate} onChange={setStartDate} today={today()} /> : null}
        </Field>
      ) : null}
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }} gap={space.md}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text>Convertir en recurrente</Text>
          <Text variant="caption" tone="muted">
            {recurring
              ? period === 'CUSTOM'
                ? 'Se repite solo con la misma duración, uno tras otro (por ejemplo, de quincena a quincena). No tienes que crearlo otra vez.'
                : `Se renueva solo cada ${period === 'MONTHLY' ? 'mes' : period === 'BIWEEKLY' ? 'quincena' : period === 'WEEKLY' ? 'semana' : 'trimestre'}, con el mismo monto. No tienes que crearlo otra vez.`
              : 'Solo cuenta este periodo; al terminar pasa a «Finalizados».'}
          </Text>
        </View>
        <Toggle value={recurring} onValueChange={setRecurring} accessibilityLabel="Convertir en recurrente" />
      </Row>
      {existing?.closedOn ? <Banner tone="muted">Presupuesto finalizado el {existing.closedOn}. Queda en el historial.</Banner> : null}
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
      {existing && !existing.closedOn ? <Button kind="secondary" label="Finalizar presupuesto" onPress={() => setFinishing(true)} /> : null}
      {existing ? <Button kind="danger" label="Eliminar presupuesto" onPress={() => setConfirm(true)} /> : null}
      <ConfirmSheet
        visible={finishing}
        title="¿Finalizar este presupuesto?"
        message="Deja de contar y de avisarte, y queda en «Finalizados» con lo que gastaste. Tus movimientos no cambian."
        confirmLabel="Finalizar"
        onClose={() => setFinishing(false)}
        onConfirm={async () => {
          setFinishing(false);
          await session.services.budgets.finishBudget(session.ctx, existing!.id);
          hapticSuccess();
          toast({ message: 'Presupuesto finalizado' });
          session.refresh();
          goBack();
        }}
      />
      <ConfirmSheet
        visible={confirm}
        title="¿Eliminar presupuesto?"
        message="Se borra también su historial. Tus movimientos no se modifican. Para conservarlo, mejor finalízalo."
        confirmLabel="Eliminar"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          await session.services.budgets.deleteBudget(session.ctx, existing!.id);
          session.refresh();
          goBack();
        }}
      />
    </Screen>
  );
}
