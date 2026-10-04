import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { RelayOptions } from '../src/app';
import { createRelay } from '../src/app';
import type { Mail } from '../src/mailer';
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

async function start(options: Partial<RelayOptions> = {}) {
  const store = new RelayStore(':memory:');
  let clock = new Date('2026-09-28T18:00:00.000Z');
  const mails: Mail[] = [];
  const secretKey = randomBytes(32);
  const handle = createRelay({
    store,
    now: () => clock,
    webPasswordHash: ADMIN_HASH,
    adminLogin: 'reynol@example.com',
    publicOrigin: ORIGIN,
    sendMail: async (m) => void mails.push(m),
    secretKey,
    ...options,
  });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  closers.push(() => (server.close(), store.close()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, init: { cookie?: string; auth?: string; body?: unknown; ip?: string } = {}) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {
        'x-forwarded-proto': 'https',
        'x-real-ip': init.ip ?? '203.0.113.7',
        ...(init.auth ? { authorization: init.auth } : { 'x-siena-request': '1', 'sec-fetch-site': 'same-origin', origin: ORIGIN }),
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const text = await res.text();
    const setCookie = res.headers.get('set-cookie');
    return { status: res.status, body: (text ? JSON.parse(text) : {}) as Record<string, unknown>, text, cookie: setCookie ? setCookie.split(';')[0]! : null };
  };
  const login = (email: string, password: string, extra: Record<string, unknown> = {}, ip?: string) => call('POST', '/api/auth/v1/login', { body: { email, password, ...extra }, ...(ip ? { ip } : {}) });
  const admin = async () => (await login('reynol@example.com', ADMIN_PW)).cookie!;
  /** Admin invites `email`; the person accepts. Returns their session cookie. */
  const onboard = async (email: string, name: string, password: string) => {
    const inv = await call('POST', '/api/auth/v1/users/invites', { cookie: await admin(), body: { email } });
    const token = /invite=(sui_[A-Za-z0-9_-]{43})/.exec(String(inv.body.link))![1]!;
    const r = await call('POST', '/api/auth/v1/invites/accept', { body: { token, name, password } });
    expect(r.status).toBe(201);
    return r.cookie!;
  };
  return { store, call, login, admin, onboard, mails, advance: (ms: number) => (clock = new Date(clock.getTime() + ms)) };
}

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 7)]).toString('base64');
const verifyToken = (text: string) => /verify=(ssu_[A-Za-z0-9_-]{43})/.exec(text)?.[1];

describe('sign-up without an admin approving each person', () => {
  it('a group link creates accounts within its cap and date, each confirmed by email, with its AI allowance', async () => {
    const { call, admin, mails, store, advance } = await start();
    const a = await admin();
    const created = await call('POST', '/api/auth/v1/group-invites', { cookie: a, body: { maxUses: 2, days: 7, aiQuota: 5, note: 'Grupo de Facebook' } });
    expect(created.status).toBe(201);
    const link = created.body.link as { token: string; link: string; remaining?: number };
    expect(link.link).toBe(`${ORIGIN}/login/#join=${link.token}`);
    expect((await call('POST', '/api/auth/v1/join/check', { body: { token: link.token } })).body).toMatchObject({ remaining: 2 });

    // Ana signs up: nothing exists until she opens the link in her email.
    const r = await call('POST', '/api/auth/v1/signup', { body: { token: link.token, name: 'Ana', email: 'Ana@Example.com', password: 'una frase larga para ana' } });
    expect(r.status).toBe(202);
    expect(store.userByEmail('ana@example.com')).toBeUndefined();
    const mail = mails.find((m) => m.to === 'ana@example.com')!;
    expect(mail.subject).toBe('Confirma tu cuenta de Siena');
    const token = verifyToken(mail.text)!;
    const v = await call('POST', '/api/auth/v1/signup/verify', { body: { token } });
    expect(v.status).toBe(201);
    expect(v.cookie).toBeTruthy();
    expect((await call('GET', '/api/auth/v1/me', { cookie: v.cookie! })).body.user).toMatchObject({ email: 'ana@example.com', role: 'MEMBER', joinedVia: 'GROUP', tourDone: false });
    // The confirmation link works once.
    expect((await call('POST', '/api/auth/v1/signup/verify', { body: { token } })).status).toBe(400);
    const users = (await call('GET', '/api/auth/v1/users', { cookie: a })).body.users as { email: string; aiLimit: number | null }[];
    expect(users.find((u) => u.email === 'ana@example.com')!.aiLimit).toBe(5);

    // Second place, then full.
    const beto = await call('POST', '/api/auth/v1/signup', { body: { token: link.token, name: 'Beto', email: 'beto@example.com', password: 'la segunda frase bastante larga' } });
    expect(beto.body).toMatchObject({ verify: true });
    expect((await call('POST', '/api/auth/v1/signup/verify', { body: { token: verifyToken(mails.find((m) => m.to === 'beto@example.com')!.text) } })).status).toBe(201);
    expect((await call('POST', '/api/auth/v1/join/check', { body: { token: link.token } })).status).toBe(409);
    expect((await call('POST', '/api/auth/v1/signup', { body: { token: link.token, name: 'Caro', email: 'caro@example.com', password: 'la tercera frase bastante larga' }, ip: '203.0.113.9' })).status).toBe(409);
    const list = (await call('GET', '/api/auth/v1/group-invites', { cookie: a })).body.links as { uses: number; active: boolean }[];
    expect(list[0]).toMatchObject({ uses: 2, active: false });

    // Another link: it ends with its date, and can be turned off.
    const second = (await call('POST', '/api/auth/v1/group-invites', { cookie: a, body: { maxUses: 10, days: 1 } })).body.link as { token: string };
    expect((await call('DELETE', `/api/auth/v1/group-invites/${second.token}`, { cookie: a })).status).toBe(200);
    expect((await call('POST', '/api/auth/v1/join/check', { body: { token: second.token } })).status).toBe(400);
    const third = (await call('POST', '/api/auth/v1/group-invites', { cookie: a, body: { maxUses: 10, days: 1 } })).body.link as { token: string };
    advance(2 * 86_400_000);
    expect((await call('POST', '/api/auth/v1/join/check', { body: { token: third.token } })).status).toBe(410);
  });

  it('open sign-up only while the admin keeps it open; an email that already has an account is not revealed', async () => {
    const { call, admin, mails, onboard } = await start();
    const a = await admin();
    expect((await call('GET', '/api/auth/v1/signup-status')).body).toEqual({ open: false });
    expect((await call('POST', '/api/auth/v1/signup', { body: { name: 'Ana', email: 'ana@example.com', password: 'una frase larga para ana' } })).status).toBe(403);
    expect((await call('PUT', '/api/auth/v1/settings/signup', { cookie: a, body: { open: true, aiQuota: 3 } })).body).toMatchObject({ open: true, aiQuota: 3 });
    expect((await call('GET', '/api/auth/v1/signup-status')).body).toEqual({ open: true });
    expect((await call('POST', '/api/auth/v1/signup', { body: { name: 'Ana', email: 'ana@example.com', password: 'una frase larga para ana' } })).status).toBe(202);
    const v = await call('POST', '/api/auth/v1/signup/verify', { body: { token: verifyToken(mails.at(-1)!.text) } });
    expect((await call('GET', '/api/auth/v1/me', { cookie: v.cookie! })).body.user).toMatchObject({ joinedVia: 'OPEN' });
    // Same answer for an email that already has an account; its owner gets a heads-up instead.
    await onboard('beto@example.com', 'Beto', 'la segunda frase bastante larga');
    const again = await call('POST', '/api/auth/v1/signup', { body: { name: 'X', email: 'beto@example.com', password: 'otra frase larga más' } });
    expect(again.status).toBe(202);
    expect(mails.at(-1)).toMatchObject({ to: 'beto@example.com', subject: 'Siena: ya tienes una cuenta' });
    // Members cannot open it.
    const ana = v.cookie!;
    expect((await call('PUT', '/api/auth/v1/settings/signup', { cookie: ana, body: { open: false } })).status).toBe(403);
  });

  it('without mail the account is created at once', async () => {
    const { call, admin } = await start({ sendMail: undefined });
    const link = (await call('POST', '/api/auth/v1/group-invites', { cookie: await admin(), body: { maxUses: 5, days: 7 } })).body.link as { token: string };
    const r = await call('POST', '/api/auth/v1/signup', { body: { token: link.token, name: 'Ana', email: 'ana@example.com', password: 'una frase larga para ana' } });
    expect(r.status).toBe(201);
    expect(r.cookie).toBeTruthy();
  });

  it('«Aprobar todas» invites every pending request at once', async () => {
    const { call, admin, mails } = await start();
    await call('PUT', '/api/auth/v1/settings/mail', { cookie: await admin(), body: { invites: true } });
    for (const [name, email] of [['Ana', 'ana@example.com'], ['Beto', 'beto@example.com']]) await call('POST', '/api/auth/v1/access-requests', { body: { name, email } });
    const r = await call('POST', '/api/auth/v1/users/requests/approve-all', { cookie: await admin() });
    expect((r.body.approved as { email: string }[]).map((x) => x.email).sort()).toEqual(['ana@example.com', 'beto@example.com']);
    expect(mails.filter((m) => m.subject === 'Siena: tu acceso está listo')).toHaveLength(2);
    expect(((await call('GET', '/api/auth/v1/users', { cookie: await admin() })).body.requests as unknown[]).length).toBe(0);
  });
});

describe('«Aprobar solicitudes solas»', () => {
  it('with invitations by email on, each request gets its invitation at once; turning it on approves what was waiting', async () => {
    const { call, admin, mails } = await start();
    const a = await admin();
    const ask = (name: string, email: string) => call('POST', '/api/auth/v1/access-requests', { body: { name, email } });
    expect((await ask('Ana', 'ana@example.com')).body).toMatchObject({ auto: false });
    // It needs invitations by email first.
    expect((await call('PUT', '/api/auth/v1/settings/mail', { cookie: a, body: { autoApprove: true } })).status).toBe(400);
    await call('PUT', '/api/auth/v1/settings/mail', { cookie: a, body: { invites: true } });
    const on = await call('PUT', '/api/auth/v1/settings/mail', { cookie: a, body: { autoApprove: true } });
    expect(on.body).toMatchObject({ invites: true, autoApprove: true, approved: 1 });
    expect(mails.filter((m) => m.to === 'ana@example.com' && m.subject === 'Siena: tu acceso está listo')).toHaveLength(1);
    // A new request: approved by itself, the page says «revisa tu correo», the admin gets no request to review.
    const before = mails.filter((m) => m.subject === 'Siena: alguien pidió acceso').length;
    const r = await ask('Beto', 'beto@example.com');
    expect(r.body).toMatchObject({ auto: true, message: expect.stringContaining('Revisa tu correo') });
    const welcome = mails.filter((m) => m.to === 'beto@example.com' && m.subject === 'Siena: tu acceso está listo');
    expect(welcome).toHaveLength(1);
    // Strangers from a public group: greeted by their own name, never told the admin's.
    expect(welcome[0]!.text).toContain('¡Bienvenido a Siena, Beto!');
    expect(welcome[0]!.text).not.toMatch(/te invitó/);
    expect(mails.filter((m) => m.subject === 'Siena: alguien pidió acceso')).toHaveLength(before);
    expect(((await call('GET', '/api/auth/v1/users', { cookie: a })).body.requests as unknown[]).length).toBe(0);
    // Invitations by email off: auto-approve goes off too.
    expect((await call('PUT', '/api/auth/v1/settings/mail', { cookie: a, body: { invites: false } })).body).toMatchObject({ invites: false, autoApprove: false });
    expect((await ask('Caro', 'caro@example.com')).body).toMatchObject({ auto: false });
  });
});

describe('«Enviar comentario»', () => {
  it('anyone signed in sends one (with an optional screenshot); admins read, mark and delete them', async () => {
    const { call, admin, onboard, mails } = await start();
    const ana = await onboard('ana@example.com', 'Ana', 'una frase larga para ana');
    const sent = await call('POST', '/api/auth/v1/feedback', { cookie: ana, body: { kind: 'BUG', message: 'El saldo no cuadra en Inicio', screen: '/', appVersion: '1.0', platform: 'web', image: { type: 'image/png', data: PNG } } });
    expect(sent.status).toBe(201);
    expect((await call('POST', '/api/auth/v1/feedback', { cookie: ana, body: { kind: 'IDEA', message: 'x' } })).status).toBe(400);
    const fake = Buffer.from('<html>no soy imagen</html>'.padEnd(200, ' ')).toString('base64');
    expect((await call('POST', '/api/auth/v1/feedback', { cookie: ana, body: { kind: 'IDEA', message: 'Modo oscuro', image: { type: 'image/png', data: fake } } })).status).toBe(400);
    expect(mails.at(-1)).toMatchObject({ to: 'reynol@example.com', subject: 'Siena: Ana envió un fallo' });
    expect((await call('GET', '/api/auth/v1/feedback', { cookie: ana })).status).toBe(403);
    const a = await admin();
    const items = (await call('GET', '/api/auth/v1/feedback', { cookie: a })).body.items as { id: string; hasImage: boolean; status: string; from: { name: string } }[];
    expect(items[0]).toMatchObject({ hasImage: true, status: 'NEW', from: { name: 'Ana' } });
    expect((await call('GET', `/api/auth/v1/feedback/${items[0]!.id}/image`, { cookie: a })).body).toEqual({ type: 'image/png', data: PNG });
    expect((await call('PATCH', `/api/auth/v1/feedback/${items[0]!.id}`, { cookie: a, body: { status: 'DONE' } })).status).toBe(200);
    expect((await call('DELETE', `/api/auth/v1/feedback/${items[0]!.id}`, { cookie: a })).status).toBe(200);
    expect(((await call('GET', '/api/auth/v1/feedback', { cookie: a })).body.items as unknown[]).length).toBe(0);
  });
});

describe('Estado del servidor', () => {
  it('counts what went out today and keeps screenshots only for a while', async () => {
    const { call, admin, mails, onboard } = await start();
    const a = await admin();
    await call('PUT', '/api/auth/v1/settings/mail', { cookie: a, body: { invites: true } });
    await call('POST', '/api/auth/v1/users/invites', { cookie: a, body: { email: 'beto@example.com' } });
    await new Promise((r) => setTimeout(r, 50));
    expect(mails.length).toBeGreaterThan(0);
    const status = (await call('GET', '/api/auth/v1/server-status', { cookie: a })).body;
    expect(status).toMatchObject({ users: 1, mail: true, mailsToday: mails.length, mailFailuresToday: 0, aiPaused: false });
    // Only administrators.
    const ana = await onboard('ana@example.com', 'Ana', 'cielo azul sobre el monte verde');
    expect((await call('GET', '/api/auth/v1/server-status', { cookie: ana })).status).toBe(403);
  });

  it('drops a screenshot a week after the comment is resolved, and any screenshot after 90 days', () => {
    const store = new RelayStore(':memory:');
    const old = (days: number) => new Date(Date.parse('2026-10-01T12:00:00Z') - days * 86_400_000).toISOString();
    const add = (id: string, days: number, status: 'NEW' | 'DONE') => {
      store.insertFeedback({ id, userId: null, kind: 'BUG', message: 'm', screen: null, appVersion: null, platform: null, image: 'AAAA', imageType: 'image/png', at: old(days) });
      store.setFeedbackStatus(id, status);
    };
    add('recent-new', 2, 'NEW');
    add('recent-done', 2, 'DONE');
    add('week-done', 8, 'DONE');
    add('month-new', 40, 'NEW');
    add('quarter-new', 91, 'NEW');
    store.purge(new Date('2026-10-01T12:00:00Z'), { webMs: 1, appMs: 1 });
    const kept = new Map(store.feedbackList().map((f) => [f.id, f.has_image === 1]));
    expect(Object.fromEntries(kept)).toEqual({ 'recent-new': true, 'recent-done': true, 'week-done': false, 'month-new': true, 'quarter-new': false });
    // The comment itself stays.
    expect(store.feedbackItem('quarter-new')?.message).toBe('m');
    store.close();
  });
});
