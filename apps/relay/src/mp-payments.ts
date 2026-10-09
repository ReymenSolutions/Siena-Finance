import { z } from "zod";
import { opLog } from './logs';
import {
  grantFromPayment,
  ONE_TIME_DAYS,
  oneTimePrice,
  TERM_OF,
} from "./billing";
import type { OneTimeTerm } from "./billing";
import {
  createMercadoPagoClient,
  MercadoPagoError,
  verifyMercadoPagoSignature,
} from "./mercadopago";
import type { MercadoPagoClient, MercadoPagoConfig } from "./mercadopago";
import { PaymentError } from "./payments";
import type { RelayStore, UserRow } from "./store";
import { randomBytes } from "node:crypto";
import { coverage } from "./billing";

/**
 * Siena+ bought once with Mercado Pago (Checkout Pro): card, OXXO, SPEI or Mercado Pago balance. One payment
 * buys one month, one year (added after any Siena+ the person already has) or, when the server sets a price,
 * Siena+ for life; it does not renew by itself.
 *
 * As with cards, nothing is granted for coming back from the payment page. Mercado Pago tells the server, with a
 * signed notification, that a payment changed; the server then READS that payment from Mercado Pago (the
 * notification itself is never trusted for amounts or status) and only an approved payment of the right amount,
 * in MXN, made for a Siena+ checkout of a real account gives days. Each payment id gives days once; a refund or a
 * chargeback takes them back. A payment still pending (an OXXO slip not paid yet) gives nothing until it is approved.
 */
export interface MpDeps {
  readonly store: RelayStore;
  /** Null: Mercado Pago off. */
  readonly config: MercadoPagoConfig | null;
  readonly origin: string | undefined;
  readonly now: () => Date;
  readonly client?: MercadoPagoClient;
  readonly fetchImpl?: typeof fetch;
  /** MXN price of «de por vida»; null: not offered. */
  readonly lifetimePrice?: number | null;
  /** «Recibimos tu pago» (best effort); `until` null: for life. */
  readonly notify?: (
    user: UserRow,
    until: string | null,
    term: OneTimeTerm,
  ) => void;
}

const REFERENCE =
  /^siena:([0-9a-f-]{36}):(monthly|annual|lifetime):[0-9a-f]{8,}$/;

const paymentSchema = z
  .object({
    id: z.union([z.number(), z.string()]),
    status: z.string(),
    external_reference: z.string().nullish(),
    transaction_amount: z.number().optional(),
    currency_id: z.string().nullish(),
  })
  .passthrough();

const notificationSchema = z
  .object({
    type: z.string().optional(),
    data: z.object({ id: z.union([z.string(), z.number()]) }).optional(),
  })
  .passthrough();

export function createMercadoPago(deps: MpDeps) {
  const { store, config, origin } = deps;
  const client =
    deps.client ??
    (config ? createMercadoPagoClient(config, deps.fetchImpl) : null);
  const available = !!config && !!client && !!origin;
  const log = (message: string) => {
    console.warn(`Mercado Pago: ${message}`);
    opLog({ category: 'AUTOMATION', severity: 'WARN', event: 'mercadopago', message });
  };
  const lifetimePrice = deps.lifetimePrice ?? null;
  const price = (term: OneTimeTerm) => oneTimePrice(term, lifetimePrice);
  const TITLES: Record<OneTimeTerm, string> = {
    monthly: "Siena+ · 1 mes",
    annual: "Siena+ · 1 año",
    lifetime: "Siena+ · de por vida",
  };

  async function checkout(
    user: UserRow,
    interval: OneTimeTerm,
  ): Promise<{ url: string }> {
    if (!available)
      throw new PaymentError(
        503,
        "payments_off",
        "Mercado Pago aún no está activo en este servidor.",
      );
    const today = deps.now().toISOString().slice(0, 10);
    if (store.activeStripeSubscription(user.id, today)) {
      throw new PaymentError(
        409,
        "already_subscribed",
        "Ya tienes una suscripción con tarjeta activa. Puedes administrarla desde esta pantalla.",
      );
    }
    const c = coverage(store, user.id, today);
    if (c.plan === "PLUS" && c.until === null)
      throw new PaymentError(
        409,
        "no_end",
        "Tu Siena+ no tiene fecha de fin: no necesitas pagar.",
      );
    const amount = price(interval);
    if (amount === null)
      throw new PaymentError(
        400,
        "not_offered",
        "Esta opción no está disponible.",
      );
    const reference = `siena:${user.id}:${interval}:${randomBytes(6).toString("hex")}`;
    try {
      return await client!.preference({
        title: TITLES[interval],
        amount,
        reference,
        email: user.email,
        userId: user.id,
        interval,
        successUrl: `${origin}/siena-plus?pago=ok`,
        pendingUrl: `${origin}/siena-plus?pago=pendiente`,
        failureUrl: `${origin}/siena-plus?pago=cancelado`,
        notificationUrl: `${origin}/api/auth/v1/billing/mercadopago/webhook?source_news=webhooks`,
        idempotencyKey: reference,
      });
    } catch (e) {
      log(
        `no pude crear la página de pago (${e instanceof Error ? e.message : String(e)}).`,
      );
      throw new PaymentError(
        502,
        "mp_error",
        "No pudimos abrir la página de pago. Intenta de nuevo en un momento.",
      );
    }
  }

  /** One payment, as Mercado Pago says it is now. */
  function apply(raw: unknown, at: string): boolean {
    const payment = paymentSchema.parse(raw);
    const id = String(payment.id);
    const match = REFERENCE.exec(payment.external_reference ?? "");
    if (!match) return false; // not a Siena+ checkout (the account may sell other things)
    const user = store.user(match[1]!);
    if (!user) {
      log(`el pago ${id} es de una cuenta que ya no existe.`);
      return false;
    }
    const interval = match[2] as OneTimeTerm;
    if (payment.status === "approved") {
      const expected = price(interval);
      if (
        expected === null ||
        payment.currency_id !== "MXN" ||
        (payment.transaction_amount ?? 0) < expected
      ) {
        log(
          `el pago ${id} no coincide con el precio de Siena+ (${payment.transaction_amount} ${payment.currency_id}); no se activa nada.`,
        );
        return false;
      }
      if (!store.claimMpPayment(id, user.id, interval, at)) return false; // already applied
      try {
        const { until } = grantFromPayment(
          store,
          user.id,
          "MERCADO_PAGO",
          id,
          ONE_TIME_DAYS[interval],
          at,
        );
        store.recordSale({
          id: `mp:${id}`,
          userId: user.id,
          provider: "MERCADO_PAGO",
          mode: "ONE_TIME",
          term: TERM_OF[interval],
          amount: Math.round((payment.transaction_amount ?? expected) * 100),
          ref: id,
          at,
        });
        deps.notify?.(user, until, interval);
      } catch (e) {
        store.releaseMpPayment(id); // so the retry can do it
        store.deleteSale(`mp:${id}`);
        throw e;
      }
      return true;
    }
    if (payment.status === "refunded" || payment.status === "charged_back") {
      const owner = store.cancelMpPayment(id, at);
      store.markSaleRefunded(`mp:${id}`, at);
      if (owner) store.audit("SUBSCRIPTION_CANCELED", at, { userId: owner });
      return !!owner;
    }
    // pending, in_process, in_mediation, rejected, cancelled…: nothing to give (yet).
    return false;
  }

  /** Verifies the signature, reads the payment from Mercado Pago and applies it. */
  async function webhook(
    rawBody: string,
    headers: { signature?: string | undefined; requestId?: string | undefined },
    queryDataId: string | undefined,
  ): Promise<{ handled: boolean }> {
    if (!available)
      throw new PaymentError(503, "payments_off", "Mercado Pago desactivado");
    if (
      !verifyMercadoPagoSignature({
        signature: headers.signature,
        requestId: headers.requestId,
        dataId: queryDataId,
        secret: config!.webhookSecret,
      })
    ) {
      throw new PaymentError(401, "invalid_signature", "Firma inválida");
    }
    let notice: z.infer<typeof notificationSchema>;
    try {
      notice = notificationSchema.parse(rawBody ? JSON.parse(rawBody) : {});
    } catch {
      throw new PaymentError(400, "invalid_payload", "Notificación inválida");
    }
    // Only payments matter. The id the signature covers (the URL's) must be the one we then read.
    if (
      notice.type !== "payment" ||
      !notice.data ||
      !queryDataId ||
      String(notice.data.id).toLowerCase() !== queryDataId.toLowerCase()
    )
      return { handled: false };
    const at = deps.now().toISOString();
    try {
      return {
        handled: apply(await client!.payment(String(notice.data.id)), at),
      };
    } catch (e) {
      // Mercado Pago retries a notification that did not get a 2xx: let it, instead of losing a payment.
      log(
        `no pude procesar el pago ${String(notice.data.id)} (${e instanceof Error ? e.message : String(e)}).`,
      );
      if (e instanceof MercadoPagoError || e instanceof Error)
        throw new PaymentError(
          500,
          "processing_failed",
          "No se pudo procesar el pago",
        );
      throw e;
    }
  }

  const info = () => ({
    available,
    prices: {
      monthly: { amount: price("monthly")!, currency: "MXN" },
      annual: { amount: price("annual")!, currency: "MXN" },
    },
    lifetime:
      lifetimePrice === null
        ? null
        : { amount: lifetimePrice, currency: "MXN" },
  });

  return { available, info, checkout, webhook };
}
