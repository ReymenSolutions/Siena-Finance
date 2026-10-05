import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The little of Mercado Pago that Siena+ needs, without the SDK: Checkout Pro (the page where the person
 * pays by card, OXXO, SPEI or Mercado Pago balance) and reading one payment. The access token only goes in
 * the Authorization header of calls to Mercado Pago; it is never logged and never reaches the app.
 */
export interface MercadoPagoConfig {
  /** APP_USR-… (real) or TEST-… (test). */
  readonly accessToken: string;
  /** The «clave secreta» of the webhooks in the integration's panel: signs every notification. */
  readonly webhookSecret: string;
}

export class MercadoPagoError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/**
 * x-signature: `ts=<ms>,v1=<hmac>`; hmac = HMAC-SHA256 hex of `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`
 * with the integration's secret. `data.id` (from the URL's query) goes in lowercase, and a part that is
 * absent is left out of the text. There is no time window on purpose: Mercado Pago retries a notification for
 * days, and a replay is harmless because the payment is always read again from Mercado Pago and each payment
 * id is applied once.
 */
export function verifyMercadoPagoSignature(p: {
  signature: string | undefined;
  requestId: string | undefined;
  dataId: string | undefined;
  secret: string;
}): boolean {
  if (!p.signature || !p.secret) return false;
  const parts = p.signature
    .split(",")
    .map((x) => x.trim().split("=") as [string, string]);
  const ts = parts.find(([k]) => k === "ts")?.[1];
  const v1 = parts.find(([k]) => k === "v1")?.[1];
  if (!ts || !v1 || !/^[0-9a-f]{64}$/.test(v1)) return false;
  const manifest = `${p.dataId ? `id:${p.dataId.toLowerCase()};` : ""}${p.requestId ? `request-id:${p.requestId};` : ""}ts:${ts};`;
  const expected = createHmac("sha256", p.secret).update(manifest).digest();
  return timingSafeEqual(Buffer.from(v1, "hex"), expected);
}

export interface MercadoPagoClient {
  preference(params: {
    title: string;
    amount: number;
    reference: string;
    email: string;
    userId: string;
    interval: string;
    successUrl: string;
    pendingUrl: string;
    failureUrl: string;
    notificationUrl: string;
    idempotencyKey: string;
  }): Promise<{ url: string }>;
  payment(id: string): Promise<unknown>;
}

export function createMercadoPagoClient(
  config: MercadoPagoConfig,
  fetchImpl: typeof fetch = fetch,
): MercadoPagoClient {
  async function call(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    idempotencyKey?: string,
  ): Promise<unknown> {
    const res = await fetchImpl(`https://api.mercadopago.com${path}`, {
      method,
      headers: {
        authorization: `Bearer ${config.accessToken}`,
        ...(body ? { "content-type": "application/json" } : {}),
        ...(idempotencyKey ? { "x-idempotency-key": idempotencyKey } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      message?: string;
      error?: string;
    };
    // Their own words say what is wrong (an invalid token, a wrong field): for the log, not for the person.
    if (!res.ok)
      throw new MercadoPagoError(
        data.message ?? data.error ?? `Mercado Pago respondió ${res.status}`,
        res.status,
      );
    return data;
  }
  return {
    async preference(p) {
      const r = (await call(
        "POST",
        "/checkout/preferences",
        {
          items: [
            {
              id: `siena-plus-${p.interval}`,
              title: p.title,
              quantity: 1,
              unit_price: p.amount,
              currency_id: "MXN",
            },
          ],
          payer: { email: p.email },
          external_reference: p.reference,
          metadata: { user_id: p.userId, interval: p.interval },
          back_urls: {
            success: p.successUrl,
            pending: p.pendingUrl,
            failure: p.failureUrl,
          },
          auto_return: "approved",
          // «source_news=webhooks»: only the signed Webhooks, not the old unsigned IPN notices.
          notification_url: p.notificationUrl,
          statement_descriptor: "SIENA+",
        },
        p.idempotencyKey,
      )) as { init_point?: string; sandbox_init_point?: string };
      // A test token pays on the sandbox page.
      const url = config.accessToken.startsWith("TEST-")
        ? (r.sandbox_init_point ?? r.init_point)
        : r.init_point;
      if (!url)
        throw new MercadoPagoError(
          "Mercado Pago no devolvió la página de pago",
          502,
        );
      return { url };
    },
    payment: (id) => call("GET", `/v1/payments/${encodeURIComponent(id)}`),
  };
}
