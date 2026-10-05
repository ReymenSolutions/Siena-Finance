import { useState } from "react";
import { Pressable, View } from "react-native";
import { errorMessage } from "../data/errors";
import {
  formatDayMonth,
  formatMoney,
  formatShortDate,
  formatTimeAgo,
} from "../data/format";
import { useData } from "../data/session";
import {
  change,
  KIND_LABEL,
  PROVIDER_LABEL,
  salesDashboard,
} from "../features/sales";
import {
  BarList,
  categoricalColors,
  ChartCard,
  chartColors,
  ColumnChart,
} from "../ui/charts";
import type { IconName } from "../ui/Icon";
import { Icon } from "../ui/Icon";
import {
  Banner,
  Button,
  Card,
  Divider,
  ListItem,
  Loading,
  Screen,
  SectionTitle,
  Segmented,
  Text,
} from "../ui/primitives";
import { radius, space, usePalette } from "../ui/theme";

const money = (cents: number) => formatMoney(BigInt(Math.round(cents)), "MXN");
const RANGES = [
  { value: "7", label: "7 días" },
  { value: "28", label: "28 días" },
  { value: "90", label: "90 días" },
] as const;

/**
 * «Ventas» (administrators): what Siena+ is earning. Revenue, recurring revenue, who pays and who is new, what
 * was refunded or canceled, and the latest payments. Only totals and the names the administrator already sees in
 * Usuarios: nobody's finances.
 */
export default function Sales() {
  const p = usePalette();
  const [range, setRange] = useState<(typeof RANGES)[number]["value"]>("28");
  const [version, setVersion] = useState(0);
  const { data, error } = useData(
    () => salesDashboard(Number(range)),
    [range, version],
  );

  if (error) {
    return (
      <Screen back title="Ventas">
        <Banner tone="negative">{errorMessage(error)}</Banner>
        <Button
          kind="secondary"
          label="Reintentar"
          onPress={() => setVersion((v) => v + 1)}
        />
      </Screen>
    );
  }
  if (!data)
    return (
      <Screen back title="Ventas">
        <Loading />
      </Screen>
    );

  const k = data.kpis;
  const days = data.days;
  const colors = chartColors(p);
  const palette = categoricalColors(p);
  const total = data.byKind.reduce((n, x) => n + x.amount, 0);
  const share = (n: number) => `${total ? Math.round((n / total) * 100) : 0}%`;
  const noSales = k.orders.current === 0 && data.recent.length === 0;
  const prev = `vs ${days} días antes`;

  // A label every few days so the axis stays readable.
  const every = days <= 7 ? 1 : days <= 28 ? 7 : 15;
  const groups = (values: readonly number[]) =>
    data.series.days.map((d, i) => ({
      label:
        (data.series.days.length - 1 - i) % every === 0
          ? formatDayMonth(d)
          : "",
      long: formatShortDate(d),
      values: [BigInt(Math.round(values[i] ?? 0))],
    }));
  const dayRows = (values: readonly number[], fmt: (n: number) => string) =>
    data.series.days
      .map((d, i) => [formatShortDate(d), fmt(values[i] ?? 0)])
      .filter(
        (r, i) => (values[i] ?? 0) !== 0 || i === data.series.days.length - 1,
      );

  return (
    <Screen back title="Ventas">
      <Segmented options={RANGES} value={range} onChange={setRange} />
      {noSales ? (
        <Banner tone="accent">
          Todavía no hay ventas. Cuando alguien pague Siena+, aparece aquí al
          instante.
        </Banner>
      ) : null}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <Kpi
          icon="wallet"
          label="Ingresos"
          value={money(k.revenue.current)}
          detail={`${k.orders.current} ${k.orders.current === 1 ? "pago" : "pagos"}${k.orders.current ? ` · ticket ${money(k.averageTicket)}` : ""}`}
          delta={change(k.revenue.current, k.revenue.previous)}
          deltaLabel={prev}
          highlight
        />
        <Kpi
          icon="trend"
          label="Recurrente al mes"
          value={money(k.mrr)}
          detail={`${k.activeSubscriptions} ${k.activeSubscriptions === 1 ? "suscripción" : "suscripciones"} con tarjeta`}
        />
        <Kpi
          icon="spark"
          label="Con Siena+ de pago"
          value={String(k.paidActive)}
          detail={`${k.lifetime} de por vida · ${k.courtesies} de cortesía`}
        />
        <Kpi
          icon="users"
          label="Clientes nuevos"
          value={String(k.newCustomers.current)}
          detail={`${k.payingCustomers} clientes de pago en total`}
          delta={change(k.newCustomers.current, k.newCustomers.previous)}
          deltaLabel={prev}
        />
        <Kpi
          icon="plus"
          label="Cuentas nuevas"
          value={String(k.accounts.new.current)}
          detail={`${k.accounts.active} activas · ${k.accounts.total} en total`}
          delta={change(k.accounts.new.current, k.accounts.new.previous)}
          deltaLabel={prev}
        />
        <Kpi
          icon="chart"
          label="Conversión"
          value={`${Math.round(k.conversion * 100)}%`}
          detail="de las cuentas activas pagan Siena+"
        />
        <Kpi
          icon="down"
          label="Reembolsos"
          value={String(k.refunds.count)}
          detail={
            k.refunds.count ? money(k.refunds.amount) : "ninguno en el periodo"
          }
          warning={k.refunds.count > 0}
        />
        <Kpi
          icon="alert"
          label="Bajas"
          value={String(k.cancellations)}
          detail="suscripciones con tarjeta canceladas"
          warning={k.cancellations > 0}
        />
      </View>

      <SectionTitle title="Cómo va" />
      <ChartCard
        title="Ingresos por día"
        subtitle={`Pesos mexicanos, netos de reembolsos · últimos ${days} días`}
        empty={k.revenue.current === 0 ? "Sin ingresos en este periodo." : null}
        table={{
          head: ["Día", "Ingresos"],
          rows: dayRows(data.series.revenue, money),
        }}
      >
        <ColumnChart
          groups={groups(data.series.revenue)}
          series={[{ label: "Ingresos", color: colors.main }]}
          currency="MXN"
          accessibilityLabel="Ingresos por día. Toca una columna para ver su valor."
        />
      </ChartCard>
      <ChartCard
        title="Siena+ de pago activo"
        subtitle="Personas con Siena+ pagado cada día (suscripción, un mes, un año o de por vida)"
        table={{
          head: ["Día", "Personas"],
          rows: dayRows(data.series.paidActive, String),
        }}
      >
        <ColumnChart
          counts
          groups={groups(data.series.paidActive)}
          series={[{ label: "Con Siena+ de pago", color: colors.income }]}
          currency="MXN"
          accessibilityLabel="Personas con Siena+ de pago por día. Toca una columna para ver su valor."
        />
      </ChartCard>
      <ChartCard
        title="Cuentas nuevas por día"
        subtitle="Personas que crearon su cuenta"
        table={{
          head: ["Día", "Cuentas"],
          rows: dayRows(data.series.newAccounts, String),
        }}
      >
        <ColumnChart
          counts
          groups={groups(data.series.newAccounts)}
          series={[
            { label: "Cuentas nuevas", color: palette[2] ?? colors.main },
          ]}
          currency="MXN"
          accessibilityLabel="Cuentas nuevas por día. Toca una columna para ver su valor."
        />
      </ChartCard>

      {data.byKind.length ? (
        <>
          <SectionTitle title="Qué se vende" />
          <Card style={{ gap: space.md }}>
            <BarList
              color={colors.main}
              currency="MXN"
              items={data.byKind.map((x) => ({
                key: `${x.mode}${x.term}`,
                label: `${KIND_LABEL(x.mode, x.term)} · ${x.orders} ${x.orders === 1 ? "pago" : "pagos"}`,
                amountMinor: BigInt(x.amount),
                share: share(x.amount),
              }))}
            />
          </Card>
          <SectionTitle title="Por dónde se paga" />
          <Card style={{ gap: space.md }}>
            <BarList
              color={colors.income}
              currency="MXN"
              items={data.byProvider.map((x) => ({
                key: x.provider,
                label: `${PROVIDER_LABEL(x.provider)} · ${x.orders} ${x.orders === 1 ? "pago" : "pagos"}`,
                amountMinor: BigInt(x.amount),
                share: share(x.amount),
              }))}
            />
          </Card>
        </>
      ) : null}

      <SectionTitle title="Últimos pagos" />
      <Card>
        {data.recent.length === 0 ? (
          <Text tone="muted">Aún no hay pagos.</Text>
        ) : null}
        {data.recent.map((r, i) => (
          <View key={`${r.at}-${i}`}>
            {i > 0 ? <Divider /> : null}
            <ListItem
              title={r.name ?? "Cuenta eliminada"}
              subtitle={`${r.email ?? '—'} · ${formatTimeAgo(r.at)}\n${KIND_LABEL(r.mode, r.term)} · ${PROVIDER_LABEL(r.provider)}`}
              right={
                <View style={{ alignItems: "flex-end", gap: 2 }}>
                  <Text
                    variant="label"
                    tone={r.status === "REFUNDED" ? "warning" : "default"}
                    style={{
                      fontVariant: ["tabular-nums"],
                      textDecorationLine:
                        r.status === "REFUNDED" ? "line-through" : "none",
                    }}
                  >
                    {money(r.amount)}
                  </Text>
                  {r.status === "REFUNDED" ? (
                    <Text variant="caption" tone="warning">
                      Reembolsado
                    </Text>
                  ) : null}
                </View>
              }
            />
          </View>
        ))}
      </Card>

      <Text variant="caption" tone="faint" style={{ textAlign: "center" }}>
        Actualizado {formatTimeAgo(data.generatedAt).toLowerCase()}. Los montos
        son los cobrados, sin descontar comisiones ni impuestos. Como
        administrador no ves las finanzas de nadie.
      </Text>
      <Button
        kind="secondary"
        label="Actualizar"
        onPress={() => setVersion((v) => v + 1)}
      />
    </Screen>
  );
}

function Kpi({
  icon,
  label,
  value,
  detail,
  delta,
  deltaLabel,
  highlight,
  warning,
}: {
  icon: IconName;
  label: string;
  value: string;
  detail: string;
  delta?: ReturnType<typeof change>;
  deltaLabel?: string;
  highlight?: boolean;
  warning?: boolean;
}) {
  const p = usePalette();
  const showDelta = delta && (delta.pct !== null || delta.up !== null);
  const deltaText = delta
    ? delta.pct === null
      ? "Nuevo"
      : delta.pct === 0
        ? "Igual"
        : `${delta.pct > 0 ? "+" : ""}${delta.pct}%`
    : "";
  return (
    <Pressable
      accessible
      accessibilityLabel={`${label}: ${value}. ${detail}${showDelta ? `. ${deltaText} ${deltaLabel ?? ""}` : ""}`}
      style={{
        flexGrow: 1,
        flexBasis: "45%",
        minWidth: 150,
        padding: space.md,
        gap: 4,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: highlight ? p.accent : p.border,
        backgroundColor: highlight ? p.accentSoft : p.surface,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name={icon} size={16} color={warning ? p.warning : p.accentInk} />
        <Text variant="caption" tone="muted" style={{ fontWeight: "700" }}>
          {label}
        </Text>
      </View>
      <Text
        variant="display"
        style={{ fontSize: 26, lineHeight: 32 }}
        numberOfLines={1}
      >
        {value}
      </Text>
      <Text
        variant="caption"
        tone={warning ? "warning" : "muted"}
        numberOfLines={2}
      >
        {detail}
      </Text>
      {showDelta && delta ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {delta.up === null ? null : (
            <Icon
              name={delta.up ? "up" : "down"}
              size={12}
              color={delta.up ? p.positive : p.negative}
            />
          )}
          <Text
            variant="caption"
            tone={
              delta.up === null ? "muted" : delta.up ? "positive" : "negative"
            }
            style={{ fontWeight: "700" }}
          >
            {deltaText}
          </Text>
          <Text variant="caption" tone="faint">
            {deltaLabel}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
