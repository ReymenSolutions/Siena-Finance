import { createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRelay } from '../src/app';
import type { RelayOptions } from '../src/app';
import { coverage } from '../src/billing';
import type { Mail } from '../src/mailer';
import type { MercadoPagoClient } from '../src/mercadopago';
import type { SalesDashboard } from '../src/sales';
import { RelayStore } from '../src/store';
import type { StripeClient } from '../src/stripe';
import { hashPassword } from '../src/web-auth';

const ORIGIN = 'https://siena.example';
const ADMIN_PW = 'la contraseña del administrador';
const WHSEC = 'whsec_pruebaDelWebhook123';
const MP_SECRET = 'secreto-de-webhooks-de-prueba-123';
let ADMIN_HASH = '';
beforeAll(async () => {
  ADMIN_HASH = await hashPassword(ADMIN_PW);
});
const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((c) => c()));

async function start(options: Partial<RelayOptions> = {}, withLifetime = true) {
  const store = new RelayStore(':memory:');
  let clock = new Date('2026-10-05T18:00:00.000Z'); // noon in Mexico City
  const mails: Mail[] = [];
  const stripeState = { onces: [] as Record<string, unknown>[], subscription: undefined as unknown };
  const stripe: StripeClient = {
    async checkout() {
      return { url: 'https://checkout.stripe.com/c/pay/cs_test_sub' };
    },
    async checkoutOnce(p) {
      stripeState.onces.push(p);
      return { url: 'https://checkout.stripe.com/c/pay/cs_test_once' };
    },
    async portal() {
      return { url: 'https://billing.stripe.com/p/session/test' };
    },
    async subscription() {
      return stripeState.subscription;
    },
    async price(id) {
      return id === 'price_anual' ? { unit_amount: 39900, currency: 'mxn', recurring: { interval: 'year' } } : { unit_amount: 4900, currency: 'mxn', recurring: { interval: 'month' } };
    },
  };
  const mpPayments = new Map<string, Record<string, unknown>>();
  const mp: MercadoPagoClient = {
    async preference() {
      return { url: 'https://www.mercadopago.com.mx/checkout/v1/redirect?pref_id=1' };
    },
    async payment(id) {
      return mpPayments.get(id);
    },
  };
  const handle = createRelay({
    store,
    now: () => clock,
    webPasswordHash: ADMIN_HASH,
    adminLogin: 'reynol@example.com',
    publicOrigin: ORIGIN,
    sendMail: async (m) => void mails.push(m),
    secretKey: randomBytes(32),
    stripe: { secretKey: 'sk_test_clavePrueba123', webhookSecret: WHSEC, prices: { monthly: 'price_mensual', annual: 'price_anual' } },
    stripeClient: stripe,
    mercadoPago: { accessToken: 'TEST-token', webhookSecret: MP_SECRET },
    mpClient: mp,
    ...(withLifetime ? { lifetimePrice: 1499 } : {}),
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
        ...(init.body !== undefined || init.raw !== undefined ? { 'content-type': 'application/json' } : {}),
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
  const onboard = async (email: string, name: string, password = 'cielo azul sobre el monte verde') => {
    const inv = await call('POST', '/api/auth/v1/users/invites', { cookie: await admin(), body: { email } });
    const token = /invite=(sui_[A-Za-z0-9_-]{43})/.exec(String(inv.body.link))![1]!;
    const r = await call('POST', '/api/auth/v1/invites/accept', { body: { token, name, password } });
    expect(r.status).toBe(201);
    return { cookie: r.cookie!, id: store.userByEmail(email)!.id };
  };
  let eventNumber = 0;
  const stripeEvent = (type: string, object: unknown) => {
    const raw = JSON.stringify({ id: `evt_${++eventNumber}`, type, created: Math.floor(clock.getTime() / 1000), data: { object } });
    const t = Math.floor(clock.getTime() / 1000);
    return call('POST', '/api/auth/v1/billing/webhook', { raw, headers: { 'stripe-signature': `t=${t},v1=${createHmac('sha256', WHSEC).update(`${t}.${raw}`).digest('hex')}` } });
  };
  const mpNotice = (paymentId: string) => {
    const ts = String(clock.getTime());
    const sig = `ts=${ts},v1=${createHmac('sha256', MP_SECRET).update(`id:${paymentId};request-id:r1;ts:${ts};`).digest('hex')}`;
    return call('POST', `/api/auth/v1/billing/mercadopago/webhook?data.id=${paymentId}&type=payment`, { raw: JSON.stringify({ type: 'payment', data: { id: paymentId } }), headers: { 'x-signature': sig, 'x-request-id': 'r1' } });
  };
  const plan = (userId: string) => coverage(store, userId, clock.toISOString().slice(0, 10));
  const sale = (userId: string, term: 'monthly' | 'annual' | 'lifetime', extra: Record<string, unknown> = {}) => ({
    id: `cs_${++eventNumber}`,
    mode: 'payment',
    payment_status: 'paid',
    customer: `cus_${userId.slice(0, 6)}`,
    client_reference_id: userId,
    metadata: { user_id: userId, term },
    amount_total: term === 'monthly' ? 4900 : term === 'annual' ? 39900 : 149900,
    currency: 'mxn',
    payment_intent: `pi_${eventNumber}`,
    ...extra,
  });
  return { store, call, admin, onboard, stripeEvent, mpNotice, mpPayments, stripeState, mails, plan, sale, advance: (ms: number) => (clock = new Date(clock.getTime() + ms)), now: () => clock };
}

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);

describe('buying Siena+ once', () => {
  it('offers a month, a year and, when the server sets its price, for life', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana');
    expect((await t.call('GET', '/api/auth/v1/billing', { cookie: ana.cookie })).body).toMatchObject({
      oneTime: { available: true, prices: { monthly: { amount: 49 }, annual: { amount: 399 }, lifetime: { amount: 1499 } }, methods: { card: true, mercadopago: true } },
    });
    const off = await start({}, false);
    const beto = await off.onboard('beto@example.com', 'Beto');
    expect((await off.call('GET', '/api/auth/v1/billing', { cookie: beto.cookie })).body).toMatchObject({ oneTime: { prices: { lifetime: null } } });
    expect((await off.call('POST', '/api/auth/v1/billing/checkout', { cookie: beto.cookie, body: { interval: 'lifetime', method: 'card', renew: false } })).body).toMatchObject({ error: 'not_offered' });
    expect((await off.call('POST', '/api/auth/v1/billing/checkout', { cookie: beto.cookie, body: { interval: 'lifetime', method: 'mercadopago' } })).body).toMatchObject({ error: 'not_offered' });
  });

  it('opens a single card payment with its price, or the renewing subscription, as asked', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana');
    const once = await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'lifetime', method: 'card', renew: false } });
    expect(once.body).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_once' });
    expect(t.stripeState.onces[0]).toMatchObject({ term: 'lifetime', amountCents: 149900, userId: ana.id, email: 'ana@example.com' });
    await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'monthly', method: 'card', renew: false } });
    expect(t.stripeState.onces[1]).toMatchObject({ term: 'monthly', amountCents: 4900 });
    expect((await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'annual', method: 'card' } })).body).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_sub' });
    expect((await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'lifetime', method: 'card', renew: true } })).status).toBe(400); // a subscription is never for life
  });

  it('a paid card payment gives the days, adds them after what is left, and a year or life follow', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana');
    expect((await t.stripeEvent('checkout.session.completed', t.sale(ana.id, 'monthly'))).status).toBe(200);
    expect(t.plan(ana.id)).toMatchObject({ plan: 'PLUS', until: '2026-11-03', source: 'STRIPE' });
    expect(t.mails.some((m) => m.subject === 'Siena+: recibimos tu pago' && m.to === 'ana@example.com')).toBe(true);
    await t.stripeEvent('checkout.session.completed', t.sale(ana.id, 'annual'));
    expect(t.plan(ana.id).until).toBe('2027-11-03'); // a year after the month
    await t.stripeEvent('checkout.session.completed', t.sale(ana.id, 'lifetime'));
    expect(t.plan(ana.id)).toMatchObject({ plan: 'PLUS', until: null });
    // Nothing more to buy, and it is not a «subscription» that someone must cancel.
    expect((await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'monthly', method: 'card', renew: false } })).body).toMatchObject({ error: 'no_end' });
    expect((await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'monthly', method: 'mercadopago' } })).body).toMatchObject({ error: 'no_end' });
    expect(t.store.activeStripeSubscription(ana.id, '2026-10-05')).toBeUndefined();
  });

  it('waits for a delayed method (OXXO) and ignores a wrong amount, a repeat and a stranger', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana');
    const unpaid = t.sale(ana.id, 'annual', { payment_status: 'unpaid' });
    await t.stripeEvent('checkout.session.completed', unpaid);
    expect(t.plan(ana.id).plan).toBe('FREE');
    await t.stripeEvent('checkout.session.async_payment_succeeded', { ...unpaid, payment_status: 'paid' });
    expect(t.plan(ana.id)).toMatchObject({ plan: 'PLUS', until: '2027-10-04' });
    await t.stripeEvent('checkout.session.async_payment_succeeded', { ...unpaid, payment_status: 'paid' }); // same session, other event
    expect(t.store.subscriptionsOf(ana.id)).toHaveLength(1);
    const beto = await t.onboard('beto@example.com', 'Beto');
    await t.stripeEvent('checkout.session.completed', t.sale(beto.id, 'annual', { amount_total: 4900 })); // paid the month's price for a year
    await t.stripeEvent('checkout.session.completed', t.sale(beto.id, 'monthly', { currency: 'usd' }));
    await t.stripeEvent('checkout.session.completed', t.sale(beto.id, 'lifetime', { amount_total: 100 }));
    await t.stripeEvent('checkout.session.completed', t.sale('00000000-0000-0000-0000-000000000000', 'monthly', { customer: null }));
    expect(t.plan(beto.id).plan).toBe('FREE');
  });

  it('a full refund takes the days back and marks the sale; a partial one changes nothing', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana');
    const s = t.sale(ana.id, 'annual');
    await t.stripeEvent('checkout.session.completed', s);
    expect(t.plan(ana.id).plan).toBe('PLUS');
    await t.stripeEvent('charge.refunded', { id: 'ch_1', refunded: false, payment_intent: s.payment_intent });
    expect(t.plan(ana.id).plan).toBe('PLUS');
    await t.stripeEvent('charge.refunded', { id: 'ch_1', refunded: true, payment_intent: s.payment_intent });
    expect(t.plan(ana.id).plan).toBe('FREE');
    expect(t.store.recentSales(5)[0]).toMatchObject({ status: 'REFUNDED' });
  });

  it('Mercado Pago can be for life too, and its sale is counted', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana');
    t.mpPayments.set('7001', { id: 7001, status: 'approved', external_reference: `siena:${ana.id}:lifetime:abcdef123456`, transaction_amount: 1499, currency_id: 'MXN' });
    await t.mpNotice('7001');
    expect(t.plan(ana.id)).toMatchObject({ plan: 'PLUS', until: null, source: 'MERCADO_PAGO' });
    expect(t.store.recentSales(1)[0]).toMatchObject({ provider: 'MERCADO_PAGO', mode: 'ONE_TIME', term: 'LIFETIME', amount: 149900, status: 'PAID' });
    t.mpPayments.set('7001', { id: 7001, status: 'refunded', external_reference: `siena:${ana.id}:lifetime:abcdef123456`, transaction_amount: 1499, currency_id: 'MXN' });
    await t.mpNotice('7001');
    expect(t.plan(ana.id).plan).toBe('FREE');
    expect(t.store.recentSales(1)[0]).toMatchObject({ status: 'REFUNDED' });
  });
});

describe('sales dashboard', () => {
  it('only an administrator sees it', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana');
    expect((await t.call('GET', '/api/auth/v1/billing/sales', { cookie: ana.cookie })).status).toBe(403);
    expect((await t.call('GET', '/api/auth/v1/billing/sales')).status).toBe(401);
    expect((await t.call('GET', '/api/auth/v1/billing/sales', { cookie: await t.admin() })).status).toBe(200);
  });

  it('adds up revenue, customers, recurring revenue, refunds and accounts', { timeout: 60_000 }, async () => {
    const t = await start();
    const a = await t.admin();
    const ana = await t.onboard('ana@example.com', 'Ana');
    const beto = await t.onboard('beto@example.com', 'Beto');
    const caro = await t.onboard('caro@example.com', 'Caro');
    await t.onboard('dani@example.com', 'Dani'); // joins, never pays
    // Ana: a card subscription, monthly. Beto: a year at once. Caro: a month through Mercado Pago, then refunded.
    const sub = (id: string, userId: string, interval: 'month' | 'year', end: string) => ({
      id,
      status: 'active',
      customer: `cus_${userId.slice(0, 6)}`,
      metadata: { user_id: userId },
      current_period_end: seconds(end),
      items: { data: [{ price: { recurring: { interval } } }] },
    });
    await t.stripeEvent('customer.subscription.created', sub('sub_ana', ana.id, 'month', '2026-11-05T12:00:00Z'));
    await t.stripeEvent('invoice.paid', { id: 'in_1', amount_paid: 4900, currency: 'mxn', subscription: 'sub_ana', payment_intent: 'pi_in_1' });
    await t.stripeEvent('invoice.paid', { id: 'in_1', amount_paid: 4900, currency: 'mxn', subscription: 'sub_ana', payment_intent: 'pi_in_1' }); // repeated
    await t.stripeEvent('checkout.session.completed', t.sale(beto.id, 'annual'));
    t.mpPayments.set('8001', { id: 8001, status: 'approved', external_reference: `siena:${caro.id}:monthly:abcdef123456`, transaction_amount: 49, currency_id: 'MXN' });
    await t.mpNotice('8001');
    t.mpPayments.set('8001', { id: 8001, status: 'refunded', external_reference: `siena:${caro.id}:monthly:abcdef123456`, transaction_amount: 49, currency_id: 'MXN' });
    await t.mpNotice('8001');
    // A gift is not revenue.
    await t.call('PATCH', `/api/auth/v1/users/${(await t.onboard('eli@example.com', 'Eli')).id}`, { cookie: a, body: { plan: 'PLUS', planUntil: '2027-01-01' } });

    const d = (await t.call('GET', '/api/auth/v1/billing/sales?days=28', { cookie: a })).body as unknown as SalesDashboard;
    expect(d.currency).toBe('MXN');
    expect(d.kpis.revenue).toEqual({ current: 4900 + 39900, previous: 0 }); // Caro's refunded month is not counted
    expect(d.kpis.orders.current).toBe(2);
    expect(d.kpis.averageTicket).toBe(Math.round((4900 + 39900) / 2));
    expect(d.kpis.mrr).toBe(4900); // Ana's subscription; Beto's year bought once does not recur
    expect(d.kpis.activeSubscriptions).toBe(1);
    expect(d.kpis.paidActive).toBe(2); // Ana and Beto (Caro was refunded, Eli's is a gift)
    expect(d.kpis.courtesies).toBe(1);
    expect(d.kpis.newCustomers.current).toBe(3); // Ana, Beto and Caro paid for the first time
    expect(d.kpis.payingCustomers).toBe(3);
    expect(d.kpis.refunds).toEqual({ count: 1, amount: 4900 });
    expect(d.kpis.accounts.total).toBe(6); // the administrator and five people
    expect(d.kpis.accounts.new.current).toBe(6); // all created today, the administrator's too
    expect(d.kpis.conversion).toBeCloseTo(2 / 5, 5);
    expect(d.byProvider.map((p) => [p.provider, p.amount])).toEqual([
      ['STRIPE', 44800],
    ]);
    expect(d.byKind.map((k) => [k.mode, k.term, k.amount, k.orders]).sort()).toEqual([
      ['ONE_TIME', 'YEAR', 39900, 1],
      ['SUBSCRIPTION', 'MONTH', 4900, 1],
    ]);
    // The daily series end today and add up to the totals.
    expect(d.series.days).toHaveLength(28);
    expect(d.series.days.at(-1)).toBe('2026-10-05');
    expect(d.series.revenue.reduce((n, v) => n + v, 0)).toBe(d.kpis.revenue.current);
    expect(d.series.revenue.at(-1)).toBe(44800);
    expect(d.series.newAccounts.reduce((n, v) => n + v, 0)).toBe(6);
    expect(d.series.paidActive.at(-1)).toBe(2);
    expect(d.series.paidActive[0]).toBe(0);
    // The newest first, with the names an administrator already sees, and the refunded one marked.
    expect(d.recent.map((r) => [r.name, r.status])).toEqual([['Caro', 'REFUNDED'], ['Beto', 'PAID'], ['Ana', 'PAID']]);
    expect(d.recent[0]).toMatchObject({ email: 'caro@example.com', provider: 'MERCADO_PAGO', term: 'MONTH' });
  });

  it('judges «today» in the days Siena+ is kept in, also in the evening when the local date is behind', { timeout: 60_000 }, async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana');
    t.advance(9 * 3_600_000); // 03:00 UTC on the 6th: still the 5th in Mexico City
    await t.stripeEvent('checkout.session.completed', t.sale(ana.id, 'lifetime'));
    const d = (await t.call('GET', '/api/auth/v1/billing/sales', { cookie: await t.admin() })).body as unknown as SalesDashboard;
    expect(d.series.days.at(-1)).toBe('2026-10-05');
    expect(d.kpis.paidActive).toBe(1);
    expect(d.kpis.lifetime).toBe(1);
    expect(d.series.paidActive.at(-1)).toBe(1);
    expect(d.kpis.revenue.current).toBe(149900);
  });

  it('compares with the period before, and counts a cancellation when a subscription ends', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana');
    const sub = (status: string) => ({ id: 'sub_ana', status, customer: 'cus_ana', metadata: { user_id: ana.id }, current_period_end: seconds('2026-12-05T12:00:00Z'), items: { data: [{ price: { recurring: { interval: 'year' } } }] } });
    await t.stripeEvent('customer.subscription.created', sub('active'));
    await t.stripeEvent('invoice.paid', { id: 'in_1', amount_paid: 39900, currency: 'mxn', subscription: 'sub_ana' });
    t.advance(40 * 86_400_000); // 40 days later that sale falls in the 28 days before the current ones
    const a = await t.admin();
    const later = (await t.call('GET', '/api/auth/v1/billing/sales?days=28', { cookie: a })).body as unknown as SalesDashboard;
    expect(later.kpis.revenue).toEqual({ current: 0, previous: 39900 });
    expect(later.kpis.mrr).toBe(Math.round(39900 / 12)); // an annual subscription counts a twelfth a month
    expect(later.kpis.cancellations).toBe(0);
    await t.stripeEvent('customer.subscription.deleted', sub('active'));
    const after = (await t.call('GET', '/api/auth/v1/billing/sales?days=28', { cookie: a })).body as unknown as SalesDashboard;
    expect(after.kpis.cancellations).toBe(1);
    expect(after.kpis.mrr).toBe(0);
    expect(after.kpis.paidActive).toBe(0);
  });
});
