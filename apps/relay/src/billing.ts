import { randomUUID } from 'node:crypto';
import type { RelayStore, SubscriptionRow, UserRow } from './store';

/**
 * Plans, subscriptions and entitlements (what an account may use).
 *
 * - Plan: what is offered (FREE, PLUS) and what each one includes.
 * - Subscription: a period of a paid plan for one account, with where it came
 *   from (an admin, a promo code; later the App Store or a card payment).
 * - Entitlements: what the account can use today, derived from its active
 *   subscriptions, the server's settings and the admin's per-account
 *   overrides. Everything that limits a feature asks `entitlementsOf`, never
 *   the plan directly, so adding payments only adds a subscription source.
 */

export type PlanId = 'FREE' | 'PLUS';
export type SubscriptionSource = SubscriptionRow['source'];

export interface PlanInfo {
  readonly id: PlanId;
  readonly name: string;
  /** MXN; shown in the app. Payments arrive in a later phase. */
  readonly prices: { readonly monthly: number; readonly annual: number } | null;
}

export const PLANS: Record<PlanId, PlanInfo> = {
  FREE: { id: 'FREE', name: 'Gratis', prices: null },
  PLUS: { id: 'PLUS', name: 'Siena+', prices: { monthly: 49, annual: 399 } },
};

export interface Entitlements {
  readonly plan: PlanId;
  /** Last day covered by Siena+ (chained subscriptions), null when FREE or with no end. */
  readonly planUntil: string | null;
  /** Where the current Siena+ came from. */
  readonly source: SubscriptionSource | null;
  readonly ai: {
    /** False when an admin blocked this account's AI (the server-wide pause is separate). */
    readonly allowed: boolean;
    /** Uses a month; null: unlimited (admins, the owner from before accounts). */
    readonly monthlyUses: number | null;
  };
}

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Subscriptions that cover `today` or start later, in order. */
function current(store: RelayStore, userId: string, today: string): SubscriptionRow[] {
  return store.subscriptionsOf(userId).filter((s) => s.status === 'ACTIVE' && (s.ends_on === null || s.ends_on >= today));
}

/**
 * Siena+ today, and until when: consecutive periods count as one (a code
 * redeemed while Siena+ lasts starts the day after it ends).
 */
export function coverage(store: RelayStore, userId: string, today: string): { plan: PlanId; until: string | null; source: SubscriptionSource | null } {
  const subs = current(store, userId, today);
  const now = subs.find((s) => s.starts_on <= today);
  if (!now) return { plan: 'FREE', until: null, source: null };
  let until: string | null = now.ends_on;
  for (let changed = true; changed && until !== null; ) {
    changed = false;
    for (const s of subs) {
      if (until !== null && s.starts_on <= addDays(until, 1) && (s.ends_on === null || s.ends_on > until)) {
        until = s.ends_on;
        changed = true;
      }
    }
  }
  return { plan: 'PLUS', until, source: now.source };
}

export function entitlementsOf(user: UserRow | undefined, store: RelayStore, today: string, quotas: { free: number; plus: number }): Entitlements {
  // A paired device without an account (the owner from before accounts): runs the server.
  if (!user) return { plan: 'PLUS', planUntil: null, source: null, ai: { allowed: true, monthlyUses: null } };
  const c = coverage(store, user.id, today);
  const admin = user.role === 'ADMIN';
  return {
    plan: c.plan,
    planUntil: c.until,
    source: c.source,
    ai: {
      allowed: admin || user.ai_blocked !== 1,
      monthlyUses: admin ? null : (user.ai_quota ?? (c.plan === 'PLUS' ? quotas.plus : quotas.free)),
    },
  };
}

/**
 * An admin gives Siena+ until a day (or with no end): it replaces what admins
 * gave before; promo codes the person redeemed stay.
 */
export function grantByAdmin(store: RelayStore, userId: string, until: string | null, adminId: string, at: string): void {
  store.cancelSubscriptions(userId, at, ['ADMIN']);
  store.insertSubscription({ id: randomUUID(), userId, source: 'ADMIN', startsOn: at.slice(0, 10), endsOn: until, externalRef: null, createdBy: adminId, at });
  store.audit('SUBSCRIPTION_GRANTED', at, { userId });
}

/** Back to the free plan: every Siena+ period ends now (paid ones will be refunded by their store, not here). */
export function revokeAll(store: RelayStore, userId: string, at: string): void {
  store.cancelSubscriptions(userId, at);
  store.audit('SUBSCRIPTION_CANCELED', at, { userId });
}

/**
 * A promo code's days, counted from today or from the end of the Siena+ the
 * person already has (the same days whenever it is redeemed). Null when
 * Siena+ has no end.
 */
export function grantFromPromo(store: RelayStore, userId: string, code: string, days: number, at: string): { until: string } | null {
  const today = at.slice(0, 10);
  const c = coverage(store, userId, today);
  if (c.plan === 'PLUS' && c.until === null) return null;
  const from = c.plan === 'PLUS' ? c.until! : today;
  const until = addDays(from, days);
  store.insertSubscription({ id: randomUUID(), userId, source: 'PROMO', startsOn: c.plan === 'PLUS' ? addDays(from, 1) : today, endsOn: until, externalRef: code, createdBy: null, at });
  store.audit('SUBSCRIPTION_GRANTED', at, { userId });
  return { until };
}

/**
 * A paid period bought once (Mercado Pago or a Stripe one-time payment): `days` counted from today, or from the day
 * after the Siena+ the person already has ends, so paying early never wastes days. `days` null is «de por vida»: no
 * end. It is always recorded: someone with Siena+ and no end (an admin's gift) simply has it start today and run in
 * parallel.
 */
export function grantFromPayment(store: RelayStore, userId: string, source: 'MERCADO_PAGO' | 'STRIPE', paymentRef: string, days: number | null, at: string): { until: string | null } {
  const today = at.slice(0, 10);
  const c = coverage(store, userId, today);
  const chain = days !== null && c.plan === 'PLUS' && c.until !== null;
  const startsOn = chain ? addDays(c.until!, 1) : today;
  const until = days === null ? null : addDays(startsOn, days - 1);
  store.insertSubscription({ id: randomUUID(), userId, source, startsOn, endsOn: until, externalRef: paymentRef, createdBy: null, at });
  store.audit('SUBSCRIPTION_GRANTED', at, { userId });
  return { until };
}

/** What a one-time purchase buys, and what it costs (MXN). `lifetime` is offered only when the server sets its price. */
export type OneTimeTerm = 'monthly' | 'annual' | 'lifetime';
export const ONE_TIME_DAYS: Record<OneTimeTerm, number | null> = { monthly: 30, annual: 365, lifetime: null };
export const TERM_OF: Record<OneTimeTerm, 'MONTH' | 'YEAR' | 'LIFETIME'> = { monthly: 'MONTH', annual: 'YEAR', lifetime: 'LIFETIME' };
export function oneTimePrice(term: OneTimeTerm, lifetimePrice: number | null): number | null {
  if (term === 'lifetime') return lifetimePrice;
  return PLANS.PLUS.prices![term === 'monthly' ? 'monthly' : 'annual'];
}

/** For the admin: an account's Siena+ history, newest first. */
export const publicSubscription = (s: SubscriptionRow) => ({
  id: s.id,
  plan: s.plan,
  source: s.source,
  status: s.status,
  startsOn: s.starts_on,
  endsOn: s.ends_on,
  ref: s.source === 'PROMO' ? s.external_ref : null,
  canceledAt: s.canceled_at,
});
