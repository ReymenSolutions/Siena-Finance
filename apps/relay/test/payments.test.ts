import { createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRelay } from '../src/app';
import type { RelayOptions } from '../src/app';
import { coverage } from '../src/billing';
import type { Mail } from '../src/mailer';
import { formEncode, verifyStripeSignature } from '../src/stripe';
import type { StripeClient } from '../src/stripe';
import { RelayStore } from '../src/store';
import { hashPassword } from '../src/web-auth';

const ORIGIN = 'https://siena.example';
const ADMIN_PW = 'la contraseña del administrador';
const WHSEC = 'whsec_pruebaDelWebhook123';
let ADMIN_HASH = '';
beforeAll(async () => {
  ADMIN_HASH = await hashPassword(ADMIN_PW);
});
const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((c) => c()));

const CONFIG = { secretKey: 'sk_test_clavePrueba123', webhookSecret: WHSEC, prices: { monthly: 'price_mensual', annual: 'price_anual' } };

/** A fake Stripe: records what Siena asks for and answers with what the test sets. */
function fakeStripe() {
  const state = {
    checkouts: [] as Record<string, unknown>[],
    onces: [] as Record<string, unknown>[],
    portals: [] as Record<string, unknown>[],
    subscriptionCalls: 0,
    subscription: undefined as unknown,
    failSubscription: false,
    prices: {
      price_mensual: { unit_amount: 4900, currency: 'mxn', recurring: { interval: 'month' } },
      price_anual: { unit_amount: 39900, currency: 'mxn', recurring: { interval: 'year' } },
    } as Record<string, unknown>,
  };
  const client: StripeClient = {
    async checkout(p) {
      state.checkouts.push(p);
      return { url: 'https://checkout.stripe.com/c/pay/cs_test_1' };
    },
    async checkoutOnce(p) {
      state.onces.push(p);
      return { url: 'https://checkout.stripe.com/c/pay/cs_test_once' };
    },
    async portal(p) {
      state.portals.push(p);
      return { url: 'https://billing.stripe.com/p/session/test_1' };
    },
    async subscription() {
      state.subscriptionCalls++;
      if (state.failSubscription) throw new Error('Stripe no responde');
      return state.subscription;
    },
    async price(id) {
      return state.prices[id];
    },
  };
  return { state, client };
}

async function start(options: Partial<RelayOptions> = {}, stripe = fakeStripe(), withStripe = true) {
  const store = new RelayStore(':memory:');
  let clock = new Date('2026-10-05T12:00:00.000Z');
  const mails: Mail[] = [];
  const handle = createRelay({
    store,
    now: () => clock,
    webPasswordHash: ADMIN_HASH,
    adminLogin: 'reynol@example.com',
    publicOrigin: ORIGIN,
    sendMail: async (m) => void mails.push(m),
    secretKey: randomBytes(32),
    ...(withStripe ? { stripe: CONFIG, stripeClient: stripe.client } : {}),
    ...options,
  });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  closers.push(() => (server.close(), store.close()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, init: { cookie?: string; body?: unknown; raw?: string; headers?: Record<string, string> } = {}) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {
        'x-forwarded-proto': 'https',
        'x-real-ip': '203.0.113.7',
        ...(init.raw === undefined ? { 'x-siena-request': '1', 'sec-fetch-site': 'same-origin', origin: ORIGIN } : {}),
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.raw !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
        ...init.headers,
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      ...(init.raw !== undefined ? { body: init.raw } : {}),
    });
    const text = await res.text();
    const setCookie = res.headers.get('set-cookie');
    return { status: res.status, body: (text ? JSON.parse(text) : {}) as Record<string, unknown>, cookie: setCookie ? setCookie.split(';')[0]! : null };
  };
  const admin = async () => (await call('POST', '/api/auth/v1/login', { body: { email: 'reynol@example.com', password: ADMIN_PW } })).cookie!;
  const onboard = async (email: string, name: string, password: string) => {
    const inv = await call('POST', '/api/auth/v1/users/invites', { cookie: await admin(), body: { email } });
    const token = /invite=(sui_[A-Za-z0-9_-]{43})/.exec(String(inv.body.link))![1]!;
    const r = await call('POST', '/api/auth/v1/invites/accept', { body: { token, name, password } });
    expect(r.status).toBe(201);
    return { cookie: r.cookie!, id: store.userByEmail(email)!.id };
  };
  /** Stripe's request: the raw body signed with the webhook secret. */
  const webhook = (event: Record<string, unknown>, opts: { secret?: string; at?: number; signature?: string } = {}) => {
    const raw = JSON.stringify(event);
    const t = opts.at ?? Math.floor(clock.getTime() / 1000);
    const sig = opts.signature ?? `t=${t},v1=${createHmac('sha256', opts.secret ?? WHSEC).update(`${t}.${raw}`).digest('hex')}`;
    return call('POST', '/api/auth/v1/billing/webhook', { raw, headers: { 'stripe-signature': sig } });
  };
  const today = () => clock.toISOString().slice(0, 10);
  const plan = (userId: string) => coverage(store, userId, today());
  return { store, call, admin, onboard, webhook, mails, plan, stripe, advance: (ms: number) => (clock = new Date(clock.getTime() + ms)), now: () => clock };
}

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const subscription = (over: Record<string, unknown> = {}) => ({
  id: 'sub_1',
  status: 'active',
  customer: 'cus_ana',
  metadata: { user_id: '' },
  current_period_end: seconds('2026-11-05T12:00:00Z'),
  ...over,
});
let eventNumber = 0;
const event = (type: string, object: unknown, created: number) => ({ id: `evt_${++eventNumber}`, type, created, data: { object } });

describe('Stripe helpers', () => {
  it('encodes nested forms the way Stripe expects', () => {
    expect(formEncode({ mode: 'subscription', line_items: [{ price: 'price_1', quantity: 1 }], subscription_data: { metadata: { user_id: 'u 1' } } }).join('&')).toBe(
      'mode=subscription&line_items%5B0%5D%5Bprice%5D=price_1&line_items%5B0%5D%5Bquantity%5D=1&subscription_data%5Bmetadata%5D%5Buser_id%5D=u%201',
    );
  });

  it('accepts only a correct, recent signature', () => {
    const body = '{"id":"evt_1"}';
    const sign = (t: number, secret = WHSEC) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
    expect(verifyStripeSignature(body, sign(1000), WHSEC, 1000)).toBe(true);
    expect(verifyStripeSignature(body, `${sign(1000)},v1=${'0'.repeat(64)}`, WHSEC, 1000)).toBe(true); // Stripe may send several
    expect(verifyStripeSignature(body, sign(1000, 'whsec_otro'), WHSEC, 1000)).toBe(false);
    expect(verifyStripeSignature(body + ' ', sign(1000), WHSEC, 1000)).toBe(false); // the body changed
    expect(verifyStripeSignature(body, sign(1000), WHSEC, 1000 + 301)).toBe(false); // an old capture
    expect(verifyStripeSignature(body, undefined, WHSEC, 1000)).toBe(false);
    expect(verifyStripeSignature(body, 't=1000,v1=zz', WHSEC, 1000)).toBe(false);
  });
});

describe('Siena+ by card', () => {
  it('is off without Stripe: promo codes only', async () => {
    const t = await start({}, fakeStripe(), false);
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    expect((await t.call('GET', '/api/auth/v1/billing', { cookie: ana.cookie })).body).toMatchObject({ available: false });
    expect((await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'monthly' } })).status).toBe(503);
    expect((await t.webhook(event('customer.subscription.created', subscription(), 1))).status).toBe(503);
  });

  it('shows the prices configured in Stripe, and hides a plan whose price is wrong', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    expect((await t.call('GET', '/api/auth/v1/billing', { cookie: ana.cookie })).body).toMatchObject({
      available: true,
      prices: { monthly: { amount: 49, currency: 'MXN' }, annual: { amount: 399, currency: 'MXN' } },
      paying: false,
      canManage: false,
    });
    t.stripe.state.prices.price_anual = { unit_amount: 39900, currency: 'usd', recurring: { interval: 'year' } };
    t.advance(2 * 3_600_000); // past the cache
    const body = (await t.call('GET', '/api/auth/v1/billing', { cookie: ana.cookie })).body as { prices: { annual: unknown } };
    expect(body.prices.annual).toBeNull();
    expect((await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'annual' } })).status).toBe(503);
  });

  it('opens Stripe Checkout for the signed-in person and nobody else', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    expect((await t.call('POST', '/api/auth/v1/billing/checkout', { body: { interval: 'monthly' } })).status).toBe(401);
    expect((await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'weekly' } })).status).toBe(400);
    const r = await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'annual' } });
    expect(r.body).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    expect(t.stripe.state.checkouts[0]).toMatchObject({
      price: 'price_anual',
      userId: ana.id,
      email: 'ana@example.com',
      customerId: null,
      successUrl: `${ORIGIN}/siena-plus?pago=ok`,
      cancelUrl: `${ORIGIN}/siena-plus?pago=cancelado`,
    });
    // Paying grants nothing by itself: only Stripe's webhook does.
    expect(t.plan(ana.id).plan).toBe('FREE');
  });

  it('rejects a webhook with a wrong or old signature, and one from nobody', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    const e = event('customer.subscription.created', subscription({ metadata: { user_id: ana.id } }), 1);
    expect((await t.webhook(e, { secret: 'whsec_otro' })).status).toBe(400);
    expect((await t.webhook(e, { at: Math.floor(t.now().getTime() / 1000) - 3600 })).status).toBe(400);
    expect((await t.webhook(e, { signature: 'nada' })).status).toBe(400);
    expect((await t.call('POST', '/api/auth/v1/billing/webhook', { raw: JSON.stringify(e) })).status).toBe(400);
    expect(t.plan(ana.id).plan).toBe('FREE');
    expect((await t.webhook(e)).status).toBe(200);
    expect(t.plan(ana.id).plan).toBe('PLUS');
  });

  it('gives Siena+ when the payment page finishes, until the end of the paid period, and thanks by email', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    t.stripe.state.subscription = subscription({ metadata: { user_id: ana.id } });
    const done = event('checkout.session.completed', { mode: 'subscription', customer: 'cus_ana', subscription: 'sub_1', client_reference_id: ana.id }, 100);
    expect((await t.webhook(done)).status).toBe(200);
    expect(t.plan(ana.id)).toMatchObject({ plan: 'PLUS', until: '2026-11-05', source: 'STRIPE' });
    expect(t.store.user(ana.id)!.stripe_customer_id).toBe('cus_ana');
    expect(t.mails.some((m) => m.to === 'ana@example.com' && m.subject === 'Siena+: tu suscripción está activa')).toBe(true);
    // Now she can manage it, and cannot subscribe twice.
    expect((await t.call('GET', '/api/auth/v1/billing', { cookie: ana.cookie })).body).toMatchObject({ paying: true, canManage: true });
    expect((await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'monthly' } })).status).toBe(409);
    const portal = await t.call('POST', '/api/auth/v1/billing/portal', { cookie: ana.cookie });
    expect(portal.body).toEqual({ url: 'https://billing.stripe.com/p/session/test_1' });
    expect(t.stripe.state.portals[0]).toMatchObject({ customerId: 'cus_ana', returnUrl: `${ORIGIN}/siena-plus` });
    // The first payment also arrives as a subscription event: the same grant, no second row.
    expect((await t.webhook(event('customer.subscription.created', subscription({ metadata: { user_id: ana.id } }), 101))).status).toBe(200);
    expect(t.store.subscriptionsOf(ana.id).filter((s) => s.source === 'STRIPE')).toHaveLength(1);
    // Someone who never paid has no portal.
    const beto = await t.onboard('beto@example.com', 'Beto', 'tarde lluviosa junto al rio claro');
    expect((await t.call('POST', '/api/auth/v1/billing/portal', { cookie: beto.cookie })).status).toBe(404);
  });

  it('handles each Stripe event once, and lets Stripe retry one that failed halfway', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    t.stripe.state.subscription = subscription({ metadata: { user_id: ana.id } });
    const done = event('checkout.session.completed', { mode: 'subscription', customer: 'cus_ana', subscription: 'sub_1', client_reference_id: ana.id }, 100);
    t.stripe.state.failSubscription = true;
    expect((await t.webhook(done)).status).toBe(500); // Stripe will retry
    expect(t.plan(ana.id).plan).toBe('FREE');
    t.stripe.state.failSubscription = false;
    expect((await t.webhook(done)).status).toBe(200); // the retry works
    expect(t.plan(ana.id).plan).toBe('PLUS');
    const calls = t.stripe.state.subscriptionCalls;
    expect((await t.webhook(done)).status).toBe(200); // a repeat is acknowledged and ignored
    expect(t.stripe.state.subscriptionCalls).toBe(calls);
  });

  it('moves the end on each renewal and never backwards', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    const sub = (end: string, status = 'active') => subscription({ metadata: { user_id: ana.id }, current_period_end: seconds(end), status });
    await t.webhook(event('customer.subscription.created', sub('2026-11-05T12:00:00Z'), 100));
    await t.webhook(event('customer.subscription.updated', sub('2026-12-05T12:00:00Z'), 200)); // renewal
    expect(t.plan(ana.id).until).toBe('2026-12-05');
    await t.webhook(event('customer.subscription.updated', sub('2026-11-05T12:00:00Z'), 150)); // an old one arriving late
    expect(t.plan(ana.id).until).toBe('2026-12-05');
  });

  it('keeps the paid period when a renewal fails, and ends when Stripe gives up or the subscription is canceled', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    const sub = (status: string) => subscription({ metadata: { user_id: ana.id }, status });
    await t.webhook(event('customer.subscription.created', sub('active'), 100));
    await t.webhook(event('customer.subscription.updated', sub('past_due'), 200));
    expect(t.plan(ana.id)).toMatchObject({ plan: 'PLUS', until: '2026-11-05' });
    await t.webhook(event('customer.subscription.updated', sub('unpaid'), 300));
    expect(t.plan(ana.id).plan).toBe('FREE');
    expect(t.mails.some((m) => m.subject === 'Siena+: tu suscripción terminó')).toBe(true);
    // Back later: a new payment on the same subscription starts it again.
    await t.webhook(event('customer.subscription.updated', sub('active'), 400));
    expect(t.plan(ana.id).plan).toBe('PLUS');
    await t.webhook(event('customer.subscription.deleted', sub('active'), 500)); // deleted wins over what its object said
    expect(t.plan(ana.id).plan).toBe('FREE');
  });

  it('does not grant an unfinished first payment, nor a subscription of nobody, nor steal a customer', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    const beto = await t.onboard('beto@example.com', 'Beto', 'tarde lluviosa junto al rio claro');
    await t.webhook(event('customer.subscription.created', subscription({ metadata: { user_id: ana.id }, status: 'incomplete' }), 100));
    expect(t.plan(ana.id).plan).toBe('FREE');
    expect((await t.webhook(event('customer.subscription.created', subscription({ metadata: { user_id: 'nadie' }, customer: 'cus_x' }), 101))).status).toBe(200);
    // cus_ana is Ana's; an event naming Beto for the same customer changes nothing.
    await t.webhook(event('customer.subscription.created', subscription({ metadata: { user_id: ana.id } }), 102));
    await t.webhook(event('customer.subscription.created', subscription({ id: 'sub_2', metadata: { user_id: beto.id } }), 103));
    expect(t.plan(ana.id).plan).toBe('PLUS');
    expect(t.plan(beto.id).plan).toBe('FREE');
    // Events of other kinds are acknowledged and ignored.
    expect((await t.webhook(event('invoice.paid', { id: 'in_1' }, 104))).status).toBe(200);
  });

  it('protects a paying account from being sent to Free or deleted while Stripe keeps charging', async () => {
    const t = await start();
    const a = await t.admin();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    await t.webhook(event('customer.subscription.created', subscription({ metadata: { user_id: ana.id } }), 100));
    expect((await t.call('PATCH', `/api/auth/v1/users/${ana.id}`, { cookie: a, body: { plan: 'FREE' } })).body).toMatchObject({ error: 'pays_by_card' });
    expect((await t.call('DELETE', `/api/auth/v1/users/${ana.id}`, { cookie: a })).body).toMatchObject({ error: 'pays_by_card' });
    expect(t.plan(ana.id).plan).toBe('PLUS');
    // Once Stripe ends it, the admin can.
    await t.webhook(event('customer.subscription.deleted', subscription({ metadata: { user_id: ana.id } }), 200));
    expect((await t.call('DELETE', `/api/auth/v1/users/${ana.id}`, { cookie: a })).status).toBe(200);
  });

  it('chains with an admin gift or a promo code, and reports payments on in the server status', async () => {
    const t = await start();
    const a = await t.admin();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    await t.call('PATCH', `/api/auth/v1/users/${ana.id}`, { cookie: a, body: { plan: 'PLUS', planUntil: '2026-10-20' } });
    await t.webhook(event('customer.subscription.created', subscription({ metadata: { user_id: ana.id } }), 100));
    expect(t.plan(ana.id)).toMatchObject({ plan: 'PLUS', until: '2026-11-05' });
    expect((await t.call('GET', '/api/auth/v1/server-status', { cookie: a })).body).toMatchObject({ payments: true });
  });
});
