import { NET_WORTH_GROUP_LABELS } from '@siena/domain';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { formatDay, formatPercent, formatRelative, greeting } from '../../data/format';
import type { PrivacyLevel } from '../../data/prefs';
import { useData, useReady } from '../../data/session';
import { daysSince } from '../../features/backup';
import { buildLookups, today } from '../../features/lookups';
import { BudgetCard, TransactionRow } from '../../features/rows';
import { Icon } from '../../ui/Icon';
import { Amount } from '../../ui/money';
import { Banner, Card, Divider, EmptyState, IconButton, ListItem, Loading, Row, Screen, SectionTitle, Text } from '../../ui/primitives';
import { radius, space, usePalette } from '../../ui/theme';

const NEXT_PRIVACY: Record<PrivacyLevel, PrivacyLevel> = { normal: 'amounts', amounts: 'full', full: 'normal' };

function QuickAction({ label, glyph, href, icon }: { label: string; glyph?: string; href: string; icon?: 'bolt' }) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push(href as never)}
      style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 6, paddingVertical: space.md, borderRadius: radius.md, backgroundColor: p.surface, borderWidth: 1, borderColor: p.border, opacity: pressed ? 0.75 : 1 })}
    >
      {icon ? <Icon name={icon} size={22} color={p.highlight} /> : <Text variant="heading" tone="accent">{glyph}</Text>}
      <Text variant="caption">{label}</Text>
    </Pressable>
  );
}

export default function Home() {
  const session = useReady();
  const p = usePalette();
  const day = today();
  const { data, error } = useData(async (s) => {
    const [overview, snapshot] = await Promise.all([s.services.finance.overview(s.ctx, day), s.services.finance.snapshot(s.ctx)]);
    return { overview, lookups: buildLookups(snapshot) };
  }, [day]);
  const base = session.workspace.baseCurrency;
  const privacy = session.prefs.privacy;

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between', paddingTop: space.sm }}>
        <View>
          <Text variant="caption" tone="muted">{greeting(new Date())}</Text>
          <Text variant="title">{session.user?.displayName ?? 'Siena'}</Text>
        </View>
        <Row gap={0}>
          <IconButton
            icon={privacy === 'normal' ? 'eye' : 'eyeOff'}
            label={`Privacidad: ${privacy === 'normal' ? 'normal' : privacy === 'amounts' ? 'montos ocultos' : 'completa'}. Cambiar`}
            onPress={() => session.setPref('privacy', NEXT_PRIVACY[privacy])}
          />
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
          <Card onPress={() => router.push('/accounts')} accessibilityLabel="Patrimonio">
            <Text variant="label" tone="muted">Patrimonio</Text>
            <Amount minor={data.overview.netWorth.netWorthMinor} currency={base} variant="display" />
            <Row style={{ flexWrap: 'wrap' }} gap={space.md}>
              {(['LIQUIDITY', 'SAVINGS', 'INVESTMENTS', 'DEBT'] as const)
                .filter((g) => data.overview.netWorth.groups[g] !== 0n)
                .map((g) => (
                  <Text key={g} variant="caption" tone="muted">
                    {NET_WORTH_GROUP_LABELS[g]} <Amount minor={data.overview.netWorth.groups[g]} currency={base} variant="caption" tone="muted" />
                  </Text>
                ))}
            </Row>
            {data.overview.netWorth.unconverted.length > 0 ? (
              <Text variant="caption" tone="warning">
                {data.overview.netWorth.unconverted.length} cuenta(s) sin tipo de cambio no se incluyen. Agrégalo en Configuración.
              </Text>
            ) : null}
          </Card>

          <Row gap={space.md} style={{ alignItems: 'stretch' }}>
            <Card style={{ flex: 1 }}>
              <Text variant="label" tone="muted">Liquidez</Text>
              <Amount minor={data.overview.liquidMinor} currency={base} variant="heading" />
              <Text variant="caption" tone="faint">Dinero de uso diario</Text>
            </Card>
            <Card style={{ flex: 1 }} onPress={() => router.push('/safe-to-spend')} accessibilityLabel="Disponible para gastar hoy. Ver cálculo">
              <Text variant="label" tone="muted">Disponible hoy</Text>
              <Amount minor={data.overview.safeToSpend.todayMinor} currency={base} variant="heading" tone="accent" />
              <Text variant="caption" tone="accent">¿Cómo se calculó?</Text>
            </Card>
          </Row>

          <Card onPress={() => router.push('/safe-to-spend')} accessibilityLabel="Disponible para gastar">
            <Text variant="label" tone="muted">Disponible para gastar</Text>
            <Row style={{ justifyContent: 'space-between' }}>
              {[
                ['Hoy', data.overview.safeToSpend.todayMinor],
                ['Esta semana', data.overview.safeToSpend.weekMinor],
                ['Este mes', data.overview.safeToSpend.monthMinor],
              ].map(([label, value]) => (
                <View key={label as string} style={{ gap: 2 }}>
                  <Text variant="caption" tone="muted">{label as string}</Text>
                  <Amount minor={value as bigint} currency={base} variant="heading" />
                </View>
              ))}
            </Row>
          </Card>

          {data.overview.recent.length > 0 && (daysSince(session.prefs.lastBackupAt) ?? Infinity) > 30 ? (
            <Card onPress={() => router.push('/backup')} accessibilityLabel="Hacer una copia de seguridad">
              <Text variant="label" tone="warning">
                {session.prefs.lastBackupAt ? `Tu último backup fue hace ${daysSince(session.prefs.lastBackupAt)} días.` : 'Aún no tienes copia de seguridad.'}
              </Text>
              <Text variant="caption" tone="muted">Tus datos viven solo en este dispositivo. Toca para exportar un backup.</Text>
            </Card>
          ) : null}

          <Row gap={space.sm}>
            <QuickAction label="Gasto" glyph="−" href="/expense/new" />
            <QuickAction label="Ingreso" glyph="+" href="/income/new" />
            <QuickAction label="Acción" glyph="▲" href="/investment/buy" />
            <QuickAction label="Rápido" icon="bolt" href="/quick" />
          </Row>

          <Card onPress={() => router.push('/stats')} accessibilityLabel="Resumen del mes">
            <Text variant="label" tone="muted">Este mes</Text>
            <Row style={{ justifyContent: 'space-between' }}>
              <View>
                <Text variant="caption" tone="muted">Ingresos</Text>
                <Amount minor={data.overview.month.incomeMinor} currency={base} signed variant="heading" tone="positive" />
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text variant="caption" tone="muted">Gastos</Text>
                <Amount minor={-data.overview.month.expenseMinor} currency={base} signed variant="heading" />
              </View>
            </Row>
            {data.overview.month.expenseChangeRatio !== null ? (
              <Text variant="caption" tone="muted">
                Tus gastos van {formatPercent(data.overview.month.expenseChangeRatio)} respecto al mes pasado completo.
              </Text>
            ) : null}
          </Card>

          {data.overview.investments.portfolios.length > 0 ? (
            <Card onPress={() => router.push('/investments')} accessibilityLabel="Inversiones">
              <Text variant="label" tone="muted">Inversiones</Text>
              {data.overview.investments.portfolios.map((pf) => (
                <Row key={pf.currency} style={{ justifyContent: 'space-between' }}>
                  <Amount minor={pf.marketValueMinor + pf.cashMinor} currency={pf.currency} variant="heading" />
                  <Text variant="label" tone={pf.unrealizedGainMinor < 0n ? 'negative' : 'positive'}>
                    {privacy === 'normal' ? `${formatPercent(pf.unrealizedRatio)} no realizado` : '****'}
                  </Text>
                </Row>
              ))}
            </Card>
          ) : null}

          {data.overview.budgets.length > 0 ? (
            <>
              <SectionTitle title="Presupuestos" action={{ label: 'Ver todos', onPress: () => router.push('/budget') }} />
              {data.overview.budgets.slice(0, 3).map((u) => (
                <BudgetCard key={u.budget.id} usage={u} baseCurrency={base} compact />
              ))}
            </>
          ) : null}

          {data.overview.upcoming.length > 0 ? (
            <>
              <SectionTitle title="Próximos pagos" action={{ label: 'Recurrentes', onPress: () => router.push('/recurring') }} />
              <Card>
                {data.overview.upcoming.slice(0, 5).map((o, i) => (
                  <View key={`${o.rule.id}${o.date}`}>
                    {i > 0 ? <Divider /> : null}
                    <ListItem
                      title={o.rule.name}
                      subtitle={o.overdue ? `Pendiente desde ${formatDay(o.date, day)}` : formatRelative(o.date, day)}
                      onPress={() => router.push(`/recurring/${o.rule.id}`)}
                      right={<Amount minor={o.rule.type === 'INCOME' ? o.rule.amountMinor : -o.rule.amountMinor} currency={o.rule.currency} signed={o.rule.type !== 'TRANSFER'} tone={o.overdue ? 'warning' : 'default'} />}
                    />
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          <SectionTitle title="Movimientos recientes" action={{ label: 'Ver todos', onPress: () => router.push('/movements') }} />
          {data.overview.recent.length === 0 ? (
            <EmptyState title="Todavía no tienes movimientos." action={{ label: 'Registrar mi primer gasto', onPress: () => router.push('/expense/new') }} />
          ) : (
            <Card>
              {data.overview.recent.map((tx, i) => (
                <View key={tx.id}>
                  {i > 0 ? <Divider /> : null}
                  <TransactionRow tx={tx} lookups={data.lookups} today={day} />
                </View>
              ))}
            </Card>
          )}
          <Row style={{ justifyContent: 'center' }}>
            <Icon name="lock" size={14} color={p.textFaint} />
            <Text variant="caption" tone="faint">Datos guardados solo en este dispositivo</Text>
          </Row>
        </>
      )}
    </Screen>
  );
}
