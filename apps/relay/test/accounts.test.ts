import { createServer as createNetServer } from 'node:net';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { deriveVaultKey, sealVault } from '@siena/domain';
import type { RelayOptions } from '../src/app';
import { createRelay } from '../src/app';
import { hashRecoveryCode, newRecoveryCodes, openSecret, passwordProblem, sealSecret, totpCode, verifyTotp } from '../src/accounts';
import type { Mail } from '../src/mailer';
import { parseSmtpUrl, smtpMailer } from '../src/mailer';
import { renderMail } from '../src/mail-template';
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
  return { store, call, login, admin, onboard, mails, secretKey, advance: (ms: number) => (clock = new Date(clock.getTime() + ms)), now: () => clock };
}

describe('password policy and two-step verification helpers', () => {
  it('blocks short, common and personal passwords', () => {
    expect(passwordProblem('corta')).toMatch(/12 caracteres/);
    expect(passwordProblem('password1234')).toMatch(/común/);
    expect(passwordProblem('aaaaaaaaaaaaaa')).toMatch(/repite/);
    expect(passwordProblem('reynol.garcia.2026', { email: 'reynol.garcia@x.com' })).toMatch(/correo/);
    expect(passwordProblem('caballo correcto batería grapa')).toBeNull();
  });

  it('TOTP follows RFC 6238 and each code works once', () => {
    // RFC 6238 SHA-1 test secret «12345678901234567890»: at 59 s the 8-digit code is 94287082.
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(totpCode(secret, 1)).toBe('287082');
    const now = new Date(59_000);
    expect(verifyTotp(secret, '287082', now, null)).toBe(1);
    expect(verifyTotp(secret, '287082', now, 1)).toBeNull(); // replay
    expect(verifyTotp(secret, '000000', now, null)).toBeNull();
  });

  it('seals secrets with AES-GCM and hashes recovery codes', () => {
    const key = randomBytes(32);
    expect(openSecret(sealSecret('JBSWY3DPEHPK3PXP', key), key)).toBe('JBSWY3DPEHPK3PXP');
    expect(() => openSecret(sealSecret('x', key), randomBytes(32))).toThrow();
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    expect(hashRecoveryCode(codes[0]!.toLowerCase())).toBe(hashRecoveryCode(codes[0]!));
  });
});

// scrypt is deliberately slow: flows with many sign-ins need more than 5 s when the whole suite runs in parallel.
describe('accounts: each person sees only their own data', { timeout: 30_000 }, () => {
  it('the owner from before accounts becomes the first admin and keeps their encrypted copy', async () => {
    const { store, login } = await start();
    const owner = store.userByEmail('reynol@example.com')!;
    expect(owner).toMatchObject({ role: 'ADMIN', personal_space: '', legacy: 1 });
    const r = await login('reynol@example.com', ADMIN_PW);
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ email: 'reynol@example.com', role: 'ADMIN', legacy: true });
    expect(r.text).not.toMatch(/password_hash|scrypt/);
  });

  it('two users: separate vaults, sessions and alerts; no access across', async () => {
    const { call, admin, onboard } = await start();
    const a = await admin();
    const b = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    const k = await deriveVaultKey('frase de sincronización', undefined, 100_000);
    expect((await call('PUT', '/api/sync/v1/vault', { cookie: a, body: { baseVersion: null, envelope: sealVault(k, '{"de":"reynol"}') } })).status).toBe(200);
    // Ana's personal space is her own: empty, and her upload does not collide.
    expect((await call('GET', '/api/sync/v1/vault', { cookie: b })).body.latest).toBeNull();
    expect((await call('PUT', '/api/sync/v1/vault', { cookie: b, body: { baseVersion: null, envelope: sealVault(k, '{"de":"ana"}') } })).body).toMatchObject({ ok: true, version: 1 });
    expect((await call('GET', '/api/sync/v1/vault', { cookie: a })).body.latest).toMatchObject({ version: 1 });
    // Sessions: each sees only theirs, and cannot close the other's.
    const mine = (await call('GET', '/api/auth/v1/sessions', { cookie: b })).body.sessions as { id: string }[];
    const theirs = (await call('GET', '/api/auth/v1/sessions', { cookie: a })).body.sessions as { id: string }[];
    expect(mine.some((s) => theirs.some((t) => t.id === s.id))).toBe(false);
    expect((await call('DELETE', `/api/auth/v1/sessions/${theirs[0]!.id}`, { cookie: b })).status).toBe(404);
    // Security alerts are per account.
    const events = (await call('GET', '/api/auth/v1/events?after=0', { cookie: b })).body.events as { action: string }[];
    expect(events.every((e) => e.action !== 'USER_INVITED')).toBe(true);
    // Members cannot manage users.
    expect((await call('GET', '/api/auth/v1/users', { cookie: b })).status).toBe(403);
    expect((await call('GET', '/api/auth/v1/me', { cookie: b })).body.user).toMatchObject({ email: 'ana@example.com', role: 'MEMBER', legacy: false });
  });

  it('«Entró» in the list of users is the last time they used Siena, not only their last sign-in', async () => {
    const { call, onboard, admin, advance, now } = await start();
    const ana = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    const signedIn = now().toISOString();
    advance(3 * 3600_000);
    expect((await call('GET', '/api/auth/v1/me', { cookie: ana })).status).toBe(200);
    const users = (await call('GET', '/api/auth/v1/users', { cookie: await admin() })).body.users as { email: string; lastLoginAt: string; lastActiveAt: string }[];
    const row = users.find((u) => u.email === 'ana@example.com')!;
    expect(row.lastLoginAt).toBe(signedIn);
    expect(row.lastActiveAt).toBe(now().toISOString());
  });

  it('the guided tour is pending for a new account until it is seen on any device', async () => {
    const { call, onboard } = await start();
    const ana = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    expect((await call('GET', '/api/auth/v1/me', { cookie: ana })).body.user).toMatchObject({ tourDone: false });
    expect((await call('POST', '/api/auth/v1/account/tour-done', { cookie: ana })).status).toBe(200);
    expect((await call('GET', '/api/auth/v1/me', { cookie: ana })).body.user).toMatchObject({ tourDone: true });
  });

  it('a phone signs in with the account and belongs to that user', async () => {
    const { call, onboard, store } = await start();
    await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    const r = await call('POST', '/api/auth/v1/devices/login', { auth: 'x', body: { email: 'ana@example.com', password: 'otra frase larga para ana', name: 'iPhone de Ana' } });
    expect(r.status).toBe(201);
    const device = store.device(String(r.body.deviceId))!;
    expect(device.user_id).toBe(store.userByEmail('ana@example.com')!.id);
    const auth = `Device ${String(r.body.deviceId)}.${String(r.body.deviceSecret)}`;
    expect((await call('GET', '/api/auth/v1/me', { auth })).body.user).toMatchObject({ name: 'Ana' });
  });
});

describe('sign-in protections', { timeout: 30_000 }, () => {
  it('same answer for unknown emails and wrong passwords; accounts lock with backoff', async () => {
    const { login, advance, mails } = await start();
    const unknown = await login('nadie@example.com', 'lo que sea largo');
    const wrong = await login('reynol@example.com', 'equivocada larga', {}, '198.51.100.1');
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body.message).toBe(wrong.body.message);
    for (let i = 0; i < 4; i++) await login('reynol@example.com', 'equivocada larga', {}, `198.51.100.${10 + i}`);
    expect((await login('reynol@example.com', ADMIN_PW, {}, '198.51.100.50')).status).toBe(401); // locked
    expect(mails.some((m) => /bloqueamos/.test(m.subject))).toBe(true);
    advance(16 * 60_000);
    expect((await login('reynol@example.com', ADMIN_PW, {}, '198.51.100.51')).status).toBe(200);
  });

  it('disabled accounts cannot sign in and lose their sessions', async () => {
    const { call, admin, onboard, store, login } = await start();
    const b = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    const id = store.userByEmail('ana@example.com')!.id;
    const a = await admin();
    expect((await call('PATCH', `/api/auth/v1/users/${id}`, { cookie: a, body: { disabled: true } })).status).toBe(200);
    expect((await call('GET', '/api/auth/v1/me', { cookie: b })).status).toBe(401);
    expect((await login('ana@example.com', 'otra frase larga para ana')).status).toBe(401);
    // The last admin cannot be demoted or removed.
    const me = store.userByEmail('reynol@example.com')!.id;
    expect((await call('PATCH', `/api/auth/v1/users/${me}`, { cookie: a, body: { role: 'MEMBER' } })).status).toBe(400);
    expect((await call('DELETE', `/api/auth/v1/users/${me}`, { cookie: a })).status).toBe(400);
  });

  it('AUTH-001: a rejected admin edit changes nothing and sends no email', async () => {
    const { call, admin, onboard, store, mails } = await start();
    await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    const a = await admin();
    const me = store.userByEmail('reynol@example.com')!;
    const ana = store.userByEmail('ana@example.com')!;
    const sent = mails.length;
    const audits = () => store.lastAuditId();
    const before = audits();
    // last_admin: the only admin asks for a new email AND to become a member.
    const lastAdmin = await call('PATCH', `/api/auth/v1/users/${me.id}`, { cookie: a, body: { email: 'otro@example.com', name: 'Otro', role: 'MEMBER' } });
    expect(lastAdmin.status).toBe(400);
    expect(store.user(me.id)).toMatchObject({ email: 'reynol@example.com', role: 'ADMIN', name: me.name });
    // admin_ai: blocking the AI of someone who becomes admin in the same request.
    const adminAi = await call('PATCH', `/api/auth/v1/users/${ana.id}`, { cookie: a, body: { email: 'ana2@example.com', name: 'Ana Dos', role: 'ADMIN', aiBlocked: true } });
    expect(adminAi.status).toBe(400);
    expect(store.user(ana.id)).toMatchObject({ email: 'ana@example.com', role: 'MEMBER', name: 'Ana', ai_blocked: 0 });
    expect(mails.length).toBe(sent);
    expect(audits()).toBe(before);
    // A valid edit still applies as a whole, and the old address is told once.
    const ok = await call('PATCH', `/api/auth/v1/users/${ana.id}`, { cookie: a, body: { email: 'ana2@example.com', name: 'Ana Dos', role: 'ADMIN' } });
    expect(ok.status).toBe(200);
    expect(store.user(ana.id)).toMatchObject({ email: 'ana2@example.com', role: 'ADMIN', name: 'Ana Dos' });
    expect(mails.length).toBe(sent + 1);
  });

  it('OPS-005: cambiar el rol deja un evento con actor y objetivo distintos, sin nombres ni correos', async () => {
    const { call, admin, onboard, store } = await start();
    await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    const a = await admin();
    const ana = store.userByEmail('ana@example.com')!;
    expect((await call('PATCH', `/api/auth/v1/users/${ana.id}`, { cookie: a, body: { role: 'ADMIN', name: 'Ana Dos' } })).status).toBe(200);
    const events = store.logs.query({ category: 'AUDIT' });
    const role = events.find((e) => e.event === 'audit.user_role_changed')!;
    const ctx = role.context as { actor: string; target: string; detail: { from: string; to: string } };
    expect(ctx.detail).toEqual({ from: 'MEMBER', to: 'ADMIN' });
    expect(ctx.actor).toBeTruthy();
    expect(ctx.target).toBeTruthy();
    expect(ctx.actor).not.toBe(ctx.target);
    expect(role.requestId).toBeTruthy();
    expect(events.some((e) => e.event === 'audit.user_name_changed')).toBe(true);
    const text = JSON.stringify(events);
    expect(text).not.toMatch(/ana@example\.com|Ana Dos|reynol@example\.com/);
    expect(text).not.toContain(ana.id);
    // Deleting names who did it and whom (pseudonyms), and nobody's data.
    expect((await call('DELETE', `/api/auth/v1/users/${ana.id}`, { cookie: a })).status).toBe(200);
    const del = store.logs.query({ category: 'AUDIT' }).find((e) => e.event === 'audit.user_deleted')!.context as { actor: string; target: string };
    expect(del.actor).not.toBe(del.target);
  });

  it('OPS-007: borrar la cuenta borra también sus comentarios (texto e imagen), no los de otras personas', async () => {
    const { call, admin, onboard, store } = await start();
    await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    await onboard('beto@example.com', 'Beto', 'caballo correcto batería grapa');
    const ana = store.userByEmail('ana@example.com')!;
    const beto = store.userByEmail('beto@example.com')!;
    const base = { kind: 'IDEA' as const, screen: null, appVersion: null, platform: null, at: '2026-09-28T18:00:00.000Z' };
    store.insertFeedback({ ...base, id: 'f-ana', userId: ana.id, message: 'texto sintético', image: 'aGVsbG8=', imageType: 'image/png' });
    store.insertFeedback({ ...base, id: 'f-beto', userId: beto.id, message: 'otro texto', image: null, imageType: null });
    expect((await call('DELETE', `/api/auth/v1/users/${ana.id}`, { cookie: await admin() })).status).toBe(200);
    expect(store.feedbackItem('f-ana')).toBeUndefined();
    expect(store.feedbackItem('f-beto')).toBeDefined();
  });

  it('an admin edits name and email (never one in use); the old address is told; reactivating lets them back in', async () => {
    const { call, admin, onboard, store, login, mails } = await start();
    await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    await onboard('beto@example.com', 'Beto', 'lluvia tranquila sobre el valle');
    const id = store.userByEmail('ana@example.com')!.id;
    const a = await admin();
    expect((await call('PATCH', `/api/auth/v1/users/${id}`, { cookie: a, body: { email: 'BETO@example.com' } })).status).toBe(409);
    expect((await call('PATCH', `/api/auth/v1/users/${id}`, { cookie: a, body: { email: 'no-es-correo' } })).status).toBe(400);
    expect((await call('PATCH', `/api/auth/v1/users/${id}`, { cookie: a, body: { name: 'Ana López', email: 'Ana.Lopez@Example.com' } })).status).toBe(200);
    expect(store.user(id)).toMatchObject({ name: 'Ana López', email: 'ana.lopez@example.com' });
    expect(mails.some((m) => m.to === 'ana@example.com' && /cambió el correo/.test(m.subject))).toBe(true);
    expect((await login('ana.lopez@example.com', 'otra frase larga para ana')).status).toBe(200);
    // Inactivate, then reactivate.
    expect((await call('PATCH', `/api/auth/v1/users/${id}`, { cookie: a, body: { disabled: true } })).status).toBe(200);
    expect((await login('ana.lopez@example.com', 'otra frase larga para ana', {}, '198.51.100.70')).status).toBe(401);
    expect((await call('PATCH', `/api/auth/v1/users/${id}`, { cookie: a, body: { disabled: false } })).status).toBe(200);
    expect((await login('ana.lopez@example.com', 'otra frase larga para ana', {}, '198.51.100.71')).status).toBe(200);
  });
});

describe('forgotten password and invitations', { timeout: 30_000 }, () => {
  it('reset: generic answer, single-use link, new password, every session closed', async () => {
    const { call, login, mails, admin } = await start();
    const old = await admin();
    const none = await call('POST', '/api/auth/v1/password/forgot', { body: { email: 'nadie@example.com' } });
    const real = await call('POST', '/api/auth/v1/password/forgot', { body: { email: 'reynol@example.com' } });
    expect(none.body.message).toBe(real.body.message);
    expect(mails.filter((m) => /restablece/.test(m.subject))).toHaveLength(1);
    const token = /reset=(spr_[A-Za-z0-9_-]{43})/.exec(mails.find((m) => /restablece/.test(m.subject))!.text)![1]!;
    expect((await call('POST', '/api/auth/v1/password/reset/check', { body: { token } })).body.email).toBe('r***@example.com');
    expect((await call('POST', '/api/auth/v1/password/reset', { body: { token, password: 'corta' } })).status).toBe(400);
    expect((await call('POST', '/api/auth/v1/password/reset', { body: { token, password: 'mi nueva frase secreta 2026' } })).status).toBe(200);
    expect((await call('POST', '/api/auth/v1/password/reset', { body: { token, password: 'otra frase distinta 2026' } })).status).toBe(400); // used
    expect((await call('GET', '/api/auth/v1/me', { cookie: old })).status).toBe(401);
    expect((await login('reynol@example.com', ADMIN_PW)).status).toBe(401);
    expect((await login('reynol@example.com', 'mi nueva frase secreta 2026')).status).toBe(200);
  });

  it('reset links expire after 30 minutes', async () => {
    const { call, mails, advance } = await start();
    await call('POST', '/api/auth/v1/password/forgot', { body: { email: 'reynol@example.com' } });
    const token = /reset=(spr_[A-Za-z0-9_-]{43})/.exec(mails[0]!.text)![1]!;
    advance(31 * 60_000);
    expect((await call('POST', '/api/auth/v1/password/reset', { body: { token, password: 'mi nueva frase secreta 2026' } })).status).toBe(400);
  });

  it('invitations: one use, weak passwords refused, existing email refused', async () => {
    const { call, admin, mails } = await start();
    const a = await admin();
    // By default the admin shares the link; with «Enviar invitaciones por correo» it goes out by itself.
    const manual = await call('POST', '/api/auth/v1/users/invites', { cookie: a, body: { email: 'beto@example.com' } });
    expect(manual.body).toMatchObject({ emailed: false });
    expect(mails.some((m) => m.to === 'beto@example.com')).toBe(false);
    expect((await call('PUT', '/api/auth/v1/settings/mail', { cookie: a, body: { invites: true } })).body).toMatchObject({ available: true, invites: true });
    const inv = await call('POST', '/api/auth/v1/users/invites', { cookie: a, body: { email: 'Ana@Example.com' } });
    expect(inv.body).toMatchObject({ emailed: true });
    expect(mails.at(-1)!.to).toBe('ana@example.com');
    // Siena's designed email, with the plain text for clients without HTML.
    expect(mails.at(-1)!.html).toContain('Crear mi cuenta');
    expect(mails.at(-1)!.html).toContain('src="cid:siena-logo"');
    expect(mails.at(-1)!.text).toContain(String(inv.body.link));
    const token = /invite=(sui_[A-Za-z0-9_-]{43})/.exec(String(inv.body.link))![1]!;
    expect((await call('POST', '/api/auth/v1/invites/check', { body: { token } })).body.email).toBe('ana@example.com');
    expect((await call('POST', '/api/auth/v1/invites/accept', { body: { token, name: 'Ana', password: '123456789012' } })).status).toBe(400);
    expect((await call('POST', '/api/auth/v1/invites/accept', { body: { token, name: 'Ana', password: 'una frase larga de ana' } })).status).toBe(201);
    expect((await call('POST', '/api/auth/v1/invites/accept', { body: { token, name: 'Otra', password: 'una frase larga de otra' } })).status).toBe(400);
    expect((await call('POST', '/api/auth/v1/users/invites', { cookie: a, body: { email: 'ana@example.com' } })).status).toBe(409);
  });

  it('without email, admins hand out a reset link', async () => {
    const { call, admin, onboard, store } = await start({ sendMail: undefined });
    await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    const id = store.userByEmail('ana@example.com')!.id;
    const r = await call('POST', `/api/auth/v1/users/${id}/reset-link`, { cookie: await admin() });
    expect(r.body).toMatchObject({ emailed: false });
    expect(String(r.body.link)).toMatch(/^https:\/\/siena\.example\/login\/#reset=spr_/);
    // AUTH-004: the administrator's reset is traceable to actor and target, and never records the token.
    const event = store.logs.query({ category: 'SECURITY' }).find((e) => e.event === 'audit.password_reset_requested')!;
    const ctx = event.context as { actor: string; target: string; detail: { by: string } };
    expect(ctx.detail).toEqual({ by: 'ADMIN' });
    expect(ctx.actor).not.toBe(ctx.target);
    expect(JSON.stringify(event)).not.toContain('spr_');
  });
});

describe('two-step verification', { timeout: 30_000 }, () => {
  it('setup, sign-in with a code, replay refused, recovery code once, disable', async () => {
    const { call, login, admin, advance, now } = await start();
    const a = await admin();
    const setup = await call('POST', '/api/auth/v1/account/2fa/setup', { cookie: a });
    const secret = String(setup.body.secret);
    expect(String(setup.body.uri)).toMatch(/^otpauth:\/\/totp\/Siena%3Areynol%40example\.com\?secret=/);
    const code = () => totpCode(secret, Math.floor(now().getTime() / 30_000));
    expect((await call('POST', '/api/auth/v1/account/2fa/enable', { cookie: a, body: { code: '000000', password: ADMIN_PW } })).status).toBe(400);
    const enabled = await call('POST', '/api/auth/v1/account/2fa/enable', { cookie: a, body: { code: code(), password: ADMIN_PW } });
    const recovery = enabled.body.recoveryCodes as string[];
    expect(recovery).toHaveLength(10);
    advance(60_000);
    // Password alone is not enough.
    const step1 = await login('reynol@example.com', ADMIN_PW);
    expect(step1.body).toMatchObject({ ok: false, twoFactor: true });
    expect(step1.cookie).toBeNull();
    const c = code();
    expect((await login('reynol@example.com', ADMIN_PW, { code: c })).status).toBe(200);
    expect((await login('reynol@example.com', ADMIN_PW, { code: c })).status).toBe(401); // same code again
    expect((await login('reynol@example.com', ADMIN_PW, { code: recovery[0] })).status).toBe(200);
    expect((await login('reynol@example.com', ADMIN_PW, { code: recovery[0] })).status).toBe(401);
    advance(60_000);
    expect((await call('POST', '/api/auth/v1/account/2fa/disable', { cookie: a, body: { password: ADMIN_PW, code: code() } })).status).toBe(200);
    expect((await login('reynol@example.com', ADMIN_PW)).status).toBe(200);
  });

  it('changing the password needs the current one and closes the other sessions', async () => {
    const { call, admin, login } = await start();
    const a = await admin();
    const other = await admin();
    expect((await call('POST', '/api/auth/v1/account/password', { cookie: a, body: { current: 'mal', next: 'una nueva frase segura' } })).status).toBe(401);
    expect((await call('POST', '/api/auth/v1/account/password', { cookie: a, body: { current: ADMIN_PW, next: 'una nueva frase segura' } })).status).toBe(200);
    expect((await call('GET', '/api/auth/v1/me', { cookie: a })).status).toBe(200);
    expect((await call('GET', '/api/auth/v1/me', { cookie: other })).status).toBe(401);
    expect((await login('reynol@example.com', 'una nueva frase segura')).status).toBe(200);
  });
});

describe('mailer', () => {
  it('speaks SMTP: auth, envelope, headers, base64 body', async () => {
    const lines: string[] = [];
    const server = createNetServer((socket) => {
      socket.write('220 test\r\n');
      let data = false;
      socket.on('data', (chunk) => {
        for (const line of chunk.toString().split('\r\n').filter(Boolean)) {
          lines.push(line);
          if (data) {
            if (line === '.') {
              data = false;
              socket.write('250 queued\r\n');
            }
            continue;
          }
          if (line.startsWith('EHLO')) socket.write('250-test\r\n250 AUTH PLAIN\r\n');
          else if (line.startsWith('AUTH')) socket.write('235 ok\r\n');
          else if (line === 'DATA') {
            data = true;
            socket.write('354 go\r\n');
          } else if (line === 'QUIT') socket.end('221 bye\r\n');
          else socket.write('250 ok\r\n');
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    closers.push(() => server.close());
    const port = (server.address() as AddressInfo).port;
    const send = smtpMailer({ ...parseSmtpUrl(`smtp://u%40x:p@127.0.0.1:${port}`, 'Siena <no-reply@siena.example>'), insecure: true });
    await send({ to: 'ana@example.com', subject: 'Siena: restablece tu contraseña', text: 'Hola\n.línea con punto' });
    expect(lines).toContain(`AUTH PLAIN ${Buffer.from('\0u@x\0p').toString('base64')}`);
    expect(lines).toContain('MAIL FROM:<no-reply@siena.example>');
    expect(lines).toContain('RCPT TO:<ana@example.com>');
    expect(lines.some((l) => l.startsWith('Subject: =?UTF-8?B?'))).toBe(true);
    await expect(send({ to: 'x@y.com\r\nBcc: z@w.com', subject: 's', text: 't' })).rejects.toThrow();
    // With HTML: one multipart/alternative message, plain text first and Siena's design last.
    lines.length = 0;
    await send({ to: 'ana@example.com', subject: 'Siena', text: 'Hola', html: '<p>Hola</p>' });
    expect(lines.some((l) => /^Content-Type: multipart\/alternative; boundary="siena-/.test(l))).toBe(true);
    expect(lines.filter((l) => l === 'Content-Type: text/plain; charset=utf-8')).toHaveLength(1);
    expect(lines.filter((l) => l === 'Content-Type: text/html; charset=utf-8')).toHaveLength(1);
    // Siena's template: the logo travels inside the email, next to the HTML that shows it.
    lines.length = 0;
    await send({ to: 'ana@example.com', subject: 'Siena', ...renderMail({ title: 'Hola', paragraphs: ['Hola'] }, 'https://siena.example') });
    expect(lines.some((l) => /^Content-Type: multipart\/related; boundary="siena-rel-/.test(l))).toBe(true);
    expect(lines).toContain('Content-ID: <siena-logo>');
    expect(lines).toContain('Content-Type: image/png; name="siena.png"');
  });
});
