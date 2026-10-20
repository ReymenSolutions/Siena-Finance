import type { BudgetPlanPrefs, BudgetRecommendation, LocalDate } from '@siena/domain';
import { MultiSelect } from '../../ui/select';
import { addDays, DEFAULT_BUDGET_PLAN, diffDays, formatMinor, recommendBudget } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../../data/errors';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { DatePicker } from '../../features/pickers';
import { hapticSuccess, useToast } from '../../ui/feedback';
import { Amount } from '../../ui/money';
import { Banner, Button, Card, Chip, ChipGroup, Divider, Input, LoadFailed, Loading, Row, Screen, SectionTitle, Segmented, Text, Toggle } from '../../ui/primitives';
import { space, usePalette } from '../../ui/theme';

const SAVINGS_PRESETS = [0, 5, 10, 15, 20];
type Period = 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY' | 'CUSTOM';
const PERIODS: { value: Period; label: string }[] = [
  { value: 'WEEKLY', label: 'Semanal' },
  { value: 'BIWEEKLY', label: 'Quincenal' },
  { value: 'MONTHLY', label: 'Mensual' },
  { value: 'CUSTOM', label: 'Personalizado' },
];
const KIND_LABEL = { LOAN: 'Crédito', SUBSCRIPTION: 'Suscripción', RECURRING: 'Recurrente', GOAL: 'Meta de ahorro' } as const;

/**
 * «Recomendar presupuesto»: income − commitments − savings = free to spend,
 * per day, week, quincena and month, with a limit per category. The mode,
 * the savings share and the commitments left out are saved with the account.
 */
export default function RecommendBudget() {
  const session = useReady();
  const toast = useToast();
  const p = usePalette();
  const day = today();
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const [snapshot, settings] = await Promise.all([s.services.finance.snapshot(s.ctx), s.services.settings.getSettings(s.ctx)]);
    return { snapshot, plan: settings.budgetPlan ?? DEFAULT_BUDGET_PLAN };
  }, []);
  const [edited, setPlan] = useState<BudgetPlanPrefs | null>(null);
  const plan = edited ?? data?.plan ?? null;
  const [customPct, setCustomPct] = useState('');
  const [pickedPeriod, setPeriod] = useState<Period | null>(null);
  // «Convertir en recurrente»: the budgets renew by themselves; a custom range repeats with the same length.
  const [recurring, setRecurring] = useState(true);
  const [from, setFrom] = useState<LocalDate>(today());
  const [until, setUntil] = useState<LocalDate>(addDays(today(), 14));
  const [perCategory, setPerCategory] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data || !plan) return <Screen back title="Recomendar presupuesto">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const base = session.workspace.baseCurrency;
  const s = data.snapshot;
  const r = recommendBudget({ accounts: s.accounts, transactions: s.transactions, rules: s.rules, categories: s.categories, fx: s.fx, today: day, plan });
  const catName = (id: string | null) => (id ? s.categories.find((c) => c.id === id)?.name ?? 'Categoría' : 'Sin categoría');
  // How often money comes in decides the default (daily sales → weekly, payroll → quincenal).
  const period: Period = pickedPeriod ?? r.suggestedPeriod;
  const expenseCategories = s.categories.filter((c) => c.parentId === null && c.kind === 'EXPENSE' && c.deletedAt === null);
  const monthLabel = (m: string) => new Date(`${m}T12:00:00`).toLocaleDateString('es-MX', { month: 'short' }).replace('.', '');

  // Every change is saved with the account (it syncs to your other devices).
  const change = (next: Partial<BudgetPlanPrefs>) => {
    const merged: BudgetPlanPrefs = { ...plan, ...next };
    setPlan(merged);
    void session.services.settings.updateSettings(session.ctx, { budgetPlan: { mode: merged.mode, savingsBps: merged.savingsBps, excluded: [...merged.excluded] } }).catch((e: unknown) => setError(errorMessage(e)));
  };
  const toggle = (key: string, on: boolean) => change({ excluded: on ? plan.excluded.filter((k) => k !== key) : [...plan.excluded, key] });
  const pct = plan.savingsBps / 100;

  const customDays = BigInt(Math.max(1, diffDays(from, until) + 1));
  const amountFor = (monthly: bigint) => (period === 'MONTHLY' ? monthly : period === 'BIWEEKLY' ? monthly / 2n : period === 'CUSTOM' ? (monthly * customDays) / 30n : (monthly * 12n) / 52n);
  const periodFields = { period, recurring, ...(period === 'CUSTOM' ? { customStart: from, customEnd: until } : {}) };
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const label = PERIODS.find((x) => x.value === period)!.label.toLowerCase();
      await session.services.budgets.createBudget(session.ctx, { name: `Gasto ${label}`, scope: 'GLOBAL', amount: formatMinor(amountFor(r.freeMinor), base), ...periodFields });
      let made = 1;
      if (perCategory) {
        for (const c of r.categories) {
          if (!c.categoryId || c.suggestedMinor <= 0n) continue;
          await session.services.budgets.createBudget(session.ctx, { name: catName(c.categoryId), scope: 'CATEGORIES', categoryIds: [c.categoryId], amount: formatMinor(amountFor(c.suggestedMinor), base), ...periodFields });
          made++;
        }
      }
      hapticSuccess();
      toast({ message: made === 1 ? 'Presupuesto creado' : `${made} presupuestos creados` });
      session.refresh();
      router.replace('/budget');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title="Recomendar presupuesto" footer={<Button label="Crear presupuesto" busy={busy} disabled={r.freeMinor <= 0n} onPress={() => void create()} />}>
      <Text tone="muted">Con lo que te entra, lo que ya tienes comprometido y lo que quieres ahorrar, esto es lo que puedes gastar.</Text>

      <Segmented
        options={[
          { value: 'FULL', label: 'Completo' },
          { value: 'INCOME_ONLY', label: 'Solo ingresos' },
        ]}
        value={plan.mode}
        onChange={(v) => change({ mode: v as BudgetPlanPrefs['mode'] })}
      />
      <Text variant="caption" tone="faint">
        {plan.mode === 'FULL' ? 'Resta tus créditos, suscripciones y recurrentes (los que dejes encendidos abajo).' : 'Solo reparte tu ingreso entre ahorro y gasto; no resta ningún compromiso.'}
      </Text>

      <Breakdown r={r} base={base} pct={pct} />
      {r.shortfallMinor < 0n ? (
        <Banner tone="negative">
          Tu ingreso no alcanza para tus compromisos y tu ahorro: faltan <Amount minor={-r.shortfallMinor} currency={base} /> al mes. Baja el ahorro o revisa tus compromisos.
        </Banner>
      ) : null}
      {r.incomeSource === 'NONE' ? <Banner tone="warning">No encontramos ingresos. Registra tu nómina como recurrente (Quincenal) o registra tus ingresos para calcularlo.</Banner> : null}
      {r.basis !== 'RECURRING' && r.incomeMonths.length > 0 ? (
        <Card style={{ gap: space.sm }}>
          <Text variant="label">Tus ingresos no son fijos</Text>
          <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
            {r.incomeMonths.map((m) => (
              <Text key={m.month} variant="caption" tone="muted">
                {monthLabel(m.month)}: <Amount minor={m.netMinor} currency={base} variant="caption" tone="muted" />
              </Text>
            ))}
          </Row>
          {r.variableIncome ? <Banner tone="warning">Tus ingresos cambian mucho de un mes a otro. Para que no te falte, te sugerimos planear con tu mes más bajo.</Banner> : null}
          <Text variant="caption" tone="muted">Planear con:</Text>
          <ChipGroup>
            {(
              [
                ['LOWEST', 'Mes más bajo'],
                ['MEDIAN', 'Mes típico'],
                ['AVERAGE', 'Promedio'],
              ] as const
            ).map(([v, label]) => (
              <Chip key={v} label={`${label}${r.variableIncome && v === 'LOWEST' ? ' (recomendado)' : ''}`} selected={r.basis === v} onPress={() => change({ incomeBasis: v })} />
            ))}
          </ChipGroup>
          <Text variant="caption" tone="faint">Registra lo que vendes como ingresos (cada día o cada semana) para que el cálculo mejore.</Text>
        </Card>
      ) : null}

      <SectionTitle title="Puedes gastar" />
      <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
        {[
          ['Al día', r.periods.dailyMinor],
          ['A la semana', r.periods.weeklyMinor],
          ['A la quincena', r.periods.biweeklyMinor],
          ['Al mes', r.periods.monthlyMinor],
        ].map(([label, minor]) => (
          <Card key={label as string} style={{ flexGrow: 1, flexBasis: '45%', gap: 4 }}>
            <Text variant="caption" tone="muted">{label as string}</Text>
            <Amount minor={minor as bigint} currency={base} variant="heading" tone="accent" />
          </Card>
        ))}
      </Row>

      <SectionTitle title="Ahorro" />
      <Card style={{ gap: space.sm }}>
        <Text variant="caption" tone="muted">Qué parte de tu ingreso apartar antes de gastar.</Text>
        {r.variableIncome && plan.savingsBps < r.suggestedSavingsBps ? (
          <Text variant="caption" tone="warning">Como tus ingresos varían, te sugerimos {r.suggestedSavingsBps / 100}%: un colchón para los meses flojos.</Text>
        ) : null}
        <ChipGroup>
          {SAVINGS_PRESETS.map((v) => (
            <Chip key={v} label={`${v}%`} selected={pct === v} onPress={() => (setCustomPct(''), change({ savingsBps: v * 100 }))} />
          ))}
        </ChipGroup>
        <Input
          value={customPct}
          onChangeText={(t) => {
            const clean = t.replace(/[^\d.]/g, '').slice(0, 4);
            setCustomPct(clean);
            const n = Number(clean);
            if (clean && Number.isFinite(n) && n >= 0 && n <= 90) change({ savingsBps: Math.round(n * 100) });
          }}
          placeholder="Otro %"
          keyboardType="decimal-pad"
          accessibilityLabel="Porcentaje de ahorro"
        />
      </Card>

      {r.commitments.length > 0 ? (
        <>
          <SectionTitle title="Compromisos" />
          <Card style={{ gap: space.sm }}>
            <Text variant="caption" tone="muted">
              {plan.mode === 'FULL' ? 'Apaga los que no quieras restar; por ejemplo, un crédito que te descuentan de la nómina (ya viene fuera de tu ingreso).' : 'En «Solo ingresos» no se resta ninguno.'}
            </Text>
            {r.commitments.map((c, i) => (
              <View key={c.key} style={{ gap: 4 }}>
                {i > 0 ? <Divider /> : null}
                <Row style={{ justifyContent: 'space-between' }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text>{c.label}</Text>
                    <Text variant="caption" tone="muted">
                      {KIND_LABEL[c.kind]} · <Amount minor={c.monthlyMinor} currency={base} variant="caption" tone="muted" /> al mes{c.automatic ? ' · se cobra solo' : ''}
                    </Text>
                  </View>
                  <Toggle value={c.included} disabled={plan.mode !== 'FULL'} onValueChange={(v) => toggle(c.key, v)} accessibilityLabel={`Restar ${c.label}`} />
                </Row>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <SectionTitle title="¿Tienes un negocio?" />
      <Card style={{ gap: space.sm }}>
        <Text variant="caption" tone="muted">
          Marca las categorías de lo que compras para tu negocio (insumos, gas, mercancía). Se restan de lo que vendes para calcular tu ganancia y no cuentan como gasto personal.
        </Text>
        <MultiSelect
          label="Categorías del negocio"
          placeholder="Elegir categorías…"
          value={plan.businessCategoryIds}
          onChange={(ids) => change({ businessCategoryIds: ids })}
          options={expenseCategories.map((c) => ({ id: c.id, label: c.name, icon: c.icon }))}
        />
        {r.businessMinor > 0n ? (
          <Text variant="caption" tone="muted">
            Gastos del negocio: <Amount minor={r.businessMinor} currency={base} variant="caption" tone="muted" /> al mes en promedio.
          </Text>
        ) : null}
      </Card>

      <SectionTitle title="Por categoría" />
      {r.monthsOfHistory === 0 || r.categories.length === 0 ? (
        <Text tone="muted">Aún no hay un mes completo de gastos para sugerir límites por categoría. Registra tus gastos y vuelve el próximo mes.</Text>
      ) : (
        <Card style={{ gap: space.sm }}>
          <Text variant="caption" tone="muted">
            Lo que gastas en promedio ({r.monthsOfHistory === 1 ? 'último mes' : `últimos ${r.monthsOfHistory} meses`}) y el límite mensual sugerido.
            {r.variableMinor > r.freeMinor ? ' Tu gasto no cabe: se reparte en proporción.' : ''}
          </Text>
          {r.categories.slice(0, 10).map((c, i) => {
            const over = c.suggestedMinor < c.averageMinor;
            return (
              <View key={c.categoryId ?? 'none'} style={{ gap: 2 }}>
                {i > 0 ? <Divider /> : null}
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={{ flex: 1 }}>{catName(c.categoryId)}</Text>
                  <Amount minor={c.suggestedMinor} currency={base} variant="label" />
                </Row>
                <Text variant="caption" style={{ color: over ? p.warning : p.textMuted }}>
                  Gastas <Amount minor={c.averageMinor} currency={base} variant="caption" style={{ color: over ? p.warning : p.textMuted }} /> al mes{over ? ' · recórtalo' : ''}
                </Text>
              </View>
            );
          })}
        </Card>
      )}

      <SectionTitle title="Crear" />
      <Card style={{ gap: space.sm }}>
        <Text variant="caption" tone="muted">Crea un presupuesto global con lo que puedes gastar, con alertas al 50, 75, 90 y 100%.</Text>
        <ChipGroup>
          {PERIODS.map((x) => <Chip key={x.value} label={`${x.label}${x.value === r.suggestedPeriod ? ' (sugerido)' : ''}`} selected={period === x.value} onPress={() => setPeriod(x.value)} />)}
        </ChipGroup>
        {period === 'CUSTOM' ? (
          <>
            <Text variant="caption" tone="muted">Desde</Text>
            <DatePicker value={from} onChange={setFrom} today={today()} />
            <Text variant="caption" tone="muted">Hasta ({Math.max(1, diffDays(from, until) + 1)} días)</Text>
            <DatePicker value={until} onChange={setUntil} today={today()} />
          </>
        ) : null}
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>Convertir en recurrente: se renuevan solos cada periodo, sin crearlos otra vez</Text>
          <Toggle value={recurring} onValueChange={setRecurring} accessibilityLabel="Convertir en recurrente" />
        </Row>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>También uno por categoría</Text>
          <Toggle value={perCategory} disabled={r.categories.length === 0} onValueChange={setPerCategory} accessibilityLabel="Crear también presupuestos por categoría" />
        </Row>
        <Text variant="label">
          {PERIODS.find((x) => x.value === period)!.label}: <Amount minor={amountFor(r.freeMinor)} currency={base} variant="label" />
        </Text>
      </Card>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Text variant="caption" tone="faint">Es una sugerencia con base en tus registros, no asesoría financiera. Ajusta cualquier cifra después en cada presupuesto.</Text>
    </Screen>
  );
}

function Breakdown({ r, base, pct }: { r: BudgetRecommendation; base: string; pct: number }) {
  const line = (label: string, minor: bigint, sign: '' | '−' | '=', strong = false) => (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant={strong ? 'label' : 'body'} tone={strong ? 'default' : 'muted'}>{sign ? `${sign} ` : ''}{label}</Text>
      <Amount minor={minor} currency={base} variant={strong ? 'heading' : 'body'} tone={strong ? 'accent' : 'default'} />
    </Row>
  );
  return (
    <Card style={{ gap: space.sm }}>
      {r.businessMinor > 0n ? line(r.incomeSource === 'RECURRING' ? 'Ingreso al mes' : 'Ventas del mes', r.grossIncomeMinor, '') : line('Ingreso al mes', r.incomeMinor, '')}
      {r.businessMinor > 0n ? line('Gastos del negocio', r.businessMinor, '−') : null}
      {r.plan.mode === 'FULL' ? line('Compromisos', r.commitmentsMinor, '−') : null}
      {line(`Ahorro (${pct}%)`, r.savingsMinor, '−')}
      <Divider />
      {line('Libre para gastar', r.freeMinor, '=', true)}
    </Card>
  );
}
