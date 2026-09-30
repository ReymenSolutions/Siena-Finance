import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AiEngine } from '../src/ai';
import { monthKey, resetsOn } from '../src/ai-quota';
import { createRelay } from '../src/app';
import { RelayStore } from '../src/store';
import { hashPassword } from '../src/web-auth';

const ORIGIN = 'https://siena.example';
const ADMIN_PW = 'la contraseña del administrador';
let ADMIN_HASH = '';
beforeAll(async () => {
  ADMIN_HASH = await hashPassword(ADMIN_PW);
});
const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((c) => c()));

const fake: AiEngine = {
  parse: async (req) => ({ entries: [], unparsed: [req.text] }),
  receipt: async () => ({ entry: null, items: [] }),
  ask: async () => ({ answer: 'ok' }),
};
const parseBody = { text: 'café 45', today: '2026-09-15', baseCurrency: 'MXN', categories: [], assets: [] };
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString('base64');
const receiptBody = { imageBase64: jpeg, mediaType: 'image/jpeg', today: '2026-09-15', baseCurrency: 'MXN', categories: [] };

async function start(ai: AiEngine | undefined = fake) {
  const store = new RelayStore(':memory:');
  let clock = new Date('2026-09-28T18:00:00.000Z');
  const handle = createRelay({
    store,
    now: () => clock,
    webPasswordHash: ADMIN_HASH,
    adminLogin: 'reynol@example.com',
    publicOrigin: ORIGIN,
    limits: { aiPerDeviceMinute: 1000, aiPerDeviceDay: 1000 },
    ...(ai ? { ai } : {}),
  });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  closers.push(() => (server.close(), store.close()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, init: { cookie?: string; body?: unknown } = {}) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {
        'x-forwarded-proto': 'https',
        'x-real-ip': '203.0.113.7',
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
  const onboard = async (email: string, name: string, password: string) => {
    const inv = await call('POST', '/api/auth/v1/users/invites', { cookie: await admin(), body: { email } });
    const token = /invite=(sui_[A-Za-z0-9_-]{43})/.exec(String(inv.body.link))![1]!;
    const r = await call('POST', '/api/auth/v1/invites/accept', { body: { token, name, password } });
    return r.cookie!;
  };
  return { store, call, admin, onboard, advance: (ms: number) => (clock = new Date(clock.getTime() + ms)) };
}

describe('Siena+ y el límite mensual de IA', () => {
  it('month and reset day follow the server time zone', () => {
    // 1 de octubre 03:00 UTC is still 30 de septiembre in Mexico City.
    expect(monthKey(new Date('2026-10-01T03:00:00Z'), 'America/Mexico_City')).toBe('2026-09');
    expect(monthKey(new Date('2026-10-01T03:00:00Z'), 'UTC')).toBe('2026-10');
    expect(resetsOn('2026-09')).toBe('2026-10-01');
    expect(resetsOn('2026-12')).toBe('2027-01-01');
  });

  it('by default: 25 uses a month free, 300 with Siena+', async () => {
    const { call, onboard } = await start();
    const ana = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ plan: 'FREE', quota: 25 });
  });

  it('free accounts get the monthly allowance; a receipt costs 2; it stops with a clear message; failures do not count', async () => {
    const { call, admin, onboard } = await start();
    const a = await admin();
    expect((await call('PUT', '/api/auth/v1/settings/ai', { cookie: a, body: { free: 3, plus: 10 } })).status).toBe(200);
    const ana = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ plan: 'FREE', used: 0, quota: 3, month: '2026-09', resetsOn: '2026-10-01', costs: { parse: 1, receipt: 2, ask: 1 }, available: true });
    expect((await call('POST', '/api/ai/v1/parse', { cookie: ana, body: parseBody })).status).toBe(200);
    expect((await call('POST', '/api/ai/v1/receipt', { cookie: ana, body: receiptBody })).status).toBe(200);
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ used: 3, quota: 3 });
    const over = await call('POST', '/api/ai/v1/ask', { cookie: ana, body: { question: 'hola', context: {}, history: [] } });
    expect(over.status).toBe(402);
    expect(over.body).toMatchObject({ error: 'ai_quota' });
    expect(String(over.body.message)).toContain('Usaste tus 3 usos de IA de este mes. Se renuevan el 1 de octubre.');
    expect(String(over.body.message)).toContain('Siena+');
    // The admin runs the server: not limited.
    for (let i = 0; i < 5; i++) expect((await call('POST', '/api/ai/v1/parse', { cookie: a, body: parseBody })).status).toBe(200);
    expect((await call('GET', '/api/ai/v1/usage', { cookie: a })).body).toMatchObject({ quota: null });
  });

  it('an admin gives Siena+ (until a date) or a custom allowance; the list shows plan and uses', async () => {
    const { call, admin, onboard, advance } = await start();
    const a = await admin();
    await call('PUT', '/api/auth/v1/settings/ai', { cookie: a, body: { free: 1, plus: 4 } });
    const ana = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    await call('POST', '/api/ai/v1/parse', { cookie: ana, body: parseBody });
    expect((await call('POST', '/api/ai/v1/parse', { cookie: ana, body: parseBody })).status).toBe(402);
    const users = async () => ((await call('GET', '/api/auth/v1/users', { cookie: await admin() })).body.users as { email: string; plan: string; aiUsed: number; aiLimit: number | null }[]).find((u) => u.email === 'ana@example.com')!;
    const id = ((await call('GET', '/api/auth/v1/users', { cookie: a })).body.users as { id: string; email: string }[]).find((u) => u.email === 'ana@example.com')!.id;
    expect(await users()).toMatchObject({ plan: 'FREE', aiUsed: 1, aiLimit: 1 });
    // Siena+ until 30 September.
    expect((await call('PATCH', `/api/auth/v1/users/${id}`, { cookie: a, body: { plan: 'PLUS', planUntil: '2026-09-30' } })).status).toBe(200);
    expect(await users()).toMatchObject({ plan: 'PLUS', aiLimit: 4 });
    expect((await call('POST', '/api/ai/v1/parse', { cookie: ana, body: parseBody })).status).toBe(200);
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ plan: 'PLUS', planUntil: '2026-09-30', used: 2, quota: 4 });
    // A custom allowance wins over the plan.
    await call('PATCH', `/api/auth/v1/users/${id}`, { cookie: a, body: { aiQuota: 50 } });
    expect(await users()).toMatchObject({ aiLimit: 50 });
    // Members cannot give themselves Siena+ nor change the allowances.
    expect((await call('PATCH', `/api/auth/v1/users/${id}`, { cookie: ana, body: { plan: 'PLUS' } })).status).toBe(403);
    expect((await call('PUT', '/api/auth/v1/settings/ai', { cookie: ana, body: { free: 999, plus: 999 } })).status).toBe(403);
    // A new month (Mexico City): the counter starts again; Siena+ ended on the 30th.
    await call('PATCH', `/api/auth/v1/users/${id}`, { cookie: a, body: { aiQuota: null } });
    advance(3 * 86_400_000);
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ plan: 'FREE', used: 0, quota: 1, month: '2026-10' });
  });

  it('an admin pauses the AI for everyone (admins too) and resumes it; members cannot', async () => {
    const { call, admin, onboard } = await start();
    const a = await admin();
    const ana = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    expect((await call('PUT', '/api/auth/v1/settings/ai-pause', { cookie: ana, body: { paused: true } })).status).toBe(403);
    expect((await call('PUT', '/api/auth/v1/settings/ai-pause', { cookie: a, body: { paused: true } })).status).toBe(200);
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ paused: true });
    for (const cookie of [ana, a]) {
      const r = await call('POST', '/api/ai/v1/parse', { cookie, body: parseBody });
      expect(r.status).toBe(503);
      expect(r.body).toMatchObject({ error: 'ai_paused' });
    }
    // Nothing was counted while paused.
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ used: 0 });
    expect(((await call('GET', '/api/auth/v1/users', { cookie: a })).body as { aiPaused: boolean }).aiPaused).toBe(true);
    await call('PUT', '/api/auth/v1/settings/ai-pause', { cookie: a, body: { paused: false } });
    expect((await call('POST', '/api/ai/v1/parse', { cookie: ana, body: parseBody })).status).toBe(200);
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ paused: false, used: 1 });
  });

  it('the upstream failing does not use the allowance', async () => {
    const { call, admin, onboard } = await start({ ...fake, parse: async () => { throw new Error('down'); } });
    await call('PUT', '/api/auth/v1/settings/ai', { cookie: await admin(), body: { free: 2, plus: 4 } });
    const ana = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    expect((await call('POST', '/api/ai/v1/parse', { cookie: ana, body: parseBody })).status).toBe(502);
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ used: 0 });
  });
});
