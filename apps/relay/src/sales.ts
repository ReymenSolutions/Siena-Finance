import type { RelayStore, SaleRow, SubscriptionRow, UserRow } from "./store";

/**
 * The administrator's sales dashboard: what came in, what recurs, who is new and who left. It only reads what
 * the ledger (`sales`) and the subscriptions already hold; nothing here touches anyone's finances. Money is in
 * centavos of MXN. Days are the server's calendar days (its time zone), like the AI allowance.
 */
export interface SalesDashboard {
  readonly currency: "MXN";
  readonly days: number;
  readonly generatedAt: string;
  readonly kpis: {
    /** Net of refunds, by the day of the sale. */
    readonly revenue: { readonly current: number; readonly previous: number };
    readonly orders: { readonly current: number; readonly previous: number };
    readonly averageTicket: number;
    /** Monthly recurring revenue of the card subscriptions running now (annual ones counted as a twelfth). */
    readonly mrr: number;
    readonly activeSubscriptions: number;
    /** People with paid Siena+ today (a subscription, or a month, a year or life bought once). */
    readonly paidActive: number;
    readonly lifetime: number;
    /** Siena+ given for free (an administrator, a promo code) and still running. */
    readonly courtesies: number;
    readonly newCustomers: {
      readonly current: number;
      readonly previous: number;
    };
    readonly payingCustomers: number;
    readonly refunds: { readonly count: number; readonly amount: number };
    /** Card subscriptions that ended (canceled, unpaid) in the period. */
    readonly cancellations: number;
    readonly accounts: {
      readonly total: number;
      readonly new: { readonly current: number; readonly previous: number };
      readonly active: number;
    };
    /** Paid Siena+ over active accounts that are not administrators (0 to 1). */
    readonly conversion: number;
  };
  readonly series: {
    readonly days: readonly string[];
    readonly revenue: readonly number[];
    readonly newAccounts: readonly number[];
    readonly paidActive: readonly number[];
  };
  readonly byProvider: {
    readonly provider: SaleRow["provider"];
    readonly amount: number;
    readonly orders: number;
  }[];
  readonly byKind: {
    readonly mode: SaleRow["mode"];
    readonly term: SaleRow["term"];
    readonly amount: number;
    readonly orders: number;
  }[];
  readonly recent: {
    readonly at: string;
    readonly name: string | null;
    readonly email: string | null;
    readonly provider: SaleRow["provider"];
    readonly mode: SaleRow["mode"];
    readonly term: SaleRow["term"];
    readonly amount: number;
    readonly status: SaleRow["status"];
  }[];
}

/** YYYY-MM-DD of a moment in a time zone. */
export function dayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

const PAID_SOURCES = new Set<SubscriptionRow["source"]>([
  "STRIPE",
  "MERCADO_PAGO",
  "APP_STORE",
]);
const DEFAULT_MONTHLY_CENTS = 4900;
const DEFAULT_ANNUAL_CENTS = 39900;

export function salesDashboard(
  store: RelayStore,
  now: Date,
  timeZone: string,
  days: number,
): SalesDashboard {
  const dayMs = 86_400_000;
  const key = (iso: string) => dayKey(new Date(iso), timeZone);
  // Siena+ days (starts_on / ends_on) are UTC calendar days, like the entitlements that read them: what is true
  // «today» is judged with that same day, while the charts bucket by the server's local day.
  const today = now.toISOString().slice(0, 10);
  const window = Array.from({ length: days }, (_, i) =>
    dayKey(new Date(now.getTime() - (days - 1 - i) * dayMs), timeZone),
  );
  const previous = new Set(
    Array.from({ length: days }, (_, i) =>
      dayKey(new Date(now.getTime() - (2 * days - 1 - i) * dayMs), timeZone),
    ),
  );
  const inWindow = new Set(window);
  const index = new Map(window.map((d, i) => [d, i]));

  const users = new Map<string, UserRow>(store.users().map((u) => [u.id, u]));

  // --- Sales.
  const sales = store.salesSince(
    new Date(now.getTime() - (2 * days + 2) * dayMs).toISOString(),
  );
  const paid = sales.filter((s) => s.status === "PAID");
  const sum = (rows: SaleRow[]) => rows.reduce((n, s) => n + s.amount, 0);
  const current = paid.filter((s) => inWindow.has(key(s.at)));
  const before = paid.filter((s) => previous.has(key(s.at)));
  const refunded = sales.filter(
    (s) =>
      s.status === "REFUNDED" &&
      s.refunded_at &&
      inWindow.has(key(s.refunded_at)),
  );
  const revenueByDay = window.map(() => 0);
  for (const s of current) revenueByDay[index.get(key(s.at))!]! += s.amount;

  const group = <K extends string>(rows: SaleRow[], by: (s: SaleRow) => K) => {
    const m = new Map<K, { amount: number; orders: number }>();
    for (const s of rows) {
      const g = m.get(by(s)) ?? { amount: 0, orders: 0 };
      g.amount += s.amount;
      g.orders += 1;
      m.set(by(s), g);
    }
    return m;
  };

  // --- Customers.
  const first = store.firstSales();
  const newCustomers = (inside: (d: string) => boolean) =>
    [...first.values()].filter((at) => inside(key(at))).length;

  // --- Subscriptions.
  const subs = store.allSubscriptions();
  const covers = (s: SubscriptionRow, day: string) =>
    s.starts_on <= day &&
    (s.ends_on === null || s.ends_on >= day) &&
    !(s.canceled_at && key(s.canceled_at) <= day);
  const paidOn = (day: string) =>
    new Set(
      subs
        .filter((s) => PAID_SOURCES.has(s.source) && covers(s, day))
        .map((s) => s.user_id),
    );
  const paidToday = new Set(
    subs
      .filter(
        (s) =>
          PAID_SOURCES.has(s.source) &&
          s.status === "ACTIVE" &&
          covers(s, today),
      )
      .map((s) => s.user_id),
  );
  const lifetime = new Set(
    subs
      .filter(
        (s) =>
          PAID_SOURCES.has(s.source) &&
          s.status === "ACTIVE" &&
          s.ends_on === null,
      )
      .map((s) => s.user_id),
  ).size;
  const courtesies = new Set(
    subs
      .filter(
        (s) =>
          (s.source === "ADMIN" || s.source === "PROMO") &&
          s.status === "ACTIVE" &&
          covers(s, today) &&
          users.get(s.user_id)?.role !== "ADMIN",
      )
      .map((s) => s.user_id),
  ).size;
  const cancellations = subs.filter(
    (s) =>
      s.source === "STRIPE" &&
      s.external_ref?.startsWith("sub_") &&
      s.status === "CANCELED" &&
      s.canceled_at &&
      inWindow.has(key(s.canceled_at)),
  ).length;

  // --- Recurring revenue: each running card subscription's period price, per month.
  const running = store.activeStripeTerms(today);
  const mrr = Math.round(
    running.reduce((n, r) => {
      const amount =
        r.last_amount ??
        (r.term === "YEAR" ? DEFAULT_ANNUAL_CENTS : DEFAULT_MONTHLY_CENTS);
      return n + (r.term === "YEAR" ? amount / 12 : amount);
    }, 0),
  );

  // --- Accounts.
  const seen = store.lastSeenByUser();
  const live = [...users.values()].filter((u) => !u.disabled_at);
  const lastActive = (u: UserRow) =>
    [u.last_login_at, seen.get(u.id)]
      .filter((x): x is string => !!x)
      .sort()
      .pop() ?? null;
  const active = live.filter((u) => {
    const at = lastActive(u);
    return !!at && inWindow.has(key(at));
  });
  const newAccountsByDay = window.map(() => 0);
  let newCurrent = 0;
  let newPrevious = 0;
  for (const u of users.values()) {
    const d = key(u.created_at);
    if (inWindow.has(d)) {
      newAccountsByDay[index.get(d)!]! += 1;
      newCurrent += 1;
    } else if (previous.has(d)) newPrevious += 1;
  }
  const regular = active.filter((u) => u.role !== "ADMIN").length;

  return {
    currency: "MXN",
    days,
    generatedAt: now.toISOString(),
    kpis: {
      revenue: { current: sum(current), previous: sum(before) },
      orders: { current: current.length, previous: before.length },
      averageTicket: current.length
        ? Math.round(sum(current) / current.length)
        : 0,
      mrr,
      activeSubscriptions: running.length,
      paidActive: paidToday.size,
      lifetime,
      courtesies,
      newCustomers: {
        current: newCustomers((d) => inWindow.has(d)),
        previous: newCustomers((d) => previous.has(d)),
      },
      payingCustomers: first.size,
      refunds: { count: refunded.length, amount: sum(refunded) },
      cancellations,
      accounts: {
        total: live.length,
        new: { current: newCurrent, previous: newPrevious },
        active: active.length,
      },
      conversion: regular
        ? Math.min(
            1,
            [...paidToday].filter((id) => users.get(id)?.role !== "ADMIN")
              .length / regular,
          )
        : 0,
    },
    series: {
      days: window,
      revenue: revenueByDay,
      newAccounts: newAccountsByDay,
      // The last bar is today's state: the same number as the card above it.
      paidActive: window.map((d, i) => paidOn(i === window.length - 1 ? today : d).size),
    },
    byProvider: [...group(current, (s) => s.provider)]
      .map(([provider, g]) => ({ provider, ...g }))
      .sort((a, b) => b.amount - a.amount),
    byKind: [
      ...group(
        current,
        (s) => `${s.mode}:${s.term}` as `${SaleRow["mode"]}:${SaleRow["term"]}`,
      ),
    ]
      .map(([k, g]) => ({
        mode: k.split(":")[0] as SaleRow["mode"],
        term: k.split(":")[1] as SaleRow["term"],
        ...g,
      }))
      .sort((a, b) => b.amount - a.amount),
    recent: store.recentSales(20).map((s) => ({
      at: s.at,
      name: users.get(s.user_id)?.name ?? null,
      email: users.get(s.user_id)?.email ?? null,
      provider: s.provider,
      mode: s.mode,
      term: s.term,
      amount: s.amount,
      status: s.status,
    })),
  };
}
