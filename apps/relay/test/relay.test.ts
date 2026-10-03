import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestEnv } from '../../../packages/domain/src/testing/env';
import type { RelayOptions } from '../src/app';
import { createRelay } from '../src/app';
import { RelayStore } from '../src/store';

const PAIRING = 'codigo-de-emparejamiento-123';
const servers: { close(): void }[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function start(options: Partial<RelayOptions> = {}) {
  const store = new RelayStore(':memory:');
  let clock = new Date('2026-09-15T18:00:00.000Z');
  const pushes: { to: string; title: string; body: string; data: Record<string, string> }[] = [];
  const handle = createRelay({
    store,
    pairingCode: PAIRING,
    now: () => clock,
    sendPush: async (m) => void pushes.push(m),
    ...options,
  });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  servers.push({ close: () => (server.close(), store.close()) });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/shortcuts/v1`;

  const call = async (method: string, path: string, init: { auth?: string; body?: unknown; headers?: Record<string, string>; https?: boolean } = {}) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(init.https === false ? {} : { 'x-forwarded-proto': 'https' }),
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.auth ? { authorization: init.auth } : {}),
        ...init.headers,
      },
      ...(init.body !== undefined ? { body: typeof init.body === 'string' ? init.body : JSON.stringify(init.body) } : {}),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };

  const pair = async (name = 'iPhone') => {
    const r = await call('POST', '/devices', { headers: { 'x-siena-pairing-code': PAIRING }, body: { name } });
    expect(r.status).toBe(201);
    return `Device ${String(r.body.deviceId)}.${String(r.body.deviceSecret)}`;
  };
  const connect = async (device: string, body: Record<string, unknown> = {}) => {
    const r = await call('POST', '/integrations', { auth: device, body });
    expect(r.status).toBe(201);
    return { id: String(r.body.integrationId), token: `Bearer ${String(r.body.token)}`, raw: String(r.body.token) };
  };
  const purchase = (token: string, body: Record<string, unknown>) => call('POST', '/transactions', { auth: token, body });
  const inbox = async (device: string) => (await call('GET', '/inbox', { auth: device })).body.events as { id: string; eventId: string; payload: Record<string, unknown> }[];

  return { store, call, pair, connect, purchase, inbox, pushes, setClock: (iso: string) => (clock = new Date(iso)) };
}

describe('relay: Shortcut transactions', () => {
  it('1. valid purchase is accepted, validated and queued for the phone only', async () => {
    const r = await start();
    const device = await r.pair();
    const { token } = await r.connect(device);
    const res = await r.purchase(token, { eventId: 'evt-000000001', amount: '$349.90', currency: 'MXN', merchant: 'COSTCO 123', paymentMethod: 'APPLE_PAY', source: 'IOS_SHORTCUT' });
    expect(res).toEqual({ status: 202, body: { ok: true, status: 'received', eventId: 'evt-000000001', message: 'Siena recibió $349.90 MXN · COSTCO 123' } });
    const [event] = await r.inbox(device);
    expect(event!.payload).toEqual({
      eventId: 'evt-000000001', amount: '349.90', currency: 'MXN', merchant: 'COSTCO 123', transactionDate: null, paymentMethod: 'APPLE_PAY', isTest: false,
    });
  });

  it('1b. the installable Shortcut sends only amount and merchant: the relay names the event', async () => {
    const r = await start();
    const device = await r.pair();
    const { token } = await r.connect(device);
    const res = await r.purchase(token, { amount: '$89.50', merchant: 'Starbucks', card: 'Nu Mastercard Gold', paymentMethod: 'APPLE_PAY' });
    expect(res.status).toBe(202);
    expect(String(res.body.eventId)).toMatch(/^srv-/);
    // Two taps of the same amount are two purchases (the phone still merges an accidental double run).
    expect((await r.purchase(token, { amount: '$89.50', merchant: 'Starbucks' })).status).toBe(202);
    expect((await r.inbox(device)).map((e) => [e.payload.amount, e.payload.card])).toEqual([['89.50', 'Nu Mastercard Gold'], ['89.50', undefined]]);
  });

  it('2. invalid or malformed tokens are rejected', async () => {
    const r = await start();
    await r.connect(await r.pair());
    expect((await r.purchase('Bearer sst_' + 'A'.repeat(43), { eventId: 'evt-000000002', amount: 1 })).status).toBe(401);
    expect((await r.purchase('Bearer nope', { eventId: 'evt-000000002', amount: 1 })).status).toBe(401);
    expect((await r.call('POST', '/transactions', { body: { eventId: 'evt-000000002', amount: 1 } })).status).toBe(401);
  });

  it('3. revoked and rotated tokens stop working immediately', async () => {
    const r = await start();
    const device = await r.pair();
    const first = await r.connect(device);
    const rotated = await r.call('POST', `/integrations/${first.id}/token`, { auth: device });
    expect(rotated.status).toBe(200);
    expect((await r.purchase(first.token, { eventId: 'evt-000000003', amount: 1 })).status).toBe(401);
    const second = `Bearer ${String(rotated.body.token)}`;
    expect((await r.purchase(second, { eventId: 'evt-000000003', amount: 1 })).status).toBe(202);
    expect((await r.call('DELETE', `/integrations/${first.id}`, { auth: device })).status).toBe(200);
    expect((await r.purchase(second, { eventId: 'evt-000000004', amount: 1 })).status).toBe(401);
  });

  it('4–5. invalid amount or incomplete payload: 422, nothing queued, audited', async () => {
    const r = await start();
    const device = await r.pair();
    const { token } = await r.connect(device);
    for (const body of [{ eventId: 'evt-000000005', amount: 'abc' }, { eventId: 'evt-000000005', amount: -3 }, { eventId: 'evt-000000005', amount: 5_000_000 }, { merchant: 'Sin monto' }, { eventId: 'x', amount: 10 }, {}]) {
      const res = await r.purchase(token, body);
      expect(res.status).toBe(422);
      expect(res.body.ok).toBe(false);
    }
    expect(await r.inbox(device)).toHaveLength(0);
    expect(r.store.auditTrail().filter((a) => a.action === 'SHORTCUT_TRANSACTION_REJECTED')).toHaveLength(6);
  });

  it('a server without accounts tells an unpaired browser that there are no accounts (not «signed out»)', async () => {
    const r = await start();
    const res = await r.call('GET', '/../../auth/v1/me', { headers: { 'x-siena-request': '1' } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ user: null, accounts: false });
    // Wrong credentials are still refused.
    expect((await r.call('GET', '/../../auth/v1/me', { auth: 'Device 00000000-0000-0000-0000-000000000000.sdk_' + 'x'.repeat(43) })).status).toBe(401);
  });

  it('the app sees why the last purchase was refused (without amounts), until one is accepted', async () => {
    const r = await start();
    const device = await r.pair();
    const { id, token } = await r.connect(device);
    expect((await r.purchase(token, { amount: '', merchant: 'OXXO' })).status).toBe(422);
    let status = (await r.call('GET', `/integrations/${id}`, { auth: device })).body;
    expect(status.lastError).toMatchObject({ message: 'Falta el importe o no se entiende («amount» llegó vacío: la variable del atajo no tenía valor)', at: '2026-09-15T18:00:00.000Z' });
    await r.purchase(token, { amount: 'Amount' });
    status = (await r.call('GET', `/integrations/${id}`, { auth: device })).body;
    expect((status.lastError as { message: string }).message).toContain('«amount» llegó como «Amount»');
    await r.purchase(token, { amount: { value: 3 } });
    expect(((await r.call('GET', `/integrations/${id}`, { auth: device })).body.lastError as { message: string }).message).toContain('diccionario');
    // Wallet's own formats are accepted, and clear the error.
    for (const amount of ['$795.30', 'MX$795.30', '795.30 MXN', '$1,234.50', 23]) expect((await r.purchase(token, { amount, merchant: 'Oriental Wok' })).status).toBe(202);
    expect((await r.call('GET', `/integrations/${id}`, { auth: device })).body.lastError).toBeNull();
  });

  it('6. the same event is idempotent, even after the phone downloaded it (replay)', async () => {
    const r = await start();
    const device = await r.pair();
    const { token } = await r.connect(device);
    const body = { eventId: 'wallet-2026-09-15-0001', amount: '120', merchant: 'OXXO' };
    expect((await r.purchase(token, body)).status).toBe(202);
    const again = await r.purchase(token, body);
    expect(again).toMatchObject({ status: 200, body: { status: 'duplicate' } });
    const events = await r.inbox(device);
    expect(events).toHaveLength(1);
    await r.call('POST', '/inbox/ack', { auth: device, body: { ids: events.map((e) => e.id) } });
    expect((await r.purchase(token, body)).body.status).toBe('duplicate');
    expect(await r.inbox(device)).toHaveLength(0);
  });

  it('7–8. location: absent or invalid never blocks; stored only when the integration allows it', async () => {
    const r = await start();
    const device = await r.pair();
    const off = await r.connect(device, { name: 'Sin ubicación' });
    const on = await r.connect(device, { name: 'Con ubicación', saveLocation: true });
    const loc = { latitude: 25.67, longitude: -100.31, accuracy: 15 };
    expect((await r.purchase(off.token, { eventId: 'evt-000000007', amount: 1, location: loc })).status).toBe(202);
    expect((await r.purchase(on.token, { eventId: 'evt-000000008', amount: 1 })).status).toBe(202);
    expect((await r.purchase(on.token, { eventId: 'evt-000000009', amount: 1, location: { latitude: 500, longitude: 'x' } })).status).toBe(202);
    expect((await r.purchase(on.token, { eventId: 'evt-000000010', amount: 1, location: loc })).status).toBe(202);
    const byId = Object.fromEntries((await r.inbox(device)).map((e) => [e.eventId, e.payload.location ?? null]));
    expect(byId).toEqual({ 'evt-000000007': null, 'evt-000000008': null, 'evt-000000009': null, 'evt-000000010': { latitude: 25.67, longitude: -100.31, accuracy: 15 } });
  });

  it('12. rate limits: per token, per failing IP and for pairing', async () => {
    const r = await start({ limits: { perTokenMinute: 3, failuresPerIpMinute: 3, pairingPerIpHour: 2 } });
    const device = await r.pair();
    const { token } = await r.connect(device);
    for (let i = 0; i < 3; i++) expect((await r.purchase(token, { eventId: `evt-rate-00${i}`, amount: 1 })).status).toBe(202);
    expect((await r.purchase(token, { eventId: 'evt-rate-009', amount: 1 })).status).toBe(429);
    r.setClock('2026-09-15T18:01:30.000Z');
    expect((await r.purchase(token, { eventId: 'evt-rate-010', amount: 1 })).status).toBe(202);

    for (let i = 0; i < 3; i++) expect((await r.purchase('Bearer bad', { eventId: 'evt-000000011', amount: 1 })).status).toBe(401);
    expect((await r.purchase('Bearer bad', { eventId: 'evt-000000011', amount: 1 })).status).toBe(429);

    expect((await r.call('POST', '/devices', { headers: { 'x-siena-pairing-code': PAIRING }, body: {} })).status).toBe(201); // 2nd of 2
    expect((await r.call('POST', '/devices', { headers: { 'x-siena-pairing-code': PAIRING }, body: {} })).status).toBe(429);
  });

  it('13. isolation: a device only sees and manages its own integrations and inbox', async () => {
    const r = await start();
    const a = await r.pair('iPhone A');
    const b = await r.pair('iPhone B');
    const ia = await r.connect(a);
    await r.purchase(ia.token, { eventId: 'evt-000000012', amount: 50, merchant: 'Starbucks' });
    expect(await r.inbox(b)).toHaveLength(0);
    for (const [method, path] of [['GET', ''], ['PATCH', ''], ['DELETE', ''], ['POST', '/token'], ['POST', '/test']] as const) {
      expect((await r.call(method, `/integrations/${ia.id}${path}`, { auth: b, ...(method === 'PATCH' ? { body: { notify: false } } : {}) })).status).toBe(404);
    }
    const [event] = await r.inbox(a);
    expect((await r.call('POST', '/inbox/ack', { auth: b, body: { ids: [event!.id] } })).body.removed).toBe(0);
    expect(await r.inbox(a)).toHaveLength(1);
    // A's token only ever feeds A's integration.
    const ib = await r.connect(b);
    await r.purchase(ia.token, { eventId: 'evt-000000013', amount: 1 });
    expect((await r.inbox(b)).length).toBe(0);
    expect(ib.id).not.toBe(ia.id);
  });

  it('14. a Shortcut token opens nothing but POST /transactions (and a device secret cannot post purchases)', async () => {
    const r = await start();
    const device = await r.pair();
    const { id, token } = await r.connect(device);
    for (const [method, path] of [['GET', '/inbox'], ['POST', '/inbox/ack'], ['POST', '/integrations'], ['GET', `/integrations/${id}`], ['POST', `/integrations/${id}/token`], ['DELETE', `/integrations/${id}`], ['PUT', '/devices/push-token']] as const) {
      expect((await r.call(method, path, { auth: token, ...(method === 'GET' ? {} : { body: {} }) })).status).toBe(401);
    }
    expect((await r.purchase(device, { eventId: 'evt-000000014', amount: 1 })).status).toBe(401);
  });
});

describe('relay: transport and hygiene', () => {
  it('requires HTTPS (behind the proxy), JSON and small bodies; pairing needs the code', async () => {
    const r = await start();
    const device = await r.pair();
    const { token } = await r.connect(device);
    expect((await r.call('POST', '/transactions', { auth: token, body: { eventId: 'evt-000000015', amount: 1 }, https: false })).status).toBe(403);
    expect((await r.call('POST', '/transactions', { auth: token, body: 'amount=1', headers: { 'content-type': 'text/plain' } })).status).toBe(415);
    expect((await r.call('POST', '/transactions', { auth: token, body: { eventId: 'evt-000000016', amount: 1, merchant: 'x'.repeat(5000) } })).status).toBe(413);
    expect((await r.call('POST', '/devices', { headers: { 'x-siena-pairing-code': 'wrong' }, body: {} })).status).toBe(401);
  });

  it('never stores secrets in clear, nor payloads in the audit trail', async () => {
    const r = await start();
    const device = await r.pair();
    const { id, raw } = await r.connect(device);
    await r.purchase(`Bearer ${raw}`, { eventId: 'evt-000000017', amount: 4321.87, merchant: 'Secret Shop' });
    const row = r.store.integrationByTokenHash((await import('../src/security')).hashSecret(raw))!;
    expect(row.id).toBe(id);
    expect(row.token_hash).not.toContain(raw);
    // The amount as it would be stored (4321.87 or minor units), not «4321» alone: random UUIDs can contain it.
    expect(JSON.stringify(r.store.auditTrail())).not.toMatch(/Secret Shop|sst_|sdk_|4321\.87|432187/);
    expect(r.store.auditTrail().map((a) => a.action)).toEqual(['DEVICE_PAIRED', 'SHORTCUT_CONNECTED', 'SHORTCUT_TOKEN_CREATED', 'SHORTCUT_TRANSACTION_RECEIVED']);
  });

  it('sends a push (when the phone registered one and notifications are on) that deep-links to the review', async () => {
    const r = await start();
    const device = await r.pair();
    const on = await r.connect(device);
    const off = await r.connect(device, { notify: false });
    expect((await r.call('PUT', '/devices/push-token', { auth: device, body: { expoPushToken: 'ExponentPushToken[abcdefghijklmnop]' } })).status).toBe(200);
    await r.purchase(on.token, { eventId: 'evt-000000018', amount: '349.90', currency: 'MXN', merchant: 'Costco' });
    await r.purchase(off.token, { eventId: 'evt-000000019', amount: 1 });
    await r.purchase(on.token, { eventId: 'evt-000000018', amount: '349.90', currency: 'MXN', merchant: 'Costco' });
    // Discreet by default: no amount or merchant on a possibly locked screen.
    expect(r.pushes).toEqual([{ to: 'ExponentPushToken[abcdefghijklmnop]', title: 'Siena', body: 'Tienes un gasto nuevo para revisar.', data: { url: 'siena://review/event/evt-000000018' } }]);
    // Details only if the owner turns discreet mode off.
    await r.call('PUT', '/devices/push-token', { auth: device, body: { expoPushToken: 'ExponentPushToken[abcdefghijklmnop]', discreet: false } });
    await r.purchase(on.token, { eventId: 'evt-000000021', amount: '349.90', currency: 'MXN', merchant: 'Costco' });
    expect(r.pushes[1]).toMatchObject({ title: 'Siena detectó un gasto de $349.90 MXN', body: 'Costco · Toca para revisar' });
  });
});

describe('relay → phone: the same domain import', () => {
  it('events downloaded from the inbox become expenses through TransactionImportService; tests never do', async () => {
    const r = await start();
    const device = await r.pair();
    const { id, token } = await r.connect(device);
    await r.purchase(token, { eventId: 'evt-000000020', amount: '87.50', merchant: 'STARBUCKS STORE 12451' });
    await r.purchase(token, { eventId: 'evt-000000020', amount: '87.50', merchant: 'STARBUCKS STORE 12451' });
    expect((await r.call('POST', `/integrations/${id}/test`, { auth: device })).status).toBe(202);

    const phone = await createTestEnv({ now: '2026-09-15T18:00:00.000Z' });
    await phone.services.categories.seedDefaults(phone.ctx);
    const card = await phone.services.accounts.createAccount(phone.ctx, { name: 'Tarjeta BBVA', type: 'CREDIT_CARD', currency: 'MXN' });
    const integration = await phone.services.shortcutIntegrations.connect(phone.ctx, { name: 'Apple Pay', accountId: card.id, remoteIntegrationId: id });
    const events = await r.inbox(device);
    const results = [];
    for (const e of events) results.push(await phone.services.imports.import(phone.ctx, integration.id, e.payload, { receivedAt: '2026-09-15T18:00:00.000Z' }));
    expect(results.map((x) => x.status)).toEqual(['CREATED', 'TEST']);
    const [tx] = await phone.services.transactions.listTransactions(phone.ctx);
    expect(tx).toMatchObject({ amountMinor: 8750n, merchantName: 'Starbucks', source: 'SHORTCUT' });
    await r.call('POST', '/inbox/ack', { auth: device, body: { ids: events.map((e) => e.id) } });
    expect(await r.inbox(device)).toHaveLength(0);
  });
});
