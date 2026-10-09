import { z } from "zod";
import { opLog } from './logs';
import {
  coverage,
  grantFromPayment,
  ONE_TIME_DAYS,
  oneTimePrice,
  TERM_OF,
} from "./billing";
import type { OneTimeTerm } from "./billing";
import type { RelayStore, UserRow } from "./store";
import {
  createStripeClient,
  StripeError,
  verifyStripeSignature,
} from "./stripe";
import type { StripeClient, StripeConfig } from "./stripe";

/**
 * Siena+ paid by card. Stripe Checkout takes the payment; Siena only learns, through Stripe's signed
 * webhooks, that a subscription exists, until when it is paid and when it ends. That is the whole
 * truth for the account's plan: no redirect back from the payment page grants anything by itself.
 *
 * - First payment (or any renewal): the account has Siena+ until the end of the paid period.
 * - Cancel (by the person in the portal, or in Stripe's dashboard): it ends with the period if
 *   canceled «at period end», right away if the subscription is deleted.
 * - A failed renewal keeps Siena+ until the period already paid ends; Stripe retries and, if it
 *   gives up, the subscription ends.
 * - Everything is applied once per Stripe event id and never backwards in time.
 * Card data never touches Siena: it is typed in Stripe's page.
 */
export class PaymentError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type BillingInterval = "monthly" | "annual";

export interface PaymentsDeps {
  readonly store: RelayStore;
  /** Null: payments off (the app shows promo codes only). */
  readonly config: StripeConfig | null;
  /** https://siena.tu-dominio: where Stripe sends the person back. */
  readonly origin: string | undefined;
  readonly now: () => Date;
  /** Tests inject a fake Stripe. */
  readonly client?: StripeClient;
  readonly fetchImpl?: typeof fetch;
  /** MXN price of paying once for Siena+ for life; null: not offered. */
  readonly lifetimePrice?: number | null;
  /** «Gracias por suscribirte…» (best effort). */
  readonly notify?: (user: UserRow, kind: "started" | "ended") => void;
  /** «Recibimos tu pago» for a one-time purchase (`until` null: for life). */
  readonly notifyOnce?: (
    user: UserRow,
    until: string | null,
    term: OneTimeTerm,
  ) => void;
}

const subscriptionSchema = z
  .object({
    id: z.string(),
    status: z.string(),
    customer: z.union([z.string(), z.object({ id: z.string() }).passthrough()]),
    metadata: z.record(z.string(), z.string()).nullish(),
    // Older API versions carry the period on the subscription, newer ones on its items.
    current_period_end: z.number().optional(),
    items: z
      .object({
        data: z
          .array(
            z
              .object({
                current_period_end: z.number().optional(),
                price: z
                  .object({
                    recurring: z
                      .object({ interval: z.string().optional() })
                      .passthrough()
                      .nullish(),
                  })
                  .passthrough()
                  .optional(),
              })
              .passthrough(),
          )
          .optional(),
      })
      .passthrough()
      .optional(),
    plan: z
      .object({ interval: z.string().optional() })
      .passthrough()
      .optional(),
  })
  .passthrough();
type StripeSubscription = z.infer<typeof subscriptionSchema>;

const eventSchema = z.object({
  id: z.string(),
  type: z.string(),
  created: z.number(),
  data: z.object({ object: z.unknown() }),
});

const sessionSchema = z
  .object({
    mode: z.string().optional(),
    customer: z
      .union([z.string(), z.object({ id: z.string() }).passthrough()])
      .nullish(),
    subscription: z
      .union([z.string(), z.object({ id: z.string() }).passthrough()])
      .nullish(),
    client_reference_id: z.string().nullish(),
    metadata: z.record(z.string(), z.string()).nullish(),
    id: z.string().optional(),
    payment_status: z.string().optional(),
    amount_total: z.number().nullish(),
    currency: z.string().nullish(),
    payment_intent: z
      .union([z.string(), z.object({ id: z.string() }).passthrough()])
      .nullish(),
  })
  .passthrough();

const invoiceSchema = z
  .object({
    id: z.string(),
    amount_paid: z.number(),
    currency: z.string(),
    subscription: z
      .union([z.string(), z.object({ id: z.string() }).passthrough()])
      .nullish(),
    parent: z
      .object({
        subscription_details: z
          .object({
            subscription: z
              .union([z.string(), z.object({ id: z.string() }).passthrough()])
              .nullish(),
          })
          .passthrough()
          .nullish(),
      })
      .passthrough()
      .nullish(),
    payment_intent: z
      .union([z.string(), z.object({ id: z.string() }).passthrough()])
      .nullish(),
  })
  .passthrough();

const chargeSchema = z
  .object({
    id: z.string(),
    refunded: z.boolean().optional(),
    payment_intent: z
      .union([z.string(), z.object({ id: z.string() }).passthrough()])
      .nullish(),
    invoice: z
      .union([z.string(), z.object({ id: z.string() }).passthrough()])
      .nullish(),
  })
  .passthrough();

const priceSchema = z
  .object({
    unit_amount: z.number().nullable(),
    currency: z.string(),
    recurring: z.object({ interval: z.string() }).nullable(),
  })
  .passthrough();

const idOf = (v: string | { id: string }) => (typeof v === "string" ? v : v.id);
const dayOf = (seconds: number) =>
  new Date(seconds * 1000).toISOString().slice(0, 10);

export function createPayments(deps: PaymentsDeps) {
  const { store, config, origin } = deps;
  const client =
    deps.client ?? (config ? createStripeClient(config, deps.fetchImpl) : null);
  const available = !!config && !!client && !!origin;
  const log = (message: string) => {
    console.warn(`Pagos: ${message}`);
    opLog({ category: 'AUTOMATION', severity: 'WARN', event: 'stripe', message });
  };

  // --- Prices shown in the app: the ones configured in Stripe, so what is shown is what is charged.
  type PriceInfo = { amount: number; currency: string } | null;
  let priceCache: { at: number; monthly: PriceInfo; annual: PriceInfo } | null =
    null;
  async function readPrice(
    id: string,
    interval: "month" | "year",
  ): Promise<PriceInfo> {
    try {
      const p = priceSchema.parse(await client!.price(id));
      if (
        p.unit_amount === null ||
        p.currency.toLowerCase() !== "mxn" ||
        p.recurring?.interval !== interval
      ) {
        log(
          `el precio ${id} debe ser en MXN y cobrarse cada ${interval === "month" ? "mes" : "año"}; no se ofrece hasta corregirlo en Stripe.`,
        );
        return null;
      }
      return { amount: p.unit_amount / 100, currency: "MXN" };
    } catch (e) {
      log(
        `no pude leer el precio ${id} (${e instanceof Error ? e.message : String(e)}).`,
      );
      return null;
    }
  }
  async function prices() {
    if (!available) return { monthly: null, annual: null };
    const t = deps.now().getTime();
    // A good answer lasts an hour; a failed one only a minute, so a Stripe hiccup does not hide payments for long.
    if (
      priceCache &&
      t - priceCache.at <
        (priceCache.monthly && priceCache.annual ? 3_600_000 : 60_000)
    )
      return priceCache;
    const [monthly, annual] = await Promise.all([
      readPrice(config!.prices.monthly, "month"),
      readPrice(config!.prices.annual, "year"),
    ]);
    priceCache = { at: t, monthly, annual };
    return priceCache;
  }

  async function info(user: UserRow) {
    const p = await prices();
    const today = deps.now().toISOString().slice(0, 10);
    return {
      available: available && (!!p.monthly || !!p.annual),
      prices: { monthly: p.monthly, annual: p.annual },
      // Paying by card now: «Administrar suscripción» opens Stripe's portal (change card, cancel, invoices).
      paying: !!store.activeStripeSubscription(user.id, today),
      canManage: available && !!user.stripe_customer_id,
    };
  }

  async function checkout(
    user: UserRow,
    interval: BillingInterval,
  ): Promise<{ url: string }> {
    if (!available)
      throw new PaymentError(
        503,
        "payments_off",
        "Los pagos con tarjeta aún no están activos en este servidor.",
      );
    const today = deps.now().toISOString().slice(0, 10);
    if (store.activeStripeSubscription(user.id, today)) {
      throw new PaymentError(
        409,
        "already_subscribed",
        "Ya tienes una suscripción activa. Puedes administrarla desde esta pantalla.",
      );
    }
    const cover = coverage(store, user.id, today);
    if (cover.plan === "PLUS" && cover.until === null)
      throw new PaymentError(
        409,
        "no_end",
        "Tu Siena+ no tiene fecha de fin: no necesitas pagar.",
      );
    const p = await prices();
    if (!(interval === "monthly" ? p.monthly : p.annual))
      throw new PaymentError(
        503,
        "price_unavailable",
        "Este plan no está disponible por ahora. Intenta más tarde.",
      );
    try {
      return await client!.checkout({
        price:
          interval === "monthly"
            ? config!.prices.monthly
            : config!.prices.annual,
        userId: user.id,
        email: user.email,
        customerId: user.stripe_customer_id,
        successUrl: `${origin}/siena-plus?pago=ok`,
        cancelUrl: `${origin}/siena-plus?pago=cancelado`,
        // The same person tapping twice in a minute gets the same page, not two.
        idempotencyKey: `checkout-${user.id}-${interval}-${Math.floor(deps.now().getTime() / 60_000)}`,
      });
    } catch (e) {
      log(
        `no pude crear la página de pago (${e instanceof Error ? e.message : String(e)}).`,
      );
      throw new PaymentError(
        502,
        "stripe_error",
        "No pudimos abrir la página de pago. Intenta de nuevo en un momento.",
      );
    }
  }

  async function portal(user: UserRow): Promise<{ url: string }> {
    if (!available)
      throw new PaymentError(
        503,
        "payments_off",
        "Los pagos con tarjeta aún no están activos en este servidor.",
      );
    if (!user.stripe_customer_id)
      throw new PaymentError(
        404,
        "no_customer",
        "Todavía no tienes pagos con tarjeta en Siena.",
      );
    try {
      return await client!.portal({
        customerId: user.stripe_customer_id,
        returnUrl: `${origin}/siena-plus`,
      });
    } catch (e) {
      log(
        `no pude abrir el portal (${e instanceof Error ? e.message : String(e)}).`,
      );
      throw new PaymentError(
        502,
        "stripe_error",
        "No pudimos abrir tu suscripción. Intenta de nuevo en un momento.",
      );
    }
  }

  // --- One-time purchases (a month, a year or for life): a single payment, no renewal.
  const lifetimePrice = deps.lifetimePrice ?? null;
  const TITLES: Record<OneTimeTerm, string> = {
    monthly: "Siena+ · 1 mes",
    annual: "Siena+ · 1 año",
    lifetime: "Siena+ · de por vida",
  };

  async function checkoutOnce(
    user: UserRow,
    term: OneTimeTerm,
  ): Promise<{ url: string }> {
    if (!available)
      throw new PaymentError(
        503,
        "payments_off",
        "Los pagos con tarjeta aún no están activos en este servidor.",
      );
    const amount = oneTimePrice(term, lifetimePrice);
    if (amount === null)
      throw new PaymentError(
        400,
        "not_offered",
        "Esta opción no está disponible.",
      );
    const today = deps.now().toISOString().slice(0, 10);
    if (store.activeStripeSubscription(user.id, today)) {
      throw new PaymentError(
        409,
        "already_subscribed",
        "Ya tienes una suscripción activa. Puedes administrarla desde esta pantalla.",
      );
    }
    const c = coverage(store, user.id, today);
    if (c.plan === "PLUS" && c.until === null)
      throw new PaymentError(
        409,
        "no_end",
        "Tu Siena+ no tiene fecha de fin: no necesitas pagar.",
      );
    try {
      return await client!.checkoutOnce({
        title: TITLES[term],
        amountCents: amount * 100,
        term,
        userId: user.id,
        email: user.email,
        customerId: user.stripe_customer_id,
        successUrl: `${origin}/siena-plus?pago=ok`,
        cancelUrl: `${origin}/siena-plus?pago=cancelado`,
        idempotencyKey: `once-${user.id}-${term}-${Math.floor(deps.now().getTime() / 60_000)}`,
      });
    } catch (e) {
      log(
        `no pude crear la página de pago (${e instanceof Error ? e.message : String(e)}).`,
      );
      throw new PaymentError(
        502,
        "stripe_error",
        "No pudimos abrir la página de pago. Intenta de nuevo en un momento.",
      );
    }
  }

  /** A paid one-time Checkout Session: the days (or for life) and the sale. Delayed methods (OXXO) arrive later as «async_payment_succeeded». */
  function grantOnce(raw: unknown, at: string): boolean {
    const s = sessionSchema.parse(raw);
    if (s.mode !== "payment" || !s.id || s.payment_status !== "paid")
      return false;
    const term = s.metadata?.term as OneTimeTerm | undefined;
    if (term !== "monthly" && term !== "annual" && term !== "lifetime")
      return false;
    const user = s.customer
      ? userFor(idOf(s.customer), s.metadata, s.client_reference_id)
      : store.user(s.client_reference_id ?? s.metadata?.user_id ?? "");
    if (!user) {
      log(`el pago ${s.id} no corresponde a ninguna cuenta de Siena.`);
      return false;
    }
    const price = oneTimePrice(term, lifetimePrice);
    if (
      price === null ||
      s.currency?.toLowerCase() !== "mxn" ||
      (s.amount_total ?? 0) < price * 100
    ) {
      log(
        `el pago ${s.id} no coincide con el precio de Siena+ (${s.amount_total} ${s.currency}); no se activa nada.`,
      );
      return false;
    }
    const saleId = `stripe:${s.id}`;
    const intent = s.payment_intent ? idOf(s.payment_intent) : s.id;
    if (
      !store.recordSale({
        id: saleId,
        userId: user.id,
        provider: "STRIPE",
        mode: "ONE_TIME",
        term: TERM_OF[term],
        amount: s.amount_total ?? price * 100,
        ref: intent,
        at,
      })
    )
      return false;
    try {
      const { until } = grantFromPayment(
        store,
        user.id,
        "STRIPE",
        `cs:${s.id}`,
        ONE_TIME_DAYS[term],
        at,
      );
      deps.notifyOnce?.(user, until, term);
    } catch (e) {
      store.deleteSale(saleId); // so Stripe's retry can do it
      throw e;
    }
    return true;
  }

  /** An invoice of a subscription was paid: the sale (and what each period costs, for monthly recurring revenue). */
  async function recordInvoice(
    raw: unknown,
    eventCreated: number,
    at: string,
  ): Promise<boolean> {
    const parsed = invoiceSchema.safeParse(raw);
    if (!parsed.success) {
      log("llegó una factura con una forma que no reconozco; se ignora.");
      return false;
    }
    const inv = parsed.data;
    const subRef =
      inv.subscription ?? inv.parent?.subscription_details?.subscription;
    if (!subRef || inv.amount_paid <= 0) return false;
    const subId = idOf(subRef);
    if (inv.currency.toLowerCase() !== "mxn") {
      log(`la factura ${inv.id} no es en MXN; no se cuenta en las ventas.`);
      return false;
    }
    let info = store.stripeSubscriptionInfo(subId);
    if (!info) {
      // The invoice can arrive before the subscription's own event: read the subscription and apply it.
      applySubscription(await client!.subscription(subId), eventCreated, at);
      info = store.stripeSubscriptionInfo(subId);
    }
    if (!info) return false; // not one of Siena's accounts
    const term =
      info.term === "YEAR" || info.term === "MONTH"
        ? info.term
        : inv.amount_paid >= 30_000
          ? "YEAR"
          : "MONTH";
    const intent = inv.payment_intent ? idOf(inv.payment_intent) : inv.id;
    store.recordSale({
      id: `stripe:${inv.id}`,
      userId: info.user_id,
      provider: "STRIPE",
      mode: "SUBSCRIPTION",
      term,
      amount: inv.amount_paid,
      ref: intent,
      at,
    });
    store.setStripeSubscriptionAmount(subId, inv.amount_paid, term);
    return true;
  }

  /** A full refund: the sale is marked, and a one-time purchase gives its days back (a subscription is cancelled in Stripe). */
  function refund(raw: unknown, at: string): boolean {
    const parsed = chargeSchema.safeParse(raw);
    if (!parsed.success) {
      log("llegó un cobro con una forma que no reconozco; se ignora.");
      return false;
    }
    const charge = parsed.data;
    if (!charge.refunded) return false; // partial refunds are left as they are
    const sale =
      (charge.payment_intent
        ? store.saleByRef(idOf(charge.payment_intent))
        : undefined) ??
      (charge.invoice ? store.saleByRef(idOf(charge.invoice)) : undefined);
    if (!sale) return false;
    store.markSaleRefunded(sale.id, at);
    if (sale.mode === "ONE_TIME") {
      const owner = store.cancelSubscriptionByRef(
        "STRIPE",
        `cs:${sale.id.slice("stripe:".length)}`,
        at,
      );
      if (owner) store.audit("SUBSCRIPTION_CANCELED", at, { userId: owner });
    }
    return true;
  }

  // --- Webhook: what Stripe tells us.

  function userFor(
    customerId: string,
    metadata: Record<string, string> | null | undefined,
    clientReference?: string | null,
  ): UserRow | undefined {
    const claimed = metadata?.user_id ?? clientReference ?? undefined;
    const byId = claimed ? store.user(claimed) : undefined;
    if (byId) {
      // One Stripe customer belongs to one account: never re-point it to someone else.
      const owner = store.userByStripeCustomer(customerId);
      if (owner && owner.id !== byId.id) {
        log(
          `el cliente ${customerId} ya pertenece a otra cuenta; no se enlaza.`,
        );
        return undefined;
      }
      if (byId.stripe_customer_id !== customerId)
        store.updateUser(byId.id, { stripeCustomerId: customerId });
      return store.user(byId.id);
    }
    return store.userByStripeCustomer(customerId);
  }

  function applySubscription(
    raw: unknown,
    eventCreated: number,
    at: string,
    clientReference?: string | null,
  ): void {
    const sub: StripeSubscription = subscriptionSchema.parse(raw);
    const user = userFor(idOf(sub.customer), sub.metadata, clientReference);
    if (!user) {
      log(`la suscripción ${sub.id} no corresponde a ninguna cuenta de Siena.`);
      return;
    }
    if (
      sub.status === "active" ||
      sub.status === "trialing" ||
      sub.status === "past_due"
    ) {
      const end =
        sub.current_period_end ??
        Math.max(
          0,
          ...(sub.items?.data ?? []).map((i) => i.current_period_end ?? 0),
        );
      if (!end)
        throw new Error(
          `la suscripción ${sub.id} no trae la fecha de fin del periodo`,
        );
      const first = !store
        .subscriptionsOf(user.id)
        .some((s) => s.source === "STRIPE" && s.external_ref === sub.id);
      const interval =
        sub.items?.data?.[0]?.price?.recurring?.interval ?? sub.plan?.interval;
      const term =
        interval === "month" ? "MONTH" : interval === "year" ? "YEAR" : null;
      if (
        store.applyStripeSubscription({
          subId: sub.id,
          userId: user.id,
          endsOn: dayOf(end),
          eventCreated,
          at,
          term,
        }) &&
        first
      ) {
        store.audit("SUBSCRIPTION_GRANTED", at, { userId: user.id });
        deps.notify?.(user, "started");
      }
    } else if (
      sub.status === "canceled" ||
      sub.status === "unpaid" ||
      sub.status === "incomplete_expired" ||
      sub.status === "paused"
    ) {
      if (store.endStripeSubscription(sub.id, eventCreated, at)) {
        store.audit("SUBSCRIPTION_CANCELED", at, { userId: user.id });
        deps.notify?.(user, "ended");
      }
    }
    // «incomplete» (the first payment is not done yet): nothing to give.
  }

  async function handle(
    type: string,
    object: unknown,
    eventCreated: number,
    at: string,
  ): Promise<boolean> {
    if (type === "checkout.session.async_payment_succeeded")
      return grantOnce(object, at);
    if (type === "invoice.paid") return recordInvoice(object, eventCreated, at);
    if (type === "charge.refunded") return refund(object, at);
    if (type === "checkout.session.completed") {
      const s = sessionSchema.parse(object);
      if (s.mode === "payment") return grantOnce(object, at);
      if (s.mode !== "subscription" || !s.subscription || !s.customer)
        return false;
      // The payment page finished: read the subscription now instead of waiting for its own event.
      const subscription = await client!.subscription(idOf(s.subscription));
      applySubscription(
        subscription,
        eventCreated,
        at,
        s.client_reference_id ?? s.metadata?.user_id,
      );
      return true;
    }
    if (
      type === "customer.subscription.created" ||
      type === "customer.subscription.updated"
    ) {
      applySubscription(object, eventCreated, at);
      return true;
    }
    if (type === "customer.subscription.deleted") {
      // Whatever its last status said, a deleted subscription gives nothing.
      const sub = subscriptionSchema.parse(object);
      applySubscription({ ...sub, status: "canceled" }, eventCreated, at);
      return true;
    }
    return false;
  }

  /** Verifies Stripe's signature over the raw body and applies the event once. */
  async function webhook(
    rawBody: string,
    signature: string | undefined,
  ): Promise<{ handled: boolean }> {
    if (!available)
      throw new PaymentError(503, "payments_off", "Pagos desactivados");
    if (
      !verifyStripeSignature(
        rawBody,
        signature,
        config!.webhookSecret,
        Math.floor(deps.now().getTime() / 1000),
      )
    ) {
      throw new PaymentError(400, "invalid_signature", "Firma inválida");
    }
    let event: z.infer<typeof eventSchema>;
    try {
      event = eventSchema.parse(JSON.parse(rawBody));
    } catch {
      throw new PaymentError(400, "invalid_payload", "Evento inválido");
    }
    const at = deps.now().toISOString();
    if (!store.claimStripeEvent(event.id, event.type, at))
      return { handled: false };
    try {
      return {
        handled: await handle(event.type, event.data.object, event.created, at),
      };
    } catch (e) {
      // Let Stripe retry it (it keeps trying for days) instead of losing a payment.
      store.releaseStripeEvent(event.id);
      log(
        `no pude procesar ${event.type} ${event.id} (${e instanceof Error ? e.message : String(e)}).`,
      );
      if (
        e instanceof StripeError ||
        e instanceof z.ZodError ||
        e instanceof Error
      )
        throw new PaymentError(
          500,
          "processing_failed",
          "No se pudo procesar el evento",
        );
      throw e;
    }
  }

  return { available, info, checkout, checkoutOnce, portal, webhook };
}
