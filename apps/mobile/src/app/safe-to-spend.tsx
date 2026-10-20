import { View } from 'react-native';
import { formatDay, formatShortDate } from '../data/format';
import { useData, useReady } from '../data/session';
import { today } from '../features/lookups';
import { Amount } from '../ui/money';
import { Card, Divider, LoadFailed, Loading, Row, Screen, Text } from '../ui/primitives';

function Line({ label, minor, currency, sub, strong }: { label: string; minor: bigint; currency: string; sub?: string; strong?: boolean }) {
  return (
    <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
      <View style={{ flex: 1 }}>
        <Text variant={strong ? 'heading' : 'body'}>{label}</Text>
        {sub ? <Text variant="caption" tone="muted">{sub}</Text> : null}
      </View>
      <Amount minor={minor} currency={currency} variant={strong ? 'heading' : 'body'} signed={minor < 0n} />
    </Row>
  );
}

/** "¿Cómo se calculó?" — every number is justified (spec §11, §12). */
export default function SafeToSpendExplained() {
  const session = useReady();
  const day = today();
  const { data, error: dataError, reload: reloadData } = useData((s) => s.services.finance.overview(s.ctx, day), [day]);
  if (!data) return <Screen back title="Seguro para gastar">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const s = data.safeToSpend;
  const base = session.workspace.baseCurrency;
  return (
    <Screen back title="Seguro para gastar">
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          {[
            ['Hoy', s.todayMinor],
            ['Semana', s.weekMinor],
            ['Quincena', s.fortnightMinor],
            ['Mes', s.monthMinor],
          ].map(([l, v]) => (
            <View key={l as string}>
              <Text variant="caption" tone="muted">{l as string}</Text>
              <Amount minor={v as bigint} currency={base} variant="heading" tone={l === 'Hoy' ? 'accent' : 'default'} />
            </View>
          ))}
        </Row>
      </Card>
      <Card>
        <Text variant="label" tone="muted">¿Cómo se calculó?</Text>
        <Line currency={base} label="Saldo líquido" minor={s.liquidCashMinor} sub="Efectivo, débito, bancos y wallets marcados como líquidos" />
        <Line currency={base} label="Pagos próximos" minor={-s.upcomingPaymentsMinor} sub={`Recurrentes pendientes hasta el ${formatShortDate(s.periodEnd)}`} />
        {s.paymentLines.map((l) => (
          <Text key={`${l.label}${l.date}`} variant="caption" tone="muted">
            · {l.label} ({formatDay(l.date!, day)}): <Amount minor={l.amountMinor} currency={base} variant="caption" tone="muted" />
          </Text>
        ))}
        <Line currency={base} label="Ahorro programado" minor={-s.scheduledSavingsMinor} sub="Transferencias recurrentes a ahorro o inversión" />
        <Line currency={base} label="Tarjetas por pagar" minor={-s.creditCardDebtMinor} sub="Saldo utilizado de tus tarjetas de crédito" />
        <Line currency={base} label="Reserva protegida" minor={-s.protectedReserveMinor} sub="Ajustable en Configuración" />
        <Divider />
        <Line currency={base} label="Capacidad de efectivo" minor={s.cashCapacityMinor} strong />
        {s.budgetCapacityMinor !== null ? <Line currency={base} label={`Restante del presupuesto «${s.budgetName}»`} minor={s.budgetCapacityMinor} sub="Se usa el menor de los dos" /> : null}
        <Divider />
        <Line currency={base} label="Disponible este mes" minor={s.monthMinor} strong />
        <Text variant="caption" tone="muted">
          Hoy = disponible del mes ÷ {s.daysLeftInMonth} días restantes. No se suman ingresos futuros ni el valor de tus inversiones.
        </Text>
        {s.unconvertedCount > 0 ? <Text variant="caption" tone="warning">{s.unconvertedCount} compromiso(s) en otra moneda sin tipo de cambio no se incluyeron.</Text> : null}
      </Card>
      <Card>
        <Text variant="label" tone="muted">Contexto</Text>
        <Line currency={base} label="Patrimonio" minor={data.netWorth.netWorthMinor} />
        <Line currency={base} label="Liquidez" minor={data.liquidMinor} />
        <Text variant="caption" tone="muted">Tu patrimonio incluye inversiones y ahorro, que no son dinero para el gasto diario.</Text>
      </Card>
    </Screen>
  );
}
