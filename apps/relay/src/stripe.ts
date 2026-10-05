import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The little of Stripe that Siena Plus needs, without the SDK (one less dependency to trust):
 * Checkout (the page where the person pays), the customer portal (change card, cancel) and reading a
 * subscription or a price. The secret key only goes in the Authorization header of calls to Stripe;
 * it is never logged and never reaches the app.
 */
export interface StripeConfig {
  /** sk_live_… or sk_test_… */
  readonly secretKey: string;
  /** whsec_… of the webhook endpoint in Stripe's dashboard. */
  readonly webhookSecret: string;
  /** price_… of Siena+ monthly and annual. */
  readonly prices: { readonly monthly: string; readonly annual: string };
}

export class StripeError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type Form = {
  [key: string]:
    | string
    | number
    | boolean
    | Form
    | readonly (string | number | boolean | Form)[]
    | undefined;
};

/** Stripe wants application/x-www-form-urlencoded with brackets for nesting: a[b][0][c]=1. */
export function formEncode(value: Form, prefix = ""): string[] {
  const out: string[] = [];
  for (const [key, v] of Object.entries(value)) {
    if (v === undefined) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (typeof item === "object")
          out.push(...formEncode(item as Form, `${name}[${i}]`));
        else
          out.push(
            `${encodeURIComponent(`${name}[${i}]`)}=${encodeURIComponent(String(item))}`,
          );
      });
    } else if (typeof v === "object") out.push(...formEncode(v as Form, name));
    else
      out.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(v))}`);
  }
  return out;
}

/**
 * Stripe-Signature: `t=<unix>,v1=<hmac>[,v1=…]` where hmac = HMAC-SHA256(`${t}.${rawBody}`, whsec).
 * Rejects a wrong signature and a timestamp too far from now (replay of a captured request).
 */
export function verifyStripeSignature(
  rawBody: string,
  header: string | undefined,
  secret: string,
  nowSeconds: number,
  toleranceSeconds = 300,
): boolean {
  if (!header || !secret) return false;
  const parts = header
    .split(",")
    .map((p) => p.trim().split("=") as [string, string]);
  const t = parts.find(([k]) => k === "t")?.[1];
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !/^\d+$/.test(t) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - Number(t)) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret)
    .update(`${t}.${rawBody}`)
    .digest();
  return signatures.some((sig) => {
    if (!/^[0-9a-f]{64}$/.test(sig)) return false;
    return timingSafeEqual(Buffer.from(sig, "hex"), expected);
  });
}

export interface StripeClient {
  checkout(params: {
    price: string;
    userId: string;
    email: string;
    customerId: string | null;
    successUrl: string;
    cancelUrl: string;
    idempotencyKey: string;
  }): Promise<{ url: string }>;
  /** A single payment (not a subscription): the price is given here, so no price has to exist in Stripe's catalog. */
  checkoutOnce(params: {
    title: string;
    amountCents: number;
    term: string;
    userId: string;
    email: string;
    customerId: string | null;
    successUrl: string;
    cancelUrl: string;
    idempotencyKey: string;
  }): Promise<{ url: string }>;
  portal(params: {
    customerId: string;
    returnUrl: string;
  }): Promise<{ url: string }>;
  subscription(id: string): Promise<unknown>;
  price(id: string): Promise<unknown>;
}

export function createStripeClient(
  config: StripeConfig,
  fetchImpl: typeof fetch = fetch,
): StripeClient {
  async function call(
    method: "GET" | "POST",
    path: string,
    body?: Form,
    idempotencyKey?: string,
  ): Promise<unknown> {
    const res = await fetchImpl(`https://api.stripe.com/v1${path}`, {
      method,
      headers: {
        authorization: `Bearer ${config.secretKey}`,
        ...(body
          ? { "content-type": "application/x-www-form-urlencoded" }
          : {}),
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
      },
      ...(body ? { body: formEncode(body).join("&") } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    // Stripe's own message says what is wrong (a missing price, a test key on a live price…): for the log, not for the person.
    if (!res.ok)
      throw new StripeError(
        data.error?.message ?? `Stripe respondió ${res.status}`,
        res.status,
      );
    return data;
  }
  return {
    async checkout(p) {
      const session = (await call(
        "POST",
        "/checkout/sessions",
        {
          mode: "subscription",
          line_items: [{ price: p.price, quantity: 1 }],
          client_reference_id: p.userId,
          ...(p.customerId
            ? { customer: p.customerId }
            : { customer_email: p.email }),
          success_url: p.successUrl,
          cancel_url: p.cancelUrl,
          allow_promotion_codes: true,
          locale: "es-419",
          subscription_data: { metadata: { user_id: p.userId } },
          metadata: { user_id: p.userId },
        },
        p.idempotencyKey,
      )) as { url?: string };
      if (!session.url)
        throw new StripeError("Stripe no devolvió la página de pago", 502);
      return { url: session.url };
    },
    async checkoutOnce(p) {
      const session = (await call(
        "POST",
        "/checkout/sessions",
        {
          mode: "payment",
          line_items: [
            {
              price_data: {
                currency: "mxn",
                unit_amount: p.amountCents,
                product_data: { name: p.title },
              },
              quantity: 1,
            },
          ],
          client_reference_id: p.userId,
          ...(p.customerId
            ? { customer: p.customerId }
            : { customer_email: p.email, customer_creation: "always" }),
          success_url: p.successUrl,
          cancel_url: p.cancelUrl,
          locale: "es-419",
          metadata: { user_id: p.userId, term: p.term },
          payment_intent_data: {
            metadata: { user_id: p.userId, term: p.term },
          },
        },
        p.idempotencyKey,
      )) as { url?: string };
      if (!session.url)
        throw new StripeError("Stripe no devolvió la página de pago", 502);
      return { url: session.url };
    },
    async portal(p) {
      const session = (await call("POST", "/billing_portal/sessions", {
        customer: p.customerId,
        return_url: p.returnUrl,
        locale: "es-419",
      })) as { url?: string };
      if (!session.url)
        throw new StripeError("Stripe no devolvió el portal", 502);
      return { url: session.url };
    },
    subscription: (id) =>
      call("GET", `/subscriptions/${encodeURIComponent(id)}`),
    price: (id) => call("GET", `/prices/${encodeURIComponent(id)}`),
  };
}
