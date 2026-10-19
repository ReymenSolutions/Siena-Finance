import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRelay } from '../src/app';
import type { RelayOptions } from '../src/app';
import { coverage } from '../src/billing';
import type { Mail } from '../src/mailer';
import { verifyMercadoPagoSignature } from '../src/mercadopago';
import type { MercadoPagoClient } from '../src/mercadopago';
import { RelayStore } from '../src/store';
import { hashPassword } from '../src/web-auth';

const ORIGIN = 'https://siena.example';
const ADMIN_PW = 'la contraseña del administrador';
const SECRET = 'secreto-de-webhooks-de-prueba-123';
let ADMIN_HASH = '';
beforeAll(async () => {
  ADMIN_HASH = await hashPassword(ADMIN_PW);
});
const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((c) => c()));

/** A fake Mercado Pago: records the preferences and answers payments with what the test sets. */
function fakeMp() {
  const state = {
    preferences: [] as Record<string, unknown>[],
    payments: new Map<string, Record<string, unknown>>(),
    failPayment: false,
    paymentCalls: 0,
  };
  const client: MercadoPagoClient = {
    async preference(p) {
      state.preferences.push(p);
      return { url: 'https://www.mercadopago.com.mx/checkout/v1/redirect?pref_id=1' };
    },
    async payment(id) {
      state.paymentCalls++;
      if (state.failPayment) throw new Error('Mercado Pago no responde');
      return state.payments.get(id);
    },
  };
  return { state, client };
}

async function start(options: Partial<RelayOptions> = {}, mp = fakeMp(), withMp = true) {
  const store = new RelayStore(':memory:');
  const clock = new Date('2026-10-05T12:00:00.000Z');
  const mails: Mail[] = [];
  const handle = createRelay({
    store,
    now: () => clock,
    webPasswordHash: ADMIN_HASH,
    adminLogin: 'reynol@example.com',
    publicOrigin: ORIGIN,
    sendMail: async (m) => void mails.push(m),
    secretKey: randomBytes(32),
    ...(withMp ? { mercadoPago: { accessToken: 'TEST-token-de-prueba', webhookSecret: SECRET }, mpClient: mp.client } : {}),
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
  const onboard = async (email: string, name: string, password: string) => {
    const inv = await call('POST', '/api/auth/v1/users/invites', { cookie: await admin(), body: { email } });
    const token = /invite=(sui_[A-Za-z0-9_-]{43})/.exec(String(inv.body.link))![1]!;
    const r = await call('POST', '/api/auth/v1/invites/accept', { body: { token, name, password } });
    expect(r.status).toBe(201);
    return { cookie: r.cookie!, id: store.userByEmail(email)!.id };
  };
  /** Mercado Pago's request: id in the URL, body, and a signature over «id:…;request-id:…;ts:…;». */
  const notify = (paymentId: string, opts: { secret?: string; type?: string; bodyId?: string; requestId?: string | null; signature?: string } = {}) => {
    const ts = String(clock.getTime());
    const requestId = opts.requestId === null ? undefined : (opts.requestId ?? 'req-123');
    const manifest = `id:${paymentId.toLowerCase()};${requestId ? `request-id:${requestId};` : ''}ts:${ts};`;
    const signature = opts.signature ?? `ts=${ts},v1=${createHmac('sha256', opts.secret ?? SECRET).update(manifest).digest('hex')}`;
    return call('POST', `/api/auth/v1/billing/mercadopago/webhook?data.id=${paymentId}&type=payment&source_news=webhooks`, {
      raw: JSON.stringify({ action: 'payment.updated', type: opts.type ?? 'payment', data: { id: opts.bodyId ?? paymentId } }),
      headers: { 'x-signature': signature, ...(requestId ? { 'x-request-id': requestId } : {}) },
    });
  };
  const today = () => clock.toISOString().slice(0, 10);
  const plan = (userId: string) => coverage(store, userId, today());
  const pay = (id: string, userId: string, interval: 'monthly' | 'annual', over: Record<string, unknown> = {}) =>
    mp.state.payments.set(id, { id: Number(id), status: 'approved', external_reference: `siena:${userId}:${interval}:abcdef123456`, transaction_amount: interval === 'monthly' ? 49 : 399, currency_id: 'MXN', ...over });
  return { store, call, admin, onboard, notify, mails, plan, mp, pay };
}

describe('Mercado Pago signature', () => {
  const sign = (manifest: string, secret = SECRET) => createHmac('sha256', secret).update(manifest).digest('hex');
  it('uses the lowercase payment id and leaves out what is absent', () => {
    expect(verifyMercadoPagoSignature({ signature: `ts=1,v1=${sign('id:abc123;request-id:r1;ts:1;')}`, requestId: 'r1', dataId: 'ABC123', secret: SECRET })).toBe(true);
    expect(verifyMercadoPagoSignature({ signature: `ts=1,v1=${sign('id:55;ts:1;')}`, requestId: undefined, dataId: '55', secret: SECRET })).toBe(true);
    expect(verifyMercadoPagoSignature({ signature: `ts=1,v1=${sign('id:55;request-id:r1;ts:1;', 'otro-secreto')}`, requestId: 'r1', dataId: '55', secret: SECRET })).toBe(false);
    expect(verifyMercadoPagoSignature({ signature: `ts=1,v1=${sign('id:55;request-id:r1;ts:1;')}`, requestId: 'r1', dataId: '56', secret: SECRET })).toBe(false); // another payment's id
    expect(verifyMercadoPagoSignature({ signature: `ts=2,v1=${sign('id:55;request-id:r1;ts:1;')}`, requestId: 'r1', dataId: '55', secret: SECRET })).toBe(false); // another ts
    expect(verifyMercadoPagoSignature({ signature: undefined, requestId: 'r1', dataId: '55', secret: SECRET })).toBe(false);
    expect(verifyMercadoPagoSignature({ signature: 'ts=1,v1=zz', requestId: 'r1', dataId: '55', secret: SECRET })).toBe(false);
  });
});

describe('Siena+ with Mercado Pago', () => {
  it('is off without it, and the app is told which methods exist', async () => {
    const off = await start({}, fakeMp(), false);
    const ana = await off.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    expect((await off.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'monthly', method: 'mercadopago' } })).status).toBe(503);
    expect((await off.notify('77')).status).toBe(503);
    const on = await start();
    const beto = await on.onboard('beto@example.com', 'Beto', 'tarde lluviosa junto al rio claro');
    expect((await on.call('GET', '/api/auth/v1/billing', { cookie: beto.cookie })).body).toMatchObject({
      available: true,
      methods: { card: false, mercadopago: true },
      prices: { monthly: { amount: 49, currency: 'MXN' }, annual: { amount: 399, currency: 'MXN' } },
    });
  });

  it('opens Checkout Pro with the right amount, a reference that ties the payment to the account, and signed webhooks only', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    expect((await t.call('POST', '/api/auth/v1/billing/checkout', { body: { interval: 'monthly', method: 'mercadopago' } })).status).toBe(401);
    const r = await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'annual', method: 'mercadopago' } });
    expect(r.body).toEqual({ url: 'https://www.mercadopago.com.mx/checkout/v1/redirect?pref_id=1' });
    expect(t.mp.state.preferences[0]).toMatchObject({
      amount: 399,
      email: 'ana@example.com',
      userId: ana.id,
      interval: 'annual',
      successUrl: `${ORIGIN}/siena-plus?pago=ok`,
      pendingUrl: `${ORIGIN}/siena-plus?pago=pendiente`,
      failureUrl: `${ORIGIN}/siena-plus?pago=cancelado`,
      notificationUrl: `${ORIGIN}/api/auth/v1/billing/mercadopago/webhook?source_news=webhooks`,
    });
    expect(String(t.mp.state.preferences[0]!.reference)).toMatch(new RegExp(`^siena:${ana.id}:annual:[0-9a-f]{12}$`));
    await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'monthly', method: 'mercadopago' } });
    expect(t.mp.state.preferences[1]).toMatchObject({ amount: 49 });
    expect(t.plan(ana.id).plan).toBe('FREE'); // coming back from the page gives nothing by itself
  });

  it('gives the days of an approved payment once, adds the next one after them, and thanks by email', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    t.pay('1001', ana.id, 'monthly');
    expect((await t.notify('1001', { secret: 'otro' })).status).toBe(401);
    expect(t.plan(ana.id).plan).toBe('FREE');
    expect((await t.notify('1001')).status).toBe(200);
    expect(t.plan(ana.id)).toMatchObject({ plan: 'PLUS', until: '2026-11-03', source: 'MERCADO_PAGO' });
    expect(t.mails.some((m) => m.to === 'ana@example.com' && m.subject === 'Siena+: recibimos tu pago' && m.text.includes('2026-11-03'))).toBe(true);
    // The same notice again (they repeat): nothing more is given.
    await t.notify('1001');
    expect(t.plan(ana.id).until).toBe('2026-11-03');
    expect(t.store.subscriptionsOf(ana.id).filter((s) => s.source === 'MERCADO_PAGO')).toHaveLength(1);
    // Paying again early: a year that starts after the month.
    t.pay('1002', ana.id, 'annual');
    await t.notify('1002');
    expect(t.plan(ana.id)).toMatchObject({ plan: 'PLUS', until: '2027-11-03' });
  });

  it('waits for a pending payment (an OXXO slip) and gives the days when it is approved', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    t.pay('2001', ana.id, 'monthly', { status: 'pending' });
    await t.notify('2001');
    expect(t.plan(ana.id).plan).toBe('FREE');
    t.pay('2001', ana.id, 'monthly');
    await t.notify('2001');
    expect(t.plan(ana.id).plan).toBe('PLUS');
  });

  it('ignores what is not a correct Siena+ payment', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    t.pay('3001', ana.id, 'annual', { transaction_amount: 49 }); // paid the monthly price for a year
    t.pay('3002', ana.id, 'monthly', { currency_id: 'USD' });
    t.pay('3003', ana.id, 'monthly', { external_reference: 'otra-venta-123' }); // something else sold with the same account
    t.pay('3004', '00000000-0000-0000-0000-000000000000', 'monthly'); // an account that does not exist
    t.pay('3005', ana.id, 'monthly', { status: 'rejected' });
    for (const id of ['3001', '3002', '3003', '3004', '3005']) expect((await t.notify(id)).status).toBe(200);
    expect(t.plan(ana.id).plan).toBe('FREE');
    // A notice whose body names another payment than the signed one, or that is not about a payment.
    t.pay('3006', ana.id, 'monthly');
    expect((await t.notify('3006', { bodyId: '3001' })).status).toBe(200);
    expect((await t.notify('3006', { type: 'merchant_order' })).status).toBe(200);
    expect((await t.notify('3006', { requestId: null, signature: 'ts=1,v1=' + '0'.repeat(64) })).status).toBe(401);
    expect(t.plan(ana.id).plan).toBe('FREE');
  });

  it('takes the days back on a refund or a chargeback, and lets Mercado Pago retry a failure', async () => {
    const t = await start();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    t.mp.state.failPayment = true;
    t.pay('4001', ana.id, 'monthly');
    expect((await t.notify('4001')).status).toBe(500); // it will retry
    expect(t.plan(ana.id).plan).toBe('FREE');
    t.mp.state.failPayment = false;
    expect((await t.notify('4001')).status).toBe(200);
    expect(t.plan(ana.id).plan).toBe('PLUS');
    t.pay('4001', ana.id, 'monthly', { status: 'refunded' });
    await t.notify('4001');
    expect(t.plan(ana.id).plan).toBe('FREE');
    t.pay('4002', ana.id, 'monthly');
    await t.notify('4002');
    expect(t.plan(ana.id).plan).toBe('PLUS');
    t.pay('4002', ana.id, 'monthly', { status: 'charged_back' });
    await t.notify('4002');
    expect(t.plan(ana.id).plan).toBe('FREE');
  });

  it('does not charge twice for what is already covered: a card subscription, or a gift with no end', async () => {
    const t = await start();
    const a = await t.admin();
    const ana = await t.onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    const beto = await t.onboard('beto@example.com', 'Beto', 'tarde lluviosa junto al rio claro');
    t.store.applyStripeSubscription({ subId: 'sub_1', userId: ana.id, endsOn: '2026-11-05', eventCreated: 1, at: '2026-10-05T12:00:00.000Z' });
    expect((await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: ana.cookie, body: { interval: 'monthly', method: 'mercadopago' } })).body).toMatchObject({ error: 'already_subscribed' });
    await t.call('PATCH', `/api/auth/v1/users/${beto.id}`, { cookie: a, body: { plan: 'PLUS', planUntil: null } });
    expect((await t.call('POST', '/api/auth/v1/billing/checkout', { cookie: beto.cookie, body: { interval: 'monthly', method: 'mercadopago' } })).body).toMatchObject({ error: 'no_end' });
    expect((await t.call('GET', '/api/auth/v1/server-status', { cookie: a })).body).toMatchObject({ payments: true, paymentMethods: { card: false, mercadopago: true } });
  });
});

describe('subscriptions table from before Mercado Pago', () => {
  it('is rebuilt once keeping every row, and then accepts the new source', () => {
    // QAE-002: own temp dir under os.tmpdir(), independent of the agent's folders.
    const dir = mkdtempSync(join(tmpdir(), 'siena-mp-migration-'));
    const file = join(dir, 'relay.db');
    // A real database with a user…
    const first = new RelayStore(file);
    first.insertUser({ id: 'u1', email: 'a@x.com', name: 'A', passwordHash: 'x', role: 'ADMIN', personalSpace: 'u1', at: '2026-10-01T00:00:00Z' });
    first.close();
    // …whose subscriptions table is put back the way it was before (four sources only).
    const old = new DatabaseSync(file);
    old.exec(`DROP TABLE subscriptions;
      CREATE TABLE subscriptions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users (id),
        plan TEXT NOT NULL CHECK (plan IN ('PLUS')),
        source TEXT NOT NULL CHECK (source IN ('ADMIN', 'PROMO', 'APP_STORE', 'STRIPE')),
        status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'CANCELED')),
        starts_on TEXT NOT NULL,
        ends_on TEXT,
        external_ref TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL,
        canceled_at TEXT
      );
      INSERT INTO subscriptions VALUES ('s1', 'u1', 'PLUS', 'PROMO', 'ACTIVE', '2026-10-01', '2026-10-31', 'SIENA-ABC', NULL, '2026-10-01T00:00:00Z', NULL);`);
    expect(() => old.exec("INSERT INTO subscriptions VALUES ('sx', 'u1', 'PLUS', 'MERCADO_PAGO', 'ACTIVE', '2026-10-01', NULL, NULL, NULL, '2026-10-01T00:00:00Z', NULL)")).toThrow(); // the old table refuses it
    old.close();
    const store = new RelayStore(file);
    expect(store.subscriptionsOf('u1').map((s) => [s.id, s.source, s.ends_on])).toEqual([['s1', 'PROMO', '2026-10-31']]);
    store.insertSubscription({ id: 's2', userId: 'u1', source: 'MERCADO_PAGO', startsOn: '2026-11-01', endsOn: '2026-11-30', externalRef: '123', createdBy: null, at: '2026-10-05T00:00:00Z' });
    expect(store.subscriptionsOf('u1')).toHaveLength(2);
    store.close();
    // Opening it again changes nothing.
    const again = new RelayStore(file);
    expect(again.subscriptionsOf('u1')).toHaveLength(2);
    again.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
