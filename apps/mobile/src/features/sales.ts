import { authCall } from "./shortcuts-relay";

/** What the administrator's sales dashboard shows (the server's `salesDashboard`). Money in MXN centavos. */
export interface SalesDashboard {
  readonly currency: "MXN";
  readonly days: number;
  readonly generatedAt: string;
  readonly kpis: {
    readonly revenue: { readonly current: number; readonly previous: number };
    readonly orders: { readonly current: number; readonly previous: number };
    readonly averageTicket: number;
    readonly mrr: number;
    readonly activeSubscriptions: number;
    readonly paidActive: number;
    readonly lifetime: number;
    readonly courtesies: number;
    readonly newCustomers: {
      readonly current: number;
      readonly previous: number;
    };
    readonly payingCustomers: number;
    readonly refunds: { readonly count: number; readonly amount: number };
    readonly cancellations: number;
    readonly accounts: {
      readonly total: number;
      readonly new: { readonly current: number; readonly previous: number };
      readonly active: number;
    };
    readonly conversion: number;
  };
  readonly series: {
    readonly days: readonly string[];
    readonly revenue: readonly number[];
    readonly newAccounts: readonly number[];
    readonly paidActive: readonly number[];
  };
  readonly byProvider: readonly {
    readonly provider: "STRIPE" | "MERCADO_PAGO";
    readonly amount: number;
    readonly orders: number;
  }[];
  readonly byKind: readonly {
    readonly mode: "SUBSCRIPTION" | "ONE_TIME";
    readonly term: "MONTH" | "YEAR" | "LIFETIME";
    readonly amount: number;
    readonly orders: number;
  }[];
  readonly recent: readonly {
    readonly at: string;
    readonly name: string | null;
    readonly email: string | null;
    readonly provider: "STRIPE" | "MERCADO_PAGO";
    readonly mode: "SUBSCRIPTION" | "ONE_TIME";
    readonly term: "MONTH" | "YEAR" | "LIFETIME";
    readonly amount: number;
    readonly status: "PAID" | "REFUNDED";
  }[];
}

export const salesDashboard = (days: number): Promise<SalesDashboard> =>
  authCall<SalesDashboard>(`/billing/sales?days=${days}`);

export const KIND_LABEL = (
  mode: "SUBSCRIPTION" | "ONE_TIME",
  term: "MONTH" | "YEAR" | "LIFETIME",
): string =>
  mode === "SUBSCRIPTION"
    ? term === "YEAR"
      ? "Suscripción anual"
      : "Suscripción mensual"
    : term === "LIFETIME"
      ? "Pago único (de por vida)"
      : term === "YEAR"
        ? "Pago único (1 año)"
        : "Pago mensual";

export const PROVIDER_LABEL = (provider: "STRIPE" | "MERCADO_PAGO"): string =>
  provider === "STRIPE" ? "Tarjeta (Stripe)" : "Mercado Pago";

/** Change against the period before: null when there is nothing to compare with. */
export function change(
  current: number,
  previous: number,
): { pct: number | null; up: boolean | null } {
  if (current === previous) return { pct: 0, up: null };
  if (previous === 0) return { pct: null, up: current > 0 };
  return {
    pct: Math.round(((current - previous) / previous) * 100),
    up: current > previous,
  };
}
