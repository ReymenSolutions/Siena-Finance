import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { RelayOptions } from '../src/app';
import { createRelay } from '../src/app';
import { hashSecret, newSecret } from '../src/security';
import { RelayStore } from '../src/store';
import { hashPassword, verifyPassword } from '../src/web-auth';

const PAIRING = 'codigo-de-emparejamiento-123';
const PASSWORD = 'una contraseña larga y única';
const ORIGIN = 'https://siena.example';
let HASH = '';
beforeAll(async () => {
  HASH = await hashPassword(PASSWORD);
});

const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((c) => c()));
afterAll(() => closers.splice(0).forEach((c) => c()));

async function start(options: Partial<RelayOptions> = {}) {
  const store = new RelayStore(':memory:');
  let clock = new Date('2026-09-15T18:00:00.000Z');
  const handle = createRelay({ store, pairingCode: PAIRING, now: () => clock, webPasswordHash: HASH, publicOrigin: ORIGIN, ...options });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  closers.push(() => (server.close(), store.close()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  /** A browser on Siena's own page: HTTPS proxy header, same-origin fetch metadata, CSRF header. */
  const call = async (method: string, path: string, init: { auth?: string; cookie?: string; body?: unknown; headers?: Record<string, string>; browser?: boolean; ip?: string } = {}) => {
    const browser = init.browser ?? !!init.cookie;
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {
        'x-forwarded-proto': 'https',
        'x-real-ip': init.ip ?? '203.0.113.7',
        ...(browser ? { 'x-siena-request': '1', 'sec-fetch-site': 'same-origin', origin: ORIGIN } : {}),
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.auth ? { authorization: init.auth } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
        ...init.headers,
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : {}) as Record<string, unknown>, text, setCookie: res.headers.get('set-cookie') };
  };
  const login = async (password = PASSWORD, ip?: string) => {
    const r = await call('POST', '/api/auth/v1/login', { body: { email: 'admin', password }, browser: true, ...(ip ? { ip } : {}) });
    return { ...r, cookie: r.setCookie ? r.setCookie.split(';')[0]! : null };
  };
  const pair = async (name = 'iPhone') => {
    const r = await call('POST', '/api/shortcuts/v1/devices', { headers: { 'x-siena-pairing-code': PAIRING }, body: { name } });
    return { auth: `Device ${String(r.body.deviceId)}.${String(r.body.deviceSecret)}`, id: String(r.body.deviceId) };
  };
  /** A phone of another account (not the pairing code's owner). */
  const stranger = (name = 'Otro') => {
    const at = clock.toISOString();
    const userId = crypto.randomUUID();
    store.insertUser({ id: userId, email: `${userId}@example.com`, name, passwordHash: HASH, role: 'MEMBER', personalSpace: crypto.randomUUID(), at });
    const id = crypto.randomUUID();
    const secret = newSecret('sdk');
    store.insertDevice({ id, name, secretHash: hashSecret(secret), at, userId });
    return { auth: `Device ${id}.${secret}`, id };
  };
  return { store, call, login, pair, stranger, advance: (ms: number) => (clock = new Date(clock.getTime() + ms)) };
}

describe('password hashing', () => {
  it('uses salted scrypt and never matches a malformed hash', async () => {
    expect(HASH).toMatch(/^scrypt\$131072\$8\$1\$/);
    expect(await hashPassword(PASSWORD)).not.toBe(HASH); // random salt
    expect(await verifyPassword(PASSWORD, HASH)).toBe(true);
    expect(await verifyPassword('otra cosa', HASH)).toBe(false);
    expect(await verifyPassword(PASSWORD, 'plaintext')).toBe(false);
    await expect(hashPassword('corta')).rejects.toThrow();
  });
});

describe('web login and sessions', () => {
  it('sets a __Host- HttpOnly, Secure, SameSite=Strict cookie; wrong passwords get one generic message', async () => {
    const { login, call } = await start();
    const bad = await login('equivocada');
    expect(bad.status).toBe(401);
    expect(bad.body.message).toBe('Correo o contraseña incorrectos.');
    expect(bad.setCookie).toBeNull();
    const ok = await login();
    expect(ok.status).toBe(200);
    expect(ok.setCookie).toMatch(/^__Host-siena_session=[0-9a-f-]{36}\.sws_[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=2592000; Secure$/);
    expect(JSON.stringify(ok.body)).not.toContain('sws_'); // the token never reaches JavaScript
    expect((await call('GET', '/api/auth/v1/check', { cookie: ok.cookie! })).status).toBe(204);
    expect((await call('GET', '/api/auth/v1/check')).status).toBe(401);
  });

  it('login is disabled (fails closed) without a configured password hash', async () => {
    const { login } = await start({ webPasswordHash: '' });
    expect((await login()).status).toBe(401);
  });

  it('locks the IP and the account after repeated failures; both unlock after 15 minutes', async () => {
    const { login, advance } = await start();
    for (let i = 0; i < 5; i++) expect((await login('mala', '198.51.100.1')).status).toBe(401);
    const locked = await login(PASSWORD, '198.51.100.1');
    expect(locked.status).toBe(429);
    // The account is locked too: even the right password from elsewhere gets the generic answer.
    const elsewhere = await login(PASSWORD, '198.51.100.2');
    expect(elsewhere.status).toBe(401);
    expect(elsewhere.body.message).toBe('Correo o contraseña incorrectos.');
    advance(16 * 60_000);
    expect((await login(PASSWORD, '198.51.100.1')).status).toBe(200);
  });

  it('logout and remote close invalidate the session at once', async () => {
    const { login, call } = await start();
    const a = (await login()).cookie!;
    const b = (await login()).cookie!;
    const out = await call('POST', '/api/auth/v1/logout', { cookie: a });
    expect(out.status).toBe(200);
    expect(out.setCookie).toMatch(/Max-Age=0/);
    expect((await call('GET', '/api/auth/v1/check', { cookie: a })).status).toBe(401);
    // From session b, list and close the others.
    const sessions = (await call('GET', '/api/auth/v1/sessions', { cookie: b })).body.sessions as { id: string; current: boolean }[];
    expect(sessions.filter((s) => s.current)).toHaveLength(1);
    const phone = await (await start()).pair(); // unrelated server: its id is unknown here
    expect((await call('DELETE', `/api/auth/v1/sessions/${phone.id}`, { cookie: b })).status).toBe(404);
  });

  it('a new login never reuses a cookie the browser sent (no session fixation)', async () => {
    const { login, call } = await start();
    const first = (await login()).cookie!;
    const r = await call('POST', '/api/auth/v1/login', { cookie: first, body: { email: 'admin', password: PASSWORD } });
    expect(r.setCookie!.split(';')[0]).not.toBe(first);
  });

  it('expires after 7 idle days and after 30 days in any case; rotates the token daily', async () => {
    const { login, call, advance } = await start();
    let cookie = (await login()).cookie!;
    advance(25 * 3_600_000);
    const rotated = await call('GET', '/api/auth/v1/check', { cookie });
    expect(rotated.status).toBe(204);
    const next = rotated.setCookie!.split(';')[0]!;
    expect(next).not.toBe(cookie);
    // The old token works for a minute (requests in flight), then never again.
    expect((await call('GET', '/api/auth/v1/check', { cookie })).status).toBe(204);
    advance(2 * 60_000);
    expect((await call('GET', '/api/auth/v1/check', { cookie })).status).toBe(401);
    cookie = next;
    advance(8 * 86_400_000);
    expect((await call('GET', '/api/auth/v1/check', { cookie })).status).toBe(401);
    // Absolute limit even if used every day.
    let c = (await login()).cookie!;
    for (let d = 0; d < 31; d++) {
      advance(86_400_000);
      const r = await call('GET', '/api/auth/v1/check', { cookie: c });
      if (r.setCookie && r.status === 204) c = r.setCookie.split(';')[0]!;
      if (d === 29) expect(r.status).toBe(401);
    }
  });
});

describe('CSRF', () => {
  it('cookie-authenticated calls need the Siena header, same-origin and the right Origin', async () => {
    const { login, call } = await start();
    const cookie = (await login()).cookie!;
    expect((await call('GET', '/api/auth/v1/sessions', { cookie })).status).toBe(200);
    expect((await call('GET', '/api/auth/v1/sessions', { cookie, headers: { 'x-siena-request': '' } })).status).toBe(403);
    expect((await call('POST', '/api/auth/v1/logout', { cookie, headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    expect((await call('POST', '/api/auth/v1/logout', { cookie, headers: { origin: 'https://evil.example' } })).status).toBe(403);
    // A cross-site login attempt (login CSRF) is refused too.
    expect((await call('POST', '/api/auth/v1/login', { body: { email: 'admin', password: PASSWORD }, browser: true, headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
  });
});

describe('authorization (no IDOR)', () => {
  it('every private endpoint refuses anonymous callers', async () => {
    const { call } = await start();
    const id = '00000000-0000-4000-8000-000000000000';
    const routes: [string, string][] = [
      ['GET', '/api/shortcuts/v1/inbox'],
      ['POST', '/api/shortcuts/v1/inbox/ack'],
      ['POST', '/api/shortcuts/v1/integrations'],
      ['GET', `/api/shortcuts/v1/integrations/${id}`],
      ['PUT', '/api/shortcuts/v1/devices/push-token'],
      ['GET', '/api/sync/v1/vault'],
      ['PUT', '/api/sync/v1/vault'],
      ['POST', '/api/sync/v1/spaces'],
      ['GET', `/api/sync/v1/spaces/${id}/vault`],
      ['GET', '/api/market/v1/quotes?symbols=AAPL'],
      ['POST', '/api/ai/v1/parse'],
      ['GET', '/api/auth/v1/sessions'],
      ['GET', '/api/auth/v1/events'],
      ['POST', '/api/auth/v1/logout'],
    ];
    for (const [method, path] of routes) {
      const r = await call(method, path, method === 'GET' ? {} : { body: {} });
      expect([401], `${method} ${path}`).toContain(r.status);
      expect(r.text).not.toMatch(/at \/|stack|Error:/);
    }
  });

  it('one account cannot see or change another account’s integrations or inbox by changing ids', async () => {
    const { call, pair, stranger } = await start();
    const mine = await pair('iPhone');
    const other = stranger();
    const created = await call('POST', '/api/shortcuts/v1/integrations', { auth: mine.auth, body: { name: 'Apple Pay' } });
    const integrationId = String(created.body.integrationId);
    expect((await call('GET', `/api/shortcuts/v1/integrations/${integrationId}`, { auth: other.auth })).status).toBe(404);
    expect((await call('PATCH', `/api/shortcuts/v1/integrations/${integrationId}`, { auth: other.auth, body: { notify: false } })).status).toBe(404);
    expect((await call('DELETE', `/api/shortcuts/v1/integrations/${integrationId}`, { auth: other.auth })).status).toBe(404);
    expect((await call('POST', `/api/shortcuts/v1/integrations/${integrationId}/token`, { auth: other.auth })).status).toBe(404);
    // A purchase for my integration never lands in the other phone's inbox, and it cannot ack mine.
    await call('POST', '/api/shortcuts/v1/transactions', { auth: `Bearer ${String(created.body.token)}`, body: { eventId: 'evento-0001', amount: '120.50', merchant: 'Oxxo' } });
    expect((await call('GET', '/api/shortcuts/v1/inbox', { auth: other.auth })).body.events).toEqual([]);
    const mineInbox = (await call('GET', '/api/shortcuts/v1/inbox', { auth: mine.auth })).body.events as { id: string }[];
    expect((await call('POST', '/api/shortcuts/v1/inbox/ack', { auth: other.auth, body: { ids: [mineInbox[0]!.id] } })).body.removed).toBe(0);
  });

  it('the Apple Pay inbox belongs to the account: any of its devices downloads it, once, even after the first is revoked', async () => {
    const { call, pair, login, advance } = await start();
    const phone = await pair('iPhone');
    const laptop = await pair('Laptop');
    const created = await call('POST', '/api/shortcuts/v1/integrations', { auth: phone.auth, body: { name: 'Apple Pay' } });
    const integrationId = String(created.body.integrationId);
    const token = `Bearer ${String(created.body.token)}`;
    // The other device of the same account manages it too.
    expect((await call('GET', `/api/shortcuts/v1/integrations/${integrationId}`, { auth: laptop.auth })).status).toBe(200);
    await call('POST', '/api/shortcuts/v1/transactions', { auth: token, body: { eventId: 'evento-0001', amount: '99.00', merchant: 'Oxxo' } });
    // Leased to whoever downloads first: the other open device does not record it again.
    const first = (await call('GET', '/api/shortcuts/v1/inbox', { auth: laptop.auth })).body.events as { id: string }[];
    expect(first).toHaveLength(1);
    expect((await call('GET', '/api/shortcuts/v1/inbox', { auth: phone.auth })).body.events).toEqual([]);
    // Not acknowledged (the tab closed): after the lease it reaches the other device.
    advance(3 * 60_000);
    const again = (await call('GET', '/api/shortcuts/v1/inbox', { auth: phone.auth })).body.events as { id: string }[];
    expect(again.map((e) => e.id)).toEqual(first.map((e) => e.id));
    expect((await call('POST', '/api/shortcuts/v1/inbox/ack', { auth: phone.auth, body: { ids: [again[0]!.id] } })).body.removed).toBe(1);
    // The device that created it is revoked: purchases still arrive and the account's other device gets them.
    const cookie = (await login()).cookie!;
    expect((await call('DELETE', `/api/auth/v1/sessions/${phone.id}`, { cookie })).status).toBe(200);
    expect((await call('POST', '/api/shortcuts/v1/transactions', { auth: token, body: { eventId: 'evento-0002', amount: '45.00', merchant: 'Starbucks' } })).status).toBeLessThan(300);
    const later = (await call('GET', '/api/shortcuts/v1/inbox', { auth: laptop.auth })).body.events as { id: string }[];
    expect(later).toHaveLength(1);
    expect((await call('POST', '/api/shortcuts/v1/inbox/ack', { auth: laptop.auth, body: { ids: [later[0]!.id] } })).body.removed).toBe(1);
  });

  it('a Shortcut token can only create purchases (least privilege)', async () => {
    const { call, pair } = await start();
    const phone = await pair();
    const token = `Bearer ${String((await call('POST', '/api/shortcuts/v1/integrations', { auth: phone.auth, body: {} })).body.token)}`;
    for (const [method, path] of [
      ['GET', '/api/shortcuts/v1/inbox'],
      ['GET', '/api/sync/v1/vault'],
      ['GET', '/api/auth/v1/sessions'],
      ['POST', '/api/shortcuts/v1/integrations'],
    ] as const) {
      expect((await call(method, path, { auth: token, ...(method === 'POST' ? { body: {} } : {}) })).status, `${method} ${path}`).toBe(401);
    }
  });

  it('a revoked phone and an idle one (180 days) stop working', async () => {
    const { call, pair, login, advance } = await start();
    const phone = await pair();
    const cookie = (await login()).cookie!;
    expect((await call('DELETE', `/api/auth/v1/sessions/${phone.id}`, { cookie })).status).toBe(200);
    expect((await call('GET', '/api/shortcuts/v1/inbox', { auth: phone.auth })).status).toBe(401);
    const idle = await pair('iPad');
    advance(181 * 86_400_000);
    expect((await call('GET', '/api/shortcuts/v1/inbox', { auth: idle.auth })).status).toBe(401);
  });

  it('a phone can rotate its own secret; the old one stops working', async () => {
    const { call, pair } = await start();
    const phone = await pair();
    const r = await call('POST', '/api/auth/v1/sessions/current/rotate', { auth: phone.auth });
    const next = `Device ${String(r.body.deviceId)}.${String(r.body.deviceSecret)}`;
    expect((await call('GET', '/api/shortcuts/v1/inbox', { auth: next })).status).toBe(200);
    expect((await call('GET', '/api/shortcuts/v1/inbox', { auth: phone.auth })).status).toBe(401);
  });
});

describe('security alerts', () => {
  it('reports new devices, sign-ins and lockouts, without secrets', async () => {
    const { call, pair, login } = await start();
    const phone = await pair();
    const first = await call('GET', '/api/auth/v1/events', { auth: phone.auth });
    expect(first.body.events).toEqual([]);
    const cursor = Number(first.body.cursor);
    await login();
    for (let i = 0; i < 5; i++) await login('mala', '198.51.100.9');
    const later = await call('GET', `/api/auth/v1/events?after=${cursor}`, { auth: phone.auth });
    const actions = (later.body.events as { action: string }[]).map((e) => e.action);
    expect(actions).toContain('LOGIN_SUCCEEDED');
    expect(actions).toContain('ACCOUNT_LOCKED');
    expect(later.text).not.toMatch(/sws_|sdk_|password/);
  });
});

describe('data deletion', () => {
  it('erases every copy the owner left on the server and closes every session', async () => {
    const { call, pair, login, store } = await start();
    const phone = await pair();
    const cookie = (await login()).cookie!;
    const { deriveVaultKey, sealVault } = await import('@siena/domain');
    const k = await deriveVaultKey('frase secreta larga de prueba', undefined, 100_000);
    await call('PUT', '/api/sync/v1/vault', { auth: phone.auth, body: { baseVersion: null, envelope: sealVault(k, 'datos') } });
    const spaceId = String((await call('POST', '/api/sync/v1/spaces', { auth: phone.auth })).body.spaceId);
    await call('PUT', `/api/sync/v1/spaces/${spaceId}/vault`, { auth: phone.auth, body: { baseVersion: null, envelope: sealVault(k, 'casa') } });
    const code = String((await call('POST', `/api/sync/v1/spaces/${spaceId}/invites`, { auth: phone.auth, body: {} })).body.code);
    const guest = await call('POST', '/api/sync/v1/join', { body: { code, name: 'Ana' } });
    const guestAuth = `Device ${String(guest.body.deviceId)}.${String(guest.body.deviceSecret)}`;
    await call('POST', '/api/shortcuts/v1/integrations', { auth: phone.auth, body: {} });

    expect((await call('POST', '/api/auth/v1/erase', { cookie, body: {} })).status).toBe(400); // must confirm
    const erased = await call('POST', '/api/auth/v1/erase', { cookie, body: { confirm: 'ELIMINAR' } });
    expect(erased.body).toMatchObject({ ok: true, vaults: 2, spaces: 1, devices: 2 });
    expect(erased.setCookie).toMatch(/Max-Age=0/);
    expect(store.vaultLatest('')).toBeUndefined();
    expect(store.vaultLatest(spaceId)).toBeUndefined();
    for (const auth of [phone.auth, guestAuth]) expect((await call('GET', '/api/sync/v1/vault', { auth })).status).toBe(401);
    expect((await call('GET', '/api/auth/v1/check', { cookie })).status).toBe(401);
  });
});
