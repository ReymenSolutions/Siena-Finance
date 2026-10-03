import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AiEngine } from '../src/ai';
import { monthKey, resetsOn } from '../src/ai-quota';
import { createRelay } from '../src/app';
import { coverage } from '../src/billing';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  statement: async (req) =>
    Buffer.from(req.pdfBase64, 'base64').toString().includes('una foto') ? { isStatement: false, rows: [] } : { isStatement: true, rows: [{ date: '2026-09-15', description: 'OXXO', amount: '-85.50' }] },
};
const pdf = (text: string) => Buffer.from(`%PDF-1.7\n${text}`.padEnd(200, ' ')).toString('base64');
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
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ plan: 'FREE', used: 0, quota: 3, month: '2026-09', resetsOn: '2026-10-01', costs: { parse: 1, receipt: 2, ask: 1, statement: 5 }, available: true });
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

  it('a PDF statement costs 5 uses; a document that is not a statement costs nothing', async () => {
    const { call, admin, onboard } = await start();
    await call('PUT', '/api/auth/v1/settings/ai', { cookie: await admin(), body: { free: 10, plus: 20 } });
    const ana = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    const body = { pdfBase64: pdf('estado de cuenta'), today: '2026-09-28', accountKind: 'BANK', currency: 'MXN' };
    expect((await call('POST', '/api/ai/v1/statement', { cookie: ana, body })).body).toEqual({ isStatement: true, rows: [{ date: '2026-09-15', description: 'OXXO', amount: '-85.50' }] });
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ used: 5 });
    expect((await call('POST', '/api/ai/v1/statement', { cookie: ana, body: { ...body, pdfBase64: pdf('una foto') } })).body).toEqual({ isStatement: false, rows: [] });
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ used: 5 });
    // Another one would go over the month's 10.
    await call('POST', '/api/ai/v1/statement', { cookie: ana, body });
    expect((await call('POST', '/api/ai/v1/statement', { cookie: ana, body })).status).toBe(402);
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

describe('códigos promocionales de Siena+', () => {
  it('an admin creates a code; a member redeems it once for days of Siena+, extending from its end', async () => {
    const { call, admin, onboard } = await start();
    const a = await admin();
    const ana = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    // Members cannot create codes.
    expect((await call('POST', '/api/auth/v1/promo-codes', { cookie: ana, body: { days: 30 } })).status).toBe(403);
    const created = await call('POST', '/api/auth/v1/promo-codes', { cookie: a, body: { days: 30, maxUses: 2, note: 'Amigos' } });
    expect(created.status).toBe(201);
    const code = (created.body.promo as { code: string }).code;
    expect(code).toMatch(/^SIENA-[A-HJ-NP-Z2-9]{6}$/);
    // Typed in lower case with spaces: still works.
    const r = await call('POST', '/api/auth/v1/account/redeem', { cookie: ana, body: { code: ` ${code.toLowerCase().slice(0, 8)} ${code.toLowerCase().slice(8)} ` } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ plan: 'PLUS', planUntil: '2026-10-28', days: 30 });
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ plan: 'PLUS', quota: 300, plans: { free: 25, plus: 300 } });
    // Once per account.
    expect((await call('POST', '/api/auth/v1/account/redeem', { cookie: ana, body: { code } })).body).toMatchObject({ error: 'used' });
    // A second code adds its days after the current end.
    const more = ((await call('POST', '/api/auth/v1/promo-codes', { cookie: a, body: { code: 'bienvenida-2026', days: 10 } })).body.promo as { code: string }).code;
    expect(more).toBe('BIENVENIDA-2026');
    expect((await call('POST', '/api/auth/v1/account/redeem', { cookie: ana, body: { code: 'Bienvenida-2026' } })).body).toMatchObject({ planUntil: '2026-11-07' });
    // The list shows uses; a disabled or unknown code gives the same answer.
    const list = (await call('GET', '/api/auth/v1/promo-codes', { cookie: a })).body.codes as { code: string; uses: number; active: boolean }[];
    expect(list.find((c) => c.code === code)).toMatchObject({ uses: 1, active: true });
    await call('DELETE', `/api/auth/v1/promo-codes/${code}`, { cookie: a });
    const leo = await onboard('leo@example.com', 'Leo', 'la frase larga de leo 2026');
    const disabled = await call('POST', '/api/auth/v1/account/redeem', { cookie: leo, body: { code } });
    const unknown = await call('POST', '/api/auth/v1/account/redeem', { cookie: leo, body: { code: 'SIENA-NOEXIS' } });
    expect(disabled.status).toBe(404);
    expect(unknown.body.message).toBe(disabled.body.message);
  });

  it('limits: uses, expiry, Siena+ without end, and tries per hour', async () => {
    const { call, admin, onboard } = await start();
    const a = await admin();
    const once = ((await call('POST', '/api/auth/v1/promo-codes', { cookie: a, body: { days: 7, maxUses: 1 } })).body.promo as { code: string }).code;
    const old = ((await call('POST', '/api/auth/v1/promo-codes', { cookie: a, body: { days: 7, expiresOn: '2026-09-01' } })).body.promo as { code: string }).code;
    const ana = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    const leo = await onboard('leo@example.com', 'Leo', 'la frase larga de leo 2026');
    expect((await call('POST', '/api/auth/v1/account/redeem', { cookie: ana, body: { code: once } })).status).toBe(200);
    expect((await call('POST', '/api/auth/v1/account/redeem', { cookie: leo, body: { code: once } })).body).toMatchObject({ error: 'used', message: 'Ese código ya se usó todas las veces permitidas.' });
    expect((await call('POST', '/api/auth/v1/account/redeem', { cookie: leo, body: { code: old } })).body).toMatchObject({ error: 'expired' });
    // Siena+ with no end, given by the admin: a code adds nothing.
    const leoId = ((await call('GET', '/api/auth/v1/users', { cookie: a })).body.users as { id: string; email: string }[]).find((u) => u.email === 'leo@example.com')!.id;
    await call('PATCH', `/api/auth/v1/users/${leoId}`, { cookie: a, body: { plan: 'PLUS' } });
    const again = ((await call('POST', '/api/auth/v1/promo-codes', { cookie: a, body: { days: 7 } })).body.promo as { code: string }).code;
    expect((await call('POST', '/api/auth/v1/account/redeem', { cookie: leo, body: { code: again } })).body).toMatchObject({ error: 'already_plus' });
    // Guessing: 10 tries an hour.
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await call('POST', '/api/auth/v1/account/redeem', { cookie: ana, body: { code: `SIENA-XX${i}` } })).status);
    expect(statuses.slice(-1)[0]).toBe(429);
  });
});

describe('plans, subscriptions and entitlements', () => {
  it('Siena+ is kept as subscriptions: admin grants replace each other, a code chains after them, FREE ends all', async () => {
    const { call, admin, onboard, store } = await start();
    const a = await admin();
    await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    const anaId = store.userByEmail('ana@example.com')!.id;
    const row = async () => ((await call('GET', '/api/auth/v1/users', { cookie: a })).body.users as { email: string; plan: string; planUntil: string | null; planSource: string | null }[]).find((u) => u.email === 'ana@example.com')!;
    expect(await row()).toMatchObject({ plan: 'FREE', planUntil: null, planSource: null });
    await call('PATCH', `/api/auth/v1/users/${anaId}`, { cookie: a, body: { plan: 'PLUS', planUntil: '2026-10-31' } });
    await call('PATCH', `/api/auth/v1/users/${anaId}`, { cookie: a, body: { plan: 'PLUS', planUntil: '2026-10-15' } });
    expect(await row()).toMatchObject({ plan: 'PLUS', planUntil: '2026-10-15', planSource: 'ADMIN' });
    // A code: its days after the admin's period.
    const promo = await call('POST', '/api/auth/v1/promo-codes', { cookie: a, body: { code: 'AMIGOS-30', days: 30 } });
    expect(promo.status).toBe(201);
    const ana = await call('POST', '/api/auth/v1/login', { body: { email: 'ana@example.com', password: 'otra frase larga para ana' } });
    expect((await call('POST', '/api/auth/v1/account/redeem', { cookie: ana.cookie!, body: { code: 'amigos-30' } })).body).toMatchObject({ planUntil: '2026-11-14' });
    expect(await row()).toMatchObject({ plan: 'PLUS', planUntil: '2026-11-14' });
    const history = (await call('GET', `/api/auth/v1/users/${anaId}/subscriptions`, { cookie: a })).body.subscriptions as { source: string; status: string; startsOn: string; endsOn: string; ref: string | null }[];
    expect(history.map((h) => [h.source, h.status, h.startsOn, h.endsOn, h.ref])).toEqual([
      ['PROMO', 'ACTIVE', '2026-10-16', '2026-11-14', 'AMIGOS-30'],
      ['ADMIN', 'ACTIVE', '2026-09-28', '2026-10-15', null],
      ['ADMIN', 'CANCELED', '2026-09-28', '2026-10-31', null],
    ]);
    await call('PATCH', `/api/auth/v1/users/${anaId}`, { cookie: a, body: { plan: 'FREE' } });
    expect(await row()).toMatchObject({ plan: 'FREE', planUntil: null });
  });

  it('an admin blocks one account’s AI (not an admin’s); the server refuses its AI calls', async () => {
    const { call, admin, onboard, store } = await start();
    const a = await admin();
    const ana = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    const anaId = store.userByEmail('ana@example.com')!.id;
    expect((await call('PATCH', `/api/auth/v1/users/${anaId}`, { cookie: a, body: { aiBlocked: true } })).status).toBe(200);
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ blocked: true });
    const r = await call('POST', '/api/ai/v1/parse', { cookie: ana, body: parseBody });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ error: 'ai_blocked' });
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ used: 0 });
    await call('PATCH', `/api/auth/v1/users/${anaId}`, { cookie: a, body: { aiBlocked: false } });
    expect((await call('POST', '/api/ai/v1/parse', { cookie: ana, body: parseBody })).status).toBe(200);
    const adminId = store.userByEmail('reynol@example.com')!.id;
    expect((await call('PATCH', `/api/auth/v1/users/${adminId}`, { cookie: a, body: { aiBlocked: true } })).status).toBe(400);
  });

  it('Siena+ given before subscriptions existed becomes one when the server updates', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'siena-subs-')), 'relay.db');
    let store = new RelayStore(file);
    store.insertUser({ id: 'u-ana', email: 'ana@example.com', name: 'Ana', passwordHash: 'x', role: 'MEMBER', personalSpace: 'sp-ana', at: '2026-09-01T10:00:00.000Z' });
    // As an older server left it: the plan on the user, no subscriptions yet.
    store.updateUser('u-ana', { plan: 'PLUS', planUntil: '2026-12-31' });
    store.setSetting('migration.subscriptions', null, '2026-09-01T10:00:00.000Z');
    store.close();
    store = new RelayStore(file);
    expect(store.subscriptionsOf('u-ana').map((s) => [s.source, s.status, s.starts_on, s.ends_on])).toEqual([['ADMIN', 'ACTIVE', '2026-09-01', '2026-12-31']]);
    expect(coverage(store, 'u-ana', '2026-10-01')).toEqual({ plan: 'PLUS', until: '2026-12-31', source: 'ADMIN' });
    // Only once.
    store.close();
    store = new RelayStore(file);
    expect(store.subscriptionsOf('u-ana')).toHaveLength(1);
    store.close();
  });

  it('«IA en la nube» is a choice of the account: on by default, off refuses its AI calls from any device', async () => {
    const { call, onboard } = await start();
    const ana = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    expect((await call('GET', '/api/auth/v1/me', { cookie: ana })).body.user).toMatchObject({ aiCloud: true });
    expect((await call('POST', '/api/ai/v1/parse', { cookie: ana, body: parseBody })).status).toBe(200);
    expect((await call('PATCH', '/api/auth/v1/account', { cookie: ana, body: { aiCloud: false } })).status).toBe(200);
    expect((await call('GET', '/api/auth/v1/me', { cookie: ana })).body.user).toMatchObject({ aiCloud: false, name: 'Ana' });
    const off = await call('POST', '/api/ai/v1/parse', { cookie: ana, body: parseBody });
    expect(off.status).toBe(403);
    expect(off.body).toMatchObject({ error: 'ai_cloud_off' });
    expect((await call('GET', '/api/ai/v1/usage', { cookie: ana })).body).toMatchObject({ used: 1 });
    await call('PATCH', '/api/auth/v1/account', { cookie: ana, body: { aiCloud: true } });
    expect((await call('POST', '/api/ai/v1/parse', { cookie: ana, body: parseBody })).status).toBe(200);
  });
});
