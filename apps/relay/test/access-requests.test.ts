import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRelay } from '../src/app';
import { RelayStore } from '../src/store';
import { hashPassword } from '../src/web-auth';

// «Solicitar acceso» from the sign-in page: someone without an account asks,
// an admin approves (an invitation is created) or rejects.
const ORIGIN = 'https://siena.example';
const ADMIN_PW = 'la contraseña del administrador';
let ADMIN_HASH = '';
beforeAll(async () => {
  ADMIN_HASH = await hashPassword(ADMIN_PW);
});
const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((c) => c()));

async function start() {
  const store = new RelayStore(':memory:');
  const handle = createRelay({ store, webPasswordHash: ADMIN_HASH, adminLogin: 'reynol@example.com', publicOrigin: ORIGIN, pairingCode: 'codigo-de-emparejamiento-123' });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  closers.push(() => (server.close(), store.close()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, init: { cookie?: string; body?: unknown; ip?: string } = {}) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {
        'x-forwarded-proto': 'https',
        'x-real-ip': init.ip ?? '203.0.113.7',
        'x-siena-request': '1',
        'sec-fetch-site': 'same-origin',
        origin: ORIGIN,
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const text = await res.text();
    const setCookie = res.headers.get('set-cookie');
    return { status: res.status, body: (text ? JSON.parse(text) : {}) as Record<string, unknown>, cookie: setCookie ? setCookie.split(';')[0]! : null };
  };
  const admin = async () => (await call('POST', '/api/auth/v1/login', { body: { email: 'reynol@example.com', password: ADMIN_PW } })).cookie!;
  const ask = (body: unknown, ip = '198.51.100.1') => call('POST', '/api/auth/v1/access-requests', { body, ip });
  const requests = async (cookie: string) => (await call('GET', '/api/auth/v1/users', { cookie })).body.requests as { id: string; email: string; name: string; message: string | null }[];
  return { store, call, admin, ask, requests };
}

describe('solicitar acceso', () => {
  it('a friend asks, the admin is alerted, approves, and the invitation creates his account', async () => {
    const { call, admin, ask, requests } = await start();
    const a = await admin();
    // Start the admin's alert cursor before the request.
    const cursor = Number((await call('GET', '/api/auth/v1/events', { cookie: a })).body.cursor);

    const r = await ask({ name: 'Diego', email: 'Diego@Example.com', message: 'Soy Diego, amigo de Reynol' });
    expect(r.status).toBe(200);
    expect(String(r.body.message)).toMatch(/Le avisamos/);
    // Nobody is signed in by asking.
    expect(r.cookie).toBeNull();

    const list = await requests(a);
    expect(list).toEqual([expect.objectContaining({ email: 'diego@example.com', name: 'Diego', message: 'Soy Diego, amigo de Reynol' })]);
    const events = (await call('GET', `/api/auth/v1/events?after=${cursor}`, { cookie: a })).body.events as { action: string }[];
    expect(events.map((e) => e.action)).toContain('ACCESS_REQUESTED');

    const ok = await call('POST', `/api/auth/v1/users/requests/${list[0]!.id}/approve`, { cookie: a });
    expect(ok.status).toBe(200);
    expect(ok.body.email).toBe('diego@example.com');
    const token = /invite=(sui_[A-Za-z0-9_-]{43})/.exec(String(ok.body.link))![1]!;
    expect(await requests(a)).toEqual([]);
    // Approving twice does nothing more.
    expect((await call('POST', `/api/auth/v1/users/requests/${list[0]!.id}/approve`, { cookie: a })).status).toBe(404);

    const accepted = await call('POST', '/api/auth/v1/invites/accept', { body: { token, name: 'Diego', password: 'cielo azul sobre el monte verde' } });
    expect(accepted.status).toBe(201);
    expect(accepted.cookie).toBeTruthy();
  });

  it('never reveals who has an account, and a repeated request is one request', async () => {
    const { admin, ask, requests } = await start();
    const a = await admin();
    const existing = await ask({ name: 'Alguien', email: 'reynol@example.com' }, '198.51.100.2');
    const unknown = await ask({ name: 'Otra', email: 'nueva@example.com' }, '198.51.100.3');
    expect(existing.status).toBe(unknown.status);
    expect(existing.body).toEqual(unknown.body);
    expect((await requests(a)).map((r) => r.email)).toEqual(['nueva@example.com']);
    await ask({ name: 'Otra (de nuevo)', email: 'NUEVA@example.com' }, '198.51.100.4');
    const list = await requests(a);
    expect(list).toHaveLength(1);
    expect(list[0]!.name).toBe('Otra (de nuevo)');
  });

  it('is rate limited per address, capped overall, validated, and only admins decide', async () => {
    const { store, call, admin, ask, requests } = await start();
    const a = await admin();
    for (let i = 0; i < 3; i++) expect((await ask({ name: `P${i}`, email: `p${i}@example.com` }, '198.51.100.9')).status).toBe(200);
    expect((await ask({ name: 'P3', email: 'p3@example.com' }, '198.51.100.9')).status).toBe(429);
    expect((await ask({ name: '', email: 'no-es-correo' }, '198.51.100.10')).status).toBe(400);
    // At most 20 waiting: more are accepted with the same answer but not stored.
    for (let i = 0; i < 30; i++) store.upsertAccessRequest({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, email: `x${i}@example.com`, name: 'X', message: null, at: new Date().toISOString() }, 20);
    const flood = await ask({ name: 'Tarde', email: 'tarde@example.com' }, '198.51.100.11');
    expect(flood.status).toBe(200);
    expect((await requests(a)).some((r) => r.email === 'tarde@example.com')).toBe(false);

    // Reject.
    const target = (await requests(a))[0]!;
    expect((await call('POST', `/api/auth/v1/users/requests/${target.id}/reject`, { cookie: a })).status).toBe(200);
    expect((await requests(a)).some((r) => r.id === target.id)).toBe(false);

    // A member cannot see or decide requests.
    const inv = await call('POST', '/api/auth/v1/users/invites', { cookie: a, body: { email: 'miembro@example.com' } });
    const token = /invite=(sui_[A-Za-z0-9_-]{43})/.exec(String(inv.body.link))![1]!;
    const m = (await call('POST', '/api/auth/v1/invites/accept', { body: { token, name: 'Miembro', password: 'tarde lluviosa junto al rio claro' } })).cookie!;
    const other = (await requests(a))[0]!;
    expect((await call('GET', '/api/auth/v1/users', { cookie: m })).status).toBe(403);
    expect((await call('POST', `/api/auth/v1/users/requests/${other.id}/approve`, { cookie: m })).status).toBe(403);
    // Without a session: nothing.
    expect((await call('POST', `/api/auth/v1/users/requests/${other.id}/approve`)).status).toBe(401);
  });
});

describe('atajo instalable (enlace de iCloud)', () => {
  it('only an admin sets it, it must be an iCloud Shortcuts link, and health publishes it', async () => {
    const { call, admin } = await start();
    const a = await admin();
    const url = 'https://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef';
    expect((await call('GET', '/api/shortcuts/v1/health')).body.shortcutInstallUrl).toBeNull();
    for (const bad of ['https://evil.example/shortcuts/0123456789abcdef0123456789abcdef', 'javascript:alert(1)', `${url}?x=1`]) {
      expect((await call('PUT', '/api/auth/v1/settings/shortcut', { cookie: a, body: { url: bad } })).status).toBe(400);
    }
    expect((await call('PUT', '/api/auth/v1/settings/shortcut', { cookie: a, body: { url } })).status).toBe(200);
    expect((await call('GET', '/api/shortcuts/v1/health')).body.shortcutInstallUrl).toBe(url);
    // A member cannot change it; without a session, nothing.
    const inv = await call('POST', '/api/auth/v1/users/invites', { cookie: a, body: { email: 'amigo@example.com' } });
    const token = /invite=(sui_[A-Za-z0-9_-]{43})/.exec(String(inv.body.link))![1]!;
    const m = (await call('POST', '/api/auth/v1/invites/accept', { body: { token, name: 'Amigo', password: 'tarde lluviosa junto al rio claro' } })).cookie!;
    expect((await call('PUT', '/api/auth/v1/settings/shortcut', { cookie: m, body: { url: null } })).status).toBe(403);
    expect((await call('PUT', '/api/auth/v1/settings/shortcut', { body: { url: null } })).status).toBe(401);
    expect((await call('PUT', '/api/auth/v1/settings/shortcut', { cookie: a, body: { url: null } })).status).toBe(200);
    expect((await call('GET', '/api/shortcuts/v1/health')).body.shortcutInstallUrl).toBeNull();
  });
});
