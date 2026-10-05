import { useState } from "react";
import { View } from "react-native";
import { Button, Row, Segmented, Text } from "../ui/primitives";
import { space } from "../ui/theme";
import type { BillingInfo, BillingInterval, BillingMethod } from "./billing";

/** Prices shown when the server does not say its own (MXN). */
export const FALLBACK_PRICES = { monthly: 49, annual: 399 } as const;

type Kind = "subscription" | "monthly" | "once";
export interface PurchaseChoice {
  readonly interval: BillingInterval;
  readonly method: BillingMethod;
  /** A subscription that renews by itself; false: one payment. */
  readonly renew: boolean;
}

const money = (n: number) =>
  `$${Number.isInteger(n) ? n.toLocaleString("es-MX") : n.toFixed(2)}`;

/**
 * How to buy Siena+: «Suscripción» (card, renews by itself), «Pago mensual» (one month, one payment) or
 * «Pago único» (one year, or for life when the server offers it). One-time payments go by card or Mercado
 * Pago (OXXO, SPEI…). Only what this server offers is shown.
 */
export function PurchaseOptions({
  billing,
  paying,
  onPay,
  preview = false,
}: {
  billing: BillingInfo | null;
  paying: BillingMethod | "portal" | null;
  onPay: (choice: PurchaseChoice) => void;
  preview?: boolean;
}) {
  // «preview»: this server takes no payments yet; the prices are shown, nothing can be bought.
  const subscriptionOn =
    preview ||
    !!billing?.methods?.card ||
    (!!billing?.available && !billing.methods);
  const oneTime =
    !preview && billing?.oneTime?.available ? billing.oneTime : null;
  const kinds = [
    subscriptionOn ? ("subscription" as const) : null,
    oneTime ? ("monthly" as const) : null,
    oneTime ? ("once" as const) : null,
  ].filter((k): k is Kind => !!k);
  const [chosen, setChosen] = useState<Kind | null>(null);
  const [period, setPeriod] = useState<"monthly" | "annual">("annual");
  const [onceTerm, setOnceTerm] = useState<"annual" | "lifetime">("annual");
  if (kinds.length === 0) return null;
  const kind = chosen && kinds.includes(chosen) ? chosen : kinds[0]!;
  const busy = paying !== null;

  const subAmount = {
    monthly: billing?.prices.monthly?.amount ?? FALLBACK_PRICES.monthly,
    annual: billing?.prices.annual?.amount ?? FALLBACK_PRICES.annual,
  };
  const discount = Math.round(
    (1 - subAmount.annual / (subAmount.monthly * 12)) * 100,
  );
  const lifetime = oneTime?.prices.lifetime ?? null;

  // What the chosen option costs and what it means.
  let interval: BillingInterval;
  let amount: number | null;
  let unit: string;
  let note: string;
  if (kind === "subscription") {
    interval = period;
    amount = subAmount[period];
    unit = period === "monthly" ? "/ mes" : "/ año";
    note =
      period === "annual"
        ? `Se renueva sola · solo ${money(subAmount.annual / 12)} al mes`
        : "Se renueva sola · cancela cuando quieras";
  } else if (kind === "monthly") {
    interval = "monthly";
    amount = oneTime?.prices.monthly.amount ?? FALLBACK_PRICES.monthly;
    unit = "· 1 mes";
    note = "Un solo pago · no se renueva";
  } else if (onceTerm === "lifetime" && lifetime) {
    interval = "lifetime";
    amount = lifetime.amount;
    unit = "· de por vida";
    note = "Un solo pago · nunca vuelves a pagar";
  } else {
    interval = "annual";
    amount = oneTime?.prices.annual.amount ?? FALLBACK_PRICES.annual;
    unit = "· 1 año";
    note = "Un solo pago · no se renueva";
  }

  const kindLabel: Record<Kind, string> = {
    subscription: "Suscripción",
    monthly: "Pago mensual",
    once: "Pago único",
  };
  const oneTimeCard = !!oneTime?.methods.card;
  const oneTimeMp = !!oneTime?.methods.mercadopago;

  return (
    <View style={{ gap: space.md }}>
      {kinds.length > 1 ? (
        <Segmented
          options={kinds.map((k) => ({ value: k, label: kindLabel[k] }))}
          value={kind}
          onChange={setChosen}
        />
      ) : null}
      {kind === "subscription" ? (
        <Segmented
          options={[
            { value: "monthly", label: "Mensual" },
            { value: "annual", label: `Anual  −${discount}%` },
          ]}
          value={period}
          onChange={setPeriod}
        />
      ) : null}
      {kind === "once" && lifetime ? (
        <Segmented
          options={[
            { value: "annual", label: "1 año" },
            { value: "lifetime", label: "De por vida" },
          ]}
          value={onceTerm}
          onChange={setOnceTerm}
        />
      ) : null}

      <View style={{ alignItems: "center", gap: 2 }}>
        <Row gap={space.xs} style={{ alignItems: "flex-end" }}>
          <Text variant="display" style={{ fontSize: 48, lineHeight: 54 }}>
            {amount === null ? "—" : money(amount)}
          </Text>
          <Text tone="muted" style={{ marginBottom: 8 }}>
            MXN {unit}
          </Text>
        </Row>
        <Text tone="accent">{note}</Text>
      </View>

      {kind === "subscription" ? (
        <Button
          label={preview ? "Suscribirse" : "Suscribirme con tarjeta"}
          busy={paying === "card"}
          disabled={preview || busy || amount === null}
          onPress={() => onPay({ interval, method: "card", renew: true })}
        />
      ) : (
        <>
          {oneTimeCard ? (
            <Button
              label="Pagar con tarjeta"
              busy={paying === "card"}
              disabled={busy}
              onPress={() => onPay({ interval, method: "card", renew: false })}
            />
          ) : null}
          {oneTimeMp ? (
            <Button
              kind={oneTimeCard ? "secondary" : "primary"}
              label="Pagar con Mercado Pago"
              busy={paying === "mercadopago"}
              disabled={busy}
              onPress={() =>
                onPay({ interval, method: "mercadopago", renew: false })
              }
            />
          ) : null}
        </>
      )}

      {preview ? null : (
        <Text variant="caption" tone="muted" style={{ textAlign: "center" }}>
          {kind === "subscription"
            ? "Con tarjeta (Stripe): se cobra en pesos mexicanos y se renueva solo hasta que lo canceles; al cancelar conservas Siena+ hasta el final del periodo que ya pagaste."
            : [
                kind === "monthly"
                  ? "Pagas un mes, una sola vez."
                  : interval === "lifetime"
                    ? "Pagas una sola vez y Siena+ queda activo de por vida."
                    : "Pagas un año, una sola vez.",
                "No se renueva solo" +
                  (interval === "lifetime"
                    ? ""
                    : ": si ya tienes Siena+, el nuevo periodo se suma al que te queda") +
                  ".",
                oneTimeMp
                  ? "Con Mercado Pago puedes pagar con tarjeta, OXXO, transferencia o saldo."
                  : null,
              ]
                .filter(Boolean)
                .join(" ")}{" "}
          El pago se hace en la página del proveedor: Siena no ve ni guarda los
          datos de tu tarjeta.
        </Text>
      )}
    </View>
  );
}
