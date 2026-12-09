import type { AccountValuation } from '@siena/domain';
import type { PeriodGranularity } from '@siena/domain';
import { ACCOUNT_TYPE_LABELS, periodMovements, periodRange, summarizeGoals, summarizeLoans, summarizeReceivables } from '@siena/domain';
import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { formatRelative, formatShortDate, greeting } from '../../data/format';
import { Sheet } from '../../ui/feedback';
import { DatePicker, OptionalDatePicker } from '../../features/pickers';
import { useIsAdmin } from '../../features/shortcuts-relay';
import type { PrivacyLevel } from '../../data/prefs';
import { useData, useReady } from '../../data/session';
import { daysSince } from '../../features/backup';
import { buildLookups, today } from '../../features/lookups';
import { BalanceCard, PeriodSelector, SafeToSpendCard } from '../../features/home-summary';
import type { BreakdownKind } from '../../features/period-breakdown';
import { PeriodBreakdownSheet } from '../../features/period-breakdown';
import { useMarketAutoRefresh } from '../../features/market';
import { NotificationBell } from '../../features/notifications';
import { TourTarget, useTour } from '../../features/tour';
import { TransactionRow } from '../../features/rows';
import type { IconName } from '../../ui/Icon';
import { Icon } from '../../ui/Icon';
import { SienaAgentLauncher } from '../../ui/SienaAgentLauncher';
import { Amount } from '../../ui/money';
import { Banner, Button, Card, Divider, EmptyState, IconButton, ListItem, Loading, Row, Screen, Segmented, SectionTitle, Text } from '../../ui/primitives';
import { kv } from '../../data/kv';
import { space, usePalette } from '../../ui/theme';

const NEXT_PRIVACY: Record<PrivacyLevel, PrivacyLevel> = { normal: 'amounts', amounts: 'full', full: 'normal' };

const PERIOD_KEY = 'siena.home.period';
const START_KEY = 'siena.home.periodStart';
const END_KEY = 'siena.home.periodEnd';
const readStart = (): string | null => {
  try {
    return kv.getItemSync(START_KEY);
  } catch {
    return null;
  }
};
const readGranularity = (): PeriodGranularity => {
  try {
    const v = kv.getItemSync(PERIOD_KEY);
    return v === 'CUSTOM' ? v : 'MONTH';
  } catch {
    return 'MONTH';
  }
};

type AttentionItem = { key: string; tone: 'warning' | 'negative'; icon: IconName; title: string; subtitle: string; href: string };

/** Only what needs you now; nothing when all is fine. */
function Attention({ items }: { items: readonly AttentionItem[] }) {
  const p = usePalette();
  if (items.length === 0) return null;
  return (
    <Card>
      {items.map((it, i) => (
        <View key={it.key}>
          {i > 0 ? <Divider /> : null}
          <ListItem
            title={it.title}
            subtitle={it.subtitle}
            onPress={() => router.push(it.href as never)}
            leading={<Icon name={it.icon} size={18} color={it.tone === 'negative' ? p.negative : p.warning} />}
          />
        </View>
      ))}
    </Card>
  );
}

/** The accounts with their balances, a tap from Inicio: the biggest everyday ones, and «Ver todas» for the rest. */
function MyAccounts({ valuations, hideNames }: { valuations: readonly AccountValuation[]; hideNames: boolean }) {
  const everyday = valuations.filter((v) => v.account.purpose === null);
  const shown = [...everyday].sort((a, b) => Number((b.baseTotalMinor ?? b.totalMinor) - (a.baseTotalMinor ?? a.totalMinor))).slice(0, 4);
  return (
    <View style={{ gap: space.sm }}>
      <SectionTitle title="Mis cuentas" action={{ label: everyday.length > shown.length ? `Ver todas (${valuations.length})` : 'Ver todas', onPress: () => router.push('/accounts') }} />
      <Card>
        {shown.map((v, i) => (
          <View key={v.account.id}>
            {i > 0 ? <Divider /> : null}
            <ListItem
              title={hideNames ? ACCOUNT_TYPE_LABELS[v.account.type] : v.account.name}
              subtitle={`${ACCOUNT_TYPE_LABELS[v.account.type]}${v.account.last4 && !hideNames ? ` ·${v.account.last4}` : ''} · ${v.account.currency}`}
              onPress={() => router.push(`/accounts/${v.account.id}` as never)}
              right={<Amount minor={v.totalMinor} currency={v.account.currency} variant="label" />}
            />
          </View>
        ))}
        {shown.length === 0 ? <ListItem title="Ver todas mis cuentas" subtitle="Deudas, metas y lo que te deben" onPress={() => router.push('/accounts')} /> : null}
      </Card>
    </View>
  );
}

export default function Home() {
  const session = useReady();
  const day = today();
  // Balance, ingresos and gastos by month or by fortnight (this device's choice); `anchor` is any day of the period shown.
  const [granularity, setGranularity] = useState<PeriodGranularity>(readGranularity);
  const [anchor, setAnchor] = useState(day);
  const chooseGranularity = (g: PeriodGranularity) => {
    setGranularity(g);
    if (g === 'CUSTOM' && !readStart()) setPicking(true);
    try {
      kv.setItemSync(PERIOD_KEY, g);
    } catch {
      // A preference only.
    }
  };
  // «Desde una fecha» (e.g. the payday): from that day up to today.
  const [customStart, setCustomStart] = useState<string>(() => readStart() ?? day);
  const [picking, setPicking] = useState(false);
  const chooseStart = (d: string) => {
    setCustomStart(d);
    try {
      kv.setItemSync(START_KEY, d);
    } catch {
      // A preference only.
    }
  };
  // «Hasta» is optional: empty means up to today.
  const [customEnd, setCustomEnd] = useState<string | null>(() => {
    try {
      return kv.getItemSync(END_KEY) || null;
    } catch {
      return null;
    }
  });
  const chooseEnd = (d: string | null) => {
    setCustomEnd(d);
    try {
      kv.setItemSync(END_KEY, d ?? '');
    } catch {
      // A preference only.
    }
  };
  const [breakdown, setBreakdown] = useState<BreakdownKind | null>(null);
  const month = granularity === 'CUSTOM' ? customStart : periodRange(granularity, anchor).start;
  useMarketAutoRefresh();
  const { data, error } = useData(async (s) => {
    const [overview, period, snapshot, pending] = await Promise.all([
      s.services.finance.overview(s.ctx, day),
      s.services.finance.periodOverview(s.ctx, month, day, granularity, granularity === 'CUSTOM' ? customEnd : null),
      s.services.finance.snapshot(s.ctx),
      s.services.imports.pendingReviews(s.ctx),
    ]);
    const lastIncome = snapshot.transactions.filter((t) => t.deletedAt === null && t.type === 'INCOME' && t.occurredOn <= day).map((t) => t.occurredOn).sort().at(-1) ?? null;
    return {
      overview,
      period,
      incomeMovements: periodMovements('income', snapshot.transactions, snapshot.accounts, period.range),
      expenseMovements: periodMovements('expense', snapshot.transactions, snapshot.accounts, period.range),
      lastIncome,
      lookups: buildLookups(snapshot),
      pending,
      receivables: summarizeReceivables(snapshot.accounts, snapshot.transactions, snapshot.fx, day).filter((r) => !r.settled),
      loans: summarizeLoans(snapshot.accounts, snapshot.transactions, snapshot.fx, day).filter((l) => !l.paidOff),
      goals: summarizeGoals(snapshot.accounts, snapshot.transactions, day).filter((g) => !g.reached),
    };
  }, [day, month, granularity, customEnd]);
  const isAdmin = useIsAdmin();
  // First time after creating the account: the guided tour of this screen.
  const tour = useTour();
  const ready = !!data;
  useEffect(() => {
    if (ready) tour?.startIfPending();
  }, [ready, tour]);
  const base = session.workspace.baseCurrency;
  const privacy = session.prefs.privacy;
  const exceeded = data ? data.overview.budgets.filter((u) => u.remainingMinor < 0n) : [];
  const overdue = data ? data.overview.upcoming.filter((o) => o.overdue) : [];
  const needsBackup = !!data && data.overview.recent.length > 0 && (daysSince(session.prefs.lastBackupAt) ?? Infinity) > 30;
  const topBudgetRatio = data ? Math.max(0, ...data.overview.budgets.map((u) => u.usedRatio)) : 0;

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between', paddingTop: space.sm }}>
        <Row gap={space.md} style={{ flex: 1 }}>
          <SienaAgentLauncher />
          <View style={{ flex: 1 }}>
            <Text variant="caption" tone="muted">{greeting(new Date())}</Text>
            {/* The server's administrators see their name in the theme's accent: in light, the green of amounts like Seguro para gastar; in dark, the accent lime. */}
            <Text variant="title" numberOfLines={1} tone={isAdmin ? 'accent' : 'default'}>{session.user?.displayName ?? 'Siena'}</Text>
            {session.workspace.kind === 'SHARED' ? (
              <Pressable onPress={() => router.push('/spaces')} accessibilityRole="button" accessibilityLabel={`Espacio compartido ${session.workspace.name}. Cambiar de espacio`} hitSlop={8}>
                <Text variant="caption" tone="accent" numberOfLines={1}>{session.workspace.name} · {session.ctx.role === 'VIEWER' ? 'solo lectura' : 'compartido'} ›</Text>
              </Pressable>
            ) : null}
          </View>
        </Row>
        <Row gap={0}>
          <TourTarget id="bell">
            <NotificationBell />
          </TourTarget>
          <TourTarget id="privacy">
            <IconButton
              icon={privacy === 'normal' ? 'eye' : 'eyeOff'}
              label={`Privacidad: ${privacy === 'normal' ? 'normal' : privacy === 'amounts' ? 'montos ocultos' : 'completa'}. Cambiar`}
              onPress={() => session.setPref('privacy', NEXT_PRIVACY[privacy])}
            />
          </TourTarget>
          <IconButton icon="gear" label="Configuración" onPress={() => router.push('/settings')} />
        </Row>
      </Row>

      {error ? <Banner tone="negative">No pudimos calcular tu resumen. Tus datos no se modificaron.</Banner> : null}
      {!data ? (
        <Loading />
      ) : !data.overview.hasAccounts ? (
        <EmptyState
          title="Agrega tu primera cuenta"
          message="Efectivo, débito, tarjeta o broker. Con una cuenta ya puedes registrar movimientos."
          action={{ label: 'Agregar cuenta', onPress: () => router.push('/accounts/new') }}
        />
      ) : (
        <>
          <Segmented<PeriodGranularity>
            value={granularity}
            onChange={chooseGranularity}
            options={[
              { value: 'MONTH', label: 'Mes' },
              { value: 'CUSTOM', label: 'Personalizado' },
            ]}
          />
          {granularity === 'CUSTOM' ? (
            <Row style={{ justifyContent: 'center' }} gap={space.sm}>
              <Text variant="label">{`DESDE EL ${formatShortDate(customStart as never).toUpperCase()} · ${customEnd ? `HASTA EL ${formatShortDate(customEnd as never).toUpperCase()}` : 'HASTA HOY'}`}</Text>
              <Pressable accessibilityRole="button" onPress={() => setPicking(true)} hitSlop={8}>
                <Text variant="caption" tone="accent">Cambiar</Text>
              </Pressable>
            </Row>
          ) : (
            <PeriodSelector anchor={month} granularity={granularity} onChange={setAnchor} earliest={data.period.earliestMonth} latest={data.period.latestMonth} />
          )}
          <Sheet visible={picking} onClose={() => setPicking(false)} title="¿Desde qué día?">
            <Text tone="muted">Por ejemplo, el día que te depositaron la quincena: Inicio cuenta ingresos y gastos desde ahí.</Text>
            <Text variant="label" tone="muted">Desde</Text>
            <DatePicker
              value={customStart as never}
              onChange={chooseStart}
              today={day}
              presets={data.lastIncome ? [{ label: `Último ingreso · ${formatShortDate(data.lastIncome)}`, date: data.lastIncome }] : []}
            />
            <Text variant="label" tone="muted">Hasta (opcional)</Text>
            <OptionalDatePicker value={customEnd as never} onChange={(d) => chooseEnd(d)} today={day} emptyLabel="Hoy" />
            <Button label="Listo" onPress={() => setPicking(false)} />
          </Sheet>
          <TourTarget id="balance">
            <BalanceCard o={data.period} onBreakdown={setBreakdown} />
          </TourTarget>
          <PeriodBreakdownSheet
            kind={breakdown}
            onClose={() => setBreakdown(null)}
            movements={breakdown === 'income' ? data.incomeMovements : data.expenseMovements}
            totalMinor={breakdown === 'income' ? data.period.incomeMinor : data.period.expenseMinor}
            currency={base}
            lookups={data.lookups}
            rangeLabel={`${formatShortDate(data.period.range.start)} – ${formatShortDate(data.period.range.end)}`}
            hideNames={session.prefs.privacy === 'full'}
          />
          <TourTarget id="safe">
            <SafeToSpendCard o={data.period} />
          </TourTarget>
          <MyAccounts valuations={data.overview.netWorth.accounts} hideNames={session.prefs.privacy === 'full'} />
          {data.overview.investments.portfolios.length > 0 ? <InvestmentsCard inv={data.overview.investments} total={data.overview.netWorth.groups.INVESTMENTS} base={base} /> : null}

          <Attention
            items={[
              ...(data.pending.length > 0
                ? [{ key: 'review', tone: 'warning' as const, icon: 'wallet' as const, title: `${data.pending.length} ${data.pending.length === 1 ? 'compra por revisar' : 'compras por revisar'}`, subtitle: data.pending[0]!.transaction.merchantName ?? 'Apple Pay', href: `/review/${data.pending[0]!.transaction.id}` }]
                : []),
              ...exceeded.map((u) => ({ key: `b${u.budget.id}`, tone: 'negative' as const, icon: 'alert' as const, title: `Presupuesto «${u.budget.name}» excedido`, subtitle: 'Toca para ver el detalle', href: `/budget/${u.budget.id}` })),
              ...(overdue.length > 0
                ? [{ key: 'overdue', tone: 'warning' as const, icon: 'repeat' as const, title: `${overdue.length} ${overdue.length === 1 ? 'pago vencido' : 'pagos vencidos'}`, subtitle: overdue[0]!.rule.name, href: '/recurring' }]
                : []),
              ...(needsBackup
                ? [{ key: 'backup', tone: 'warning' as const, icon: 'download' as const, title: session.prefs.lastBackupAt ? `Último backup hace ${daysSince(session.prefs.lastBackupAt)} días` : 'Aún no tienes copia de seguridad', subtitle: 'Tus datos viven solo en este dispositivo', href: '/backup' }]
                : []),
            ].slice(0, 3)}
          />

          <SectionTitle title="Últimos movimientos" action={{ label: 'Ver todos', onPress: () => router.push('/movements') }} />
          {data.overview.recent.length === 0 ? (
            <EmptyState title="Todavía no tienes movimientos." action={{ label: 'Registrar mi primer gasto', onPress: () => router.push('/gasto-rapido') }} />
          ) : (
            <Card>
              {data.overview.recent.slice(0, 3).map((tx, i) => (
                <View key={tx.id}>
                  {i > 0 ? <Divider /> : null}
                  <TransactionRow tx={tx} lookups={data.lookups} today={day} />
                </View>
              ))}
            </Card>
          )}

          <SectionTitle title="Tu dinero" />
          <Card>
            <ListItem
              title="Patrimonio neto"
              subtitle="Activos − pasivos"
              onPress={() => router.push('/accounts')}
              right={<Amount minor={data.overview.netWorth.netWorthMinor} currency={base} variant="label" />}
            />
            {data.overview.investments.portfolios.length > 0 ? (
              <>
                <Divider />
                <ListItem
                  title="Inversiones"
                  subtitle={data.overview.investments.portfolios.map((pf) => pf.currency).join(' · ')}
                  onPress={() => router.push('/investments')}
                  // Holdings + broker cash in base currency: the same figure net worth uses.
                  right={<Amount minor={data.overview.netWorth.groups.INVESTMENTS} currency={base} variant="label" />}
                />
              </>
            ) : null}
            {data.overview.budgets.length > 0 ? (
              <>
                <Divider />
                <ListItem
                  title="Presupuestos"
                  subtitle={`${data.overview.budgets.length} ${data.overview.budgets.length === 1 ? 'activo' : 'activos'}${exceeded.length > 0 ? ` · ${exceeded.length} excedido${exceeded.length === 1 ? '' : 's'}` : ''}`}
                  onPress={() => router.push('/budget')}
                  right={<Text variant="label" tone={exceeded.length > 0 ? 'negative' : 'muted'}>{Math.round(topBudgetRatio * 100)}%</Text>}
                />
              </>
            ) : null}
            {data.overview.upcoming.length > 0 ? (
              <>
                <Divider />
                <ListItem
                  title="Próximos pagos"
                  subtitle={`${data.overview.upcoming[0]!.rule.name} ${formatRelative(data.overview.upcoming[0]!.date, day)}`}
                  onPress={() => router.push('/recurring')}
                  right={<Text variant="label" tone="muted">{data.overview.upcoming.length}</Text>}
                />
              </>
            ) : null}
            {data.receivables.some((r) => !r.settled) ? (
              <>
                <Divider />
                <ListItem
                  title="Me deben"
                  subtitle={`${data.receivables.filter((r) => !r.settled).length} ${data.receivables.filter((r) => !r.settled).length === 1 ? 'persona' : 'personas'}${data.receivables.some((r) => r.overdue) ? ' · con fecha vencida' : ''}`}
                  onPress={() => router.push('/debts')}
                  right={<Amount minor={data.receivables.reduce((sum, r) => sum + (r.baseOwedMinor ?? 0n), 0n)} currency={base} variant="label" tone="positive" />}
                />
              </>
            ) : null}
            {data.loans.length > 0 ? (
              <>
                <Divider />
                <ListItem
                  title="Debo"
                  subtitle={data.loans[0]!.nextPaymentOn ? `Próximo pago ${formatRelative(data.loans[0]!.nextPaymentOn, day)}` : `${data.loans.length} ${data.loans.length === 1 ? 'deuda' : 'deudas'}`}
                  onPress={() => router.push({ pathname: '/debts', params: { tab: 'owe' } } as never)}
                  right={<Amount minor={data.loans.reduce((sum, l) => sum + (l.baseOwedMinor ?? 0n), 0n)} currency={base} variant="label" />}
                />
              </>
            ) : null}
            {data.goals.length > 0 ? (
              <>
                <Divider />
                <ListItem
                  title="Metas"
                  subtitle={`${data.goals.length} en curso · ${data.goals[0]!.account.name}${data.goals[0]!.progress !== null ? ` ${Math.round(data.goals[0]!.progress * 100)}%` : ''}`}
                  onPress={() => router.push('/goals')}
                />
              </>
            ) : null}
            <Divider />
            <ListItem title="Calendario" subtitle="Pagos, cortes y fechas del mes" onPress={() => router.push('/calendar')} />
            <Divider />
            <ListItem title="Estadísticas y gráficas" subtitle="Balance futuro, tendencia, ingresos vs gastos" onPress={() => router.push('/stats')} />
          </Card>
        </>
      )}
    </Screen>
  );
}

/** Portfolio at a glance, right under the day-to-day figures: value and gain, one tap to the detail. */
function InvestmentsCard({ inv, total, base }: { inv: { unrealizedBaseMinor: bigint | null; costBasisBaseMinor: bigint | null }; total: bigint; base: string }) {
  const gain = inv.unrealizedBaseMinor;
  const pct = gain !== null && inv.costBasisBaseMinor && inv.costBasisBaseMinor > 0n ? (Number(gain) / Number(inv.costBasisBaseMinor)) * 100 : null;
  return (
    <Card>
      <ListItem
        title="Inversiones"
        subtitle={gain === null ? 'Portafolio y efectivo en broker' : `${gain >= 0n ? 'Ganancia' : 'Pérdida'} sin realizar${pct !== null ? ` · ${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%` : ''}`}
        onPress={() => router.push('/investments')}
        right={
          <View style={{ alignItems: 'flex-end' }}>
            <Amount minor={total} currency={base} variant="label" />
            {gain !== null ? <Amount minor={gain} currency={base} variant="caption" tone={gain >= 0n ? 'positive' : 'negative'} signed /> : null}
          </View>
        }
      />
    </Card>
  );
}
