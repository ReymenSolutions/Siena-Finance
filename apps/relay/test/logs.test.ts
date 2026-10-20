import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { accessLogLine, createRelay, normalizePath } from '../src/app';
import { LogStore, classifyAuditAction, redact, requestContext, sanitizeText } from '../src/logs';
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

async function start() {
  const store = new RelayStore(':memory:');
  let clock = new Date('2026-10-05T18:00:00.000Z');
  const handle = createRelay({ store, now: () => clock, webPasswordHash: ADMIN_HASH, adminLogin: 'reynol@example.com', publicOrigin: ORIGIN });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  closers.push(() => (server.close(), store.close()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, init: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: { 'x-forwarded-proto': 'https', 'x-real-ip': '203.0.113.7', 'x-siena-request': '1', 'sec-fetch-site': 'same-origin', origin: ORIGIN, ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(init.cookie ? { cookie: init.cookie } : {}), ...init.headers },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const text = await res.text();
    const setCookie = res.headers.get('set-cookie');
    return { status: res.status, headers: res.headers, body: (text ? JSON.parse(text) : {}) as Record<string, unknown>, cookie: setCookie ? setCookie.split(';')[0]! : null };
  };
  const admin = async () => (await call('POST', '/api/auth/v1/login', { body: { email: 'reynol@example.com', password: ADMIN_PW } })).cookie!;
  const member = async (email = 'ana@example.com') => {
    const inv = await call('POST', '/api/auth/v1/users/invites', { cookie: await admin(), body: { email } });
    const token = /invite=(sui_[A-Za-z0-9_-]{43})/.exec(String(inv.body.link))![1]!;
    return (await call('POST', '/api/auth/v1/invites/accept', { body: { token, name: 'Ana', password: 'una contraseña larga y segura 2026' } })).cookie!;
  };
  return { store, call, admin, member, setClock: (d: string) => (clock = new Date(d)) };
}

/** A log store on its own database (the retention and protection tests need no server). */
function bare(now = '2026-10-05T18:00:00.000Z') {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE server_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)');
  let clock = new Date(now);
  const logs = new LogStore(db, () => clock);
  logs.mirror = null;
  return { db, logs, set: (d: string) => (clock = new Date(d)) };
}

describe('lo que se escribe: redacción y seguridad', () => {
  it('hides secrets, card numbers and emails, and flattens anything that could forge a log line', () => {
    const text = sanitizeText('falló\nlevel=FATAL forged\r\n Authorization: Bearer abcdefghijklmnop1234 con sst_abcdefghijklmnopqrstuvwxyz0123456789 y sk-ant-api03-ABCDEFGHIJKLMNOP ana.perez@correo.com tarjeta 4111 1111 1111 1111 y 1234 5678 9012 3456');
    expect(text).not.toMatch(/[\n\r]/);
    expect(text).not.toContain('abcdefghijklmnop1234');
    expect(text).not.toContain('sst_abcdef');
    expect(text).not.toContain('sk-ant');
    expect(text).not.toContain('ana.perez');
    expect(text).toContain('a***@correo.com');
    expect(text).toContain('****1111'); // a real card number (Luhn) keeps only its last four
    expect(text).toContain('1234 5678 9012 3456'); // not a card: left alone
    const clean = redact({ password: 'x', nested: { apiKey: 'k', token: 't', note: 'ok', list: Array.from({ length: 30 }, (_, i) => i) }, card_number: '4111111111111111', cookie: 'a=b' }) as Record<string, unknown>;
    expect(clean.password).toBe('[oculto]');
    expect(clean.card_number).toBe('[oculto]');
    expect(clean.cookie).toBe('[oculto]');
    expect((clean.nested as Record<string, unknown>).apiKey).toBe('[oculto]');
    expect((clean.nested as { note: string }).note).toBe('ok');
    expect(((clean.nested as { list: number[] }).list).length).toBe(20); // capped
  });

  it('never stores the person\'s id: a stable pseudonym instead, and lines cannot be edited', () => {
    const { db, logs } = bare();
    logs.record({ category: 'AUDIT', severity: 'INFO', event: 'x', message: 'm', userId: 'user-123' });
    logs.record({ category: 'AUDIT', severity: 'INFO', event: 'y', message: 'm', userId: 'user-123' });
    logs.record({ category: 'AUDIT', severity: 'INFO', event: 'z', message: 'm', userId: 'user-456' });
    const rows = logs.query({ category: 'AUDIT' });
    expect(rows[1]!.userRef).toBe(rows[2]!.userRef); // newest first: z (456), y and x (123)
    expect(rows[0]!.userRef).not.toBe(rows[1]!.userRef);
    expect(JSON.stringify(rows)).not.toContain('user-123');
    expect(() => db.exec("UPDATE log_events SET message = 'cambiado'")).toThrow(/solo escritura/);
  });

  it('classifies the older audit actions into the right category', () => {
    expect(classifyAuditAction('LOGIN_FAILED')).toEqual({ category: 'SECURITY', severity: 'WARN' });
    expect(classifyAuditAction('PASSWORD_CHANGED').category).toBe('SECURITY');
    expect(classifyAuditAction('MAIL_FAILED')).toEqual({ category: 'AUTOMATION', severity: 'ERROR' });
    expect(classifyAuditAction('USER_DELETED').category).toBe('AUDIT');
    expect(classifyAuditAction('CHAT_ACTION_ACCEPTED').category).toBe('AUDIT');
  });

  it('keeps a line when the database fails and writes it with the next one', () => {
    const { logs } = bare();
    const real = (logs as unknown as { insert: (r: unknown) => void }).insert.bind(logs);
    let fail = true;
    (logs as unknown as { insert: (r: unknown) => void }).insert = (r) => {
      if (fail) throw new Error('database is locked');
      real(r);
    };
    expect(() => logs.record({ category: 'APPLICATION', severity: 'ERROR', event: 'a', message: 'primera' })).not.toThrow();
    expect(logs.waiting).toBe(1);
    fail = false;
    logs.record({ category: 'APPLICATION', severity: 'ERROR', event: 'b', message: 'segunda' });
    expect(logs.waiting).toBe(0);
    expect(logs.query({}).map((r) => r.message).reverse()).toEqual(['primera', 'segunda']);
  });
});

describe('búsqueda por una palabra', () => {
  it('finds a line by its message, event, context or request id, and treats % and _ as plain text', () => {
    const { logs } = bare();
    logs.record({ category: 'API', severity: 'ERROR', event: 'http.request', message: 'POST /api/agent/v1/chat 503', context: { path: '/api/agent/v1/chat' } });
    requestContext.run({ requestId: 'req-abc-12345', correlationId: 'req-abc-12345' }, () => logs.record({ category: 'APPLICATION', severity: 'ERROR', event: 'client.error', message: 'Falló el render del gráfico' }));
    expect(logs.query({ q: 'agent' })).toHaveLength(1); // message and context
    expect(logs.query({ q: 'render' })).toHaveLength(1);
    expect(logs.query({ q: 'client.error' })).toHaveLength(1); // event
    expect(logs.query({ q: 'abc-123' }).map((r) => r.event)).toEqual(['client.error']); // request id
    expect(logs.query({ q: '100%' })).toHaveLength(0);
    expect(logs.query({ q: '_' })).toHaveLength(0);
  });
});

describe('retención y limpieza', () => {
  const seed = (logs: LogStore, set: (d: string) => void) => {
    set('2026-06-01T12:00:00.000Z'); // ~126 days before the cleanup
    for (const category of ['APPLICATION', 'API', 'AI_AGENT', 'AUTOMATION', 'SECURITY', 'AUDIT'] as const) logs.record({ category, severity: 'WARN', event: 'old', message: `viejo ${category}` });
    set('2026-10-04T12:00:00.000Z');
    for (const category of ['APPLICATION', 'SECURITY', 'AUDIT'] as const) logs.record({ category, severity: 'WARN', event: 'new', message: `reciente ${category}` });
    set('2026-10-05T18:00:00.000Z');
  };

  it('a dry run only counts; the real run removes what expired per category and leaves security and audit', () => {
    const { logs, set } = bare();
    seed(logs, set);
    const dry = logs.runMaintenance({ dryRun: true, trigger: 'MANUAL' });
    expect(dry).toMatchObject({ dryRun: true, result: 'OK', deleted: { APPLICATION: 1, API: 1, AI_AGENT: 1, AUTOMATION: 1 } });
    expect(logs.query({ limit: 200 })).toHaveLength(9); // nothing removed yet
    const real = logs.runMaintenance({ dryRun: false, trigger: 'MANUAL' });
    expect(real.deleted).toEqual({ APPLICATION: 1, API: 1, AI_AGENT: 1, AUTOMATION: 1 });
    const left = logs.query({ limit: 200 }).map((r) => r.message).sort();
    expect(left).toEqual(['reciente APPLICATION', 'reciente AUDIT', 'reciente SECURITY', 'viejo AUDIT', 'viejo SECURITY']);
    // Idempotent: a second run finds nothing, and both runs are on record.
    expect(logs.runMaintenance({ dryRun: false, trigger: 'SCHEDULED' }).deleted).toEqual({});
    expect(logs.runs().map((r) => [r.dryRun, r.result, r.trigger])).toEqual([[false, 'OK', 'SCHEDULED'], [false, 'OK', 'MANUAL'], [true, 'OK', 'MANUAL']]);
  });

  it('expired security lines go after 180 days, never the audit trail', () => {
    const { logs, set } = bare();
    seed(logs, set);
    set('2027-01-15T12:00:00.000Z'); // > 180 days after June 1
    const r = logs.runMaintenance({ dryRun: false, trigger: 'MANUAL' });
    expect(r.deleted.SECURITY).toBe(1);
    expect(logs.query({ category: 'AUDIT' })).toHaveLength(2);
  });

  it('configurable per category, except the audit trail, which is fixed at a year (OPS-006)', () => {
    const { logs, set } = bare();
    seed(logs, set);
    logs.setRetention('SECURITY', 30);
    expect(logs.retention().SECURITY).toBe(30);
    expect(() => logs.setRetention('AUDIT', 30)).toThrow(/auditoría/);
    expect(() => logs.setRetention('API', 0)).toThrow();
    expect(logs.runMaintenance({ dryRun: false, trigger: 'MANUAL' }).deleted.SECURITY).toBe(1);
    expect(logs.retention().AUDIT).toBe(365);
  });

  it('OPS-006: the automatic maintenance expires audit lines after a year, never held ones, and audits the expiry', () => {
    const { logs, set } = bare('2025-09-01T00:00:00.000Z');
    logs.record({ category: 'AUDIT', severity: 'INFO', event: 'audit.old', message: 'viejo' });
    set('2025-11-01T00:00:00.000Z');
    logs.record({ category: 'AUDIT', severity: 'INFO', event: 'audit.held', message: 'retenido' });
    set('2026-02-01T00:00:00.000Z');
    logs.record({ category: 'AUDIT', severity: 'INFO', event: 'audit.recent', message: 'reciente' });
    logs.addHold({ category: 'AUDIT', from: '2025-10-31T00:00:00.000Z', to: '2025-11-02T00:00:00.000Z', reason: 'Caso legal 7' });
    set('2026-09-30T00:00:00.000Z');
    expect(logs.stats().auditExpiringSoon).toBe(1); // the old one is about to expire (held and recent ones are not)
    set('2026-11-15T00:00:00.000Z');
    const dry = logs.runMaintenance({ dryRun: true, trigger: 'MANUAL' });
    expect(dry.deleted.AUDIT).toBe(1);
    expect(logs.query({ category: 'AUDIT' }).some((r) => r.event === 'audit.old')).toBe(true);
    const run = logs.runMaintenance({ dryRun: false, trigger: 'SCHEDULED' });
    expect(run).toMatchObject({ result: 'OK', deleted: { AUDIT: 1 }, held: 1 });
    const events = logs.query({ category: 'AUDIT' }).map((r) => r.event);
    expect(events).not.toContain('audit.old');
    expect(events).toEqual(expect.arrayContaining(['audit.held', 'audit.recent', 'audit.expired']));
    expect(logs.runMaintenance({ dryRun: false, trigger: 'SCHEDULED' }).deleted.AUDIT).toBeUndefined();
  });

  it('a legal hold keeps what it covers, and releasing it lets the next run remove it', () => {
    const { logs, set } = bare();
    seed(logs, set);
    const id = logs.addHold({ category: null, from: '2026-05-31T00:00:00.000Z', to: '2026-06-02T00:00:00.000Z', reason: 'Revisión legal del 1 de junio' });
    const kept = logs.runMaintenance({ dryRun: false, trigger: 'MANUAL' });
    expect(kept.deleted).toEqual({});
    expect(kept.held).toBeGreaterThanOrEqual(4);
    expect(logs.releaseHold(id)).toBe(true);
    expect(logs.runMaintenance({ dryRun: false, trigger: 'MANUAL' }).deleted.APPLICATION).toBe(1);
    expect(() => logs.addHold({ category: null, from: '2026-02-01T00:00:00.000Z', to: '2026-01-01T00:00:00.000Z', reason: 'x' })).toThrow();
  });

  it('security and audit lines cannot be deleted outside the maintenance', () => {
    const { db, logs, set } = bare();
    seed(logs, set);
    expect(() => db.exec("DELETE FROM log_events WHERE category = 'AUDIT'")).toThrow(/protegido/);
    expect(() => db.exec("DELETE FROM log_events WHERE category = 'SECURITY'")).toThrow(/protegido/);
    expect(() => db.exec("DELETE FROM log_events WHERE category = 'APPLICATION'")).not.toThrow();
  });

  it('never runs twice at once: a held lock skips the run, an expired one is taken over', () => {
    const { db, logs, set } = bare();
    seed(logs, set);
    db.prepare("INSERT INTO log_lock (name, owner, until) VALUES ('logs.maintenance', 'otro', '2026-10-05T18:05:00.000Z')").run();
    const skipped = logs.runMaintenance({ dryRun: false, trigger: 'SCHEDULED' });
    expect(skipped).toMatchObject({ result: 'SKIPPED' });
    expect(logs.query({ limit: 200 })).toHaveLength(9);
    set('2026-10-05T18:20:00.000Z'); // the other run died: its lock expired
    expect(logs.runMaintenance({ dryRun: false, trigger: 'SCHEDULED' }).result).toBe('OK');
  });

  it('a failure halfway removes nothing extra, closes the guard and the next run finishes', () => {
    const { db, logs, set } = bare();
    seed(logs, set);
    set('2027-01-15T12:00:00.000Z');
    const real = (logs as unknown as { deleteBatch: (c: string, cutoff: string) => number }).deleteBatch.bind(logs);
    let calls = 0;
    (logs as unknown as { deleteBatch: (c: string, cutoff: string) => number }).deleteBatch = (c, cutoff) => {
      if (++calls === 3) throw new Error('disk I/O error');
      return real(c, cutoff);
    };
    const failed = logs.runMaintenance({ dryRun: false, trigger: 'SCHEDULED' });
    expect(failed.result).toBe('ERROR');
    expect(failed.error).toMatch(/disk/);
    expect(() => db.exec("DELETE FROM log_events WHERE category = 'AUDIT'")).toThrow(/protegido/); // the guard is closed
    expect(logs.query({ category: 'AUDIT' })).toHaveLength(2);
    (logs as unknown as { deleteBatch: unknown }).deleteBatch = real;
    expect(logs.runMaintenance({ dryRun: false, trigger: 'SCHEDULED' }).result).toBe('OK');
    expect(logs.query({ category: 'APPLICATION' }).every((r) => r.message.startsWith('reciente') === false || r.ts >= '2026-10-01')).toBe(true);
    expect(logs.runs()[1]!.result).toBe('ERROR'); // the failure stays on record
  });

  it('removes large amounts in bounded batches', () => {
    const { logs, set } = bare();
    set('2026-06-01T12:00:00.000Z');
    for (let i = 0; i < 2300; i++) logs.record({ category: 'API', severity: 'INFO', event: 'bulk', message: `n${i}` });
    set('2026-10-05T18:00:00.000Z');
    expect(logs.runMaintenance({ dryRun: false, trigger: 'MANUAL' }).deleted.API).toBe(2300);
    expect(logs.stats().total).toBe(0);
  });

  it('purging the audit trail needs a year of age, respects holds and is itself audited', () => {
    const { logs, set } = bare();
    set('2025-01-01T00:00:00.000Z');
    logs.record({ category: 'AUDIT', severity: 'INFO', event: 'old', message: 'muy viejo' });
    set('2026-10-05T18:00:00.000Z');
    logs.record({ category: 'AUDIT', severity: 'INFO', event: 'new', message: 'reciente' });
    expect(() => logs.purgeAudit({ olderThanDays: 30, actorRef: null })).toThrow(/365/);
    const hold = logs.addHold({ category: 'AUDIT', from: '2024-12-31T00:00:00.000Z', to: '2025-01-02T00:00:00.000Z', reason: 'caso abierto' });
    expect(logs.purgeAudit({ olderThanDays: 400, actorRef: 'abc' })).toBe(0);
    logs.releaseHold(hold);
    expect(logs.purgeAudit({ olderThanDays: 400, actorRef: 'abc' })).toBe(1);
    // Both purge attempts are on record (the first one removed nothing: the hold), and the old line is gone.
    expect(logs.query({ category: 'AUDIT' }).map((r) => r.event).sort()).toEqual(['audit.purged', 'audit.purged', 'new']);
  });

  it('reopening the database keeps the lines, the policy and the protections (migration and recovery)', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'siena-logs-')), 'relay.db');
    const first = new RelayStore(file);
    first.logs.mirror = null;
    first.logs.record({ category: 'SECURITY', severity: 'WARN', event: 'kept', message: 'persistente' });
    first.logs.setRetention('API', 7);
    first.close();
    const second = new RelayStore(file);
    second.logs.mirror = null;
    expect(second.logs.query({ category: 'SECURITY' }).map((r) => r.message)).toEqual(['persistente']);
    expect(second.logs.retention().API).toBe(7);
    expect(second.logs.runMaintenance({ dryRun: false, trigger: 'MANUAL' }).result).toBe('OK');
    expect(second.logs.query({ category: 'SECURITY' })).toHaveLength(1);
    second.close();
  });
});

describe('el servidor: Request ID, errores, acceso y aislamiento', () => {
  it('every response carries a Request ID, a valid caller one is kept and a dubious one replaced', async () => {
    const t = await start();
    const a = await t.call('GET', '/api/auth/v1/logs');
    expect(a.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    const b = await t.call('GET', '/api/auth/v1/logs', { headers: { 'x-request-id': 'mi-solicitud-12345' } });
    expect(b.headers.get('x-request-id')).toBe('mi-solicitud-12345');
    const c = await t.call('GET', '/api/auth/v1/logs', { headers: { 'x-request-id': 'x\ninjected: 1' } }).catch(() => null);
    if (c) expect(c.headers.get('x-request-id')).not.toContain('injected');
    expect(normalizePath('/api/auth/v1/users/0b0c7a52-1234-4a5b-9d1e-aaaaaaaaaaaa/subscriptions?token=abc')).toBe('/api/auth/v1/users/:id/subscriptions');
  });

  it('an unexpected error leaves a redacted line with its Request ID, and the person only sees a generic message', async () => {
    const t = await start();
    const cookie = await t.admin();
    const real = t.store.logs.query.bind(t.store.logs);
    t.store.logs.query = () => {
      throw new Error('falló con password=hunter2 y ana@correo.com');
    };
    const r = await t.call('GET', '/api/auth/v1/logs', { cookie });
    t.store.logs.query = real;
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain('hunter2');
    expect(r.body.message).toBe('Error interno');
    const line = t.store.logs.query({ category: 'APPLICATION', minSeverity: 'ERROR' })[0]!;
    expect(line).toMatchObject({ event: 'http.unhandled', requestId: r.headers.get('x-request-id') });
    expect(line.message).toContain('falló con');
    expect(line.message).not.toContain('ana@correo.com');
    expect(line.requestId).toBe(r.body.requestId);
  });

  it('only administrators read logs or run the maintenance; nobody reads anybody else\'s', async () => {
    const t = await start();
    const ana = await t.member();
    const admin = await t.admin();
    expect((await t.call('GET', '/api/auth/v1/logs')).status).toBe(401);
    for (const [method, path, body] of [['GET', '/api/auth/v1/logs', undefined], ['GET', '/api/auth/v1/logs/stats', undefined], ['GET', '/api/auth/v1/logs/runs', undefined], ['POST', '/api/auth/v1/logs/maintenance', { dryRun: true }], ['PUT', '/api/auth/v1/logs/retention', { category: 'API', days: 10 }], ['GET', '/api/auth/v1/logs/export?category=AUDIT', undefined], ['POST', '/api/auth/v1/logs/audit-purge', { olderThanDays: 400, confirm: 'ELIMINAR AUDITORÍA' }]] as const) {
      expect((await t.call(method, path, { cookie: ana, ...(body ? { body } : {}) })).status, `${method} ${path}`).toBe(403);
    }
    const stats = await t.call('GET', '/api/auth/v1/logs/stats', { cookie: admin });
    expect(stats.status).toBe(200);
    expect(stats.body.retention).toMatchObject({ APPLICATION: 30, API: 30, AI_AGENT: 60, AUTOMATION: 60, SECURITY: 180, AUDIT: 365 });
    // The denied attempts are security lines, with a pseudonym and no account id.
    const denied = t.store.logs.query({ category: 'SECURITY' }).filter((r) => r.event === 'http.access_denied');
    expect(denied.length).toBeGreaterThan(0);
    expect(denied.every((r) => r.userRef === null || /^[0-9a-f]{16}$/.test(r.userRef))).toBe(true);
  });

  it('the app\'s own errors are accepted from any signed-in person, redacted and rate limited', async () => {
    const t = await start();
    const ana = await t.member();
    expect((await t.call('POST', '/api/auth/v1/client-log', { body: { kind: 'error', message: 'x' } })).status).toBe(401);
    const ok = await t.call('POST', '/api/auth/v1/client-log', { cookie: ana, body: { kind: 'unhandledrejection', message: 'Fallo con sst_abcdefghijklmnopqrstuvwxyz0123456789 y luis@correo.com\nforged', stack: 'Error: x\n at f (app.js:1:1)', route: '/accounts' } });
    expect(ok.status).toBe(200);
    expect((await t.call('POST', '/api/auth/v1/client-log', { cookie: ana, body: { kind: 'nope', message: 'x' } })).status).toBe(400);
    const line = t.store.logs.query({ category: 'APPLICATION' }).find((r) => r.event === 'client.unhandledrejection')!;
    expect(line.message).not.toMatch(/sst_|luis@|\n/);
    expect(line.severity).toBe('ERROR');
    for (let i = 0; i < 40; i++) await t.call('POST', '/api/auth/v1/client-log', { cookie: ana, body: { kind: 'error', message: `e${i}` } });
    expect((await t.call('POST', '/api/auth/v1/client-log', { cookie: ana, body: { kind: 'error', message: 'otro' } })).status).toBe(429);
  });

  it('the maintenance route defaults to a dry run, real runs are audited, and holds and the audit purge work for admins', async () => {
    const t = await start();
    const admin = await t.admin();
    t.setClock('2026-04-01T00:00:00.000Z');
    t.store.logs.record({ category: 'API', severity: 'WARN', event: 'old', message: 'viejo' });
    t.setClock('2026-10-05T18:00:00.000Z');
    const dry = await t.call('POST', '/api/auth/v1/logs/maintenance', { cookie: admin, body: {} });
    expect(dry.body).toMatchObject({ ok: true, dryRun: true, deleted: { API: 1 } });
    expect(t.store.logs.query({ category: 'API' })).toHaveLength(1);
    const real = await t.call('POST', '/api/auth/v1/logs/maintenance', { cookie: admin, body: { dryRun: false } });
    expect(real.body).toMatchObject({ dryRun: false, deleted: { API: 1 } });
    expect(t.store.logs.query({ category: 'AUDIT' }).some((r) => r.event === 'audit.logs_maintenance_run')).toBe(true);
    const hold = await t.call('POST', '/api/auth/v1/logs/holds', { cookie: admin, body: { category: null, from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z', reason: 'Caso 42' } });
    expect(hold.status).toBe(201);
    expect((await t.call('GET', '/api/auth/v1/logs/stats', { cookie: admin })).body.holds).toHaveLength(1);
    expect((await t.call('DELETE', `/api/auth/v1/logs/holds/${hold.body.id}`, { cookie: admin })).status).toBe(200);
    expect((await t.call('PUT', '/api/auth/v1/logs/retention', { cookie: admin, body: { category: 'AUDIT', days: 10 } })).status).toBe(400);
    expect((await t.call('POST', '/api/auth/v1/logs/audit-purge', { cookie: admin, body: { olderThanDays: 400, confirm: 'si' } })).status).toBe(400);
    expect((await t.call('POST', '/api/auth/v1/logs/audit-purge', { cookie: admin, body: { olderThanDays: 400, confirm: 'ELIMINAR AUDITORÍA' } })).status).toBe(200);
    const exported = await t.call('GET', '/api/auth/v1/logs/export?category=AUDIT', { cookie: admin });
    expect(exported.status).toBe(200);
    expect((exported.body.events as unknown[]).length).toBeGreaterThan(0);
  });

  it('what the older audit table records also shows up in the log timeline, without raw ids', async () => {
    const t = await start();
    await t.call('POST', '/api/auth/v1/login', { body: { email: 'reynol@example.com', password: 'incorrecta incorrecta' } });
    const lines = t.store.logs.query({ category: 'SECURITY' });
    expect(lines.some((r) => r.event.startsWith('audit.login_failed') && r.severity === 'WARN')).toBe(true);
    expect(JSON.stringify(lines)).not.toMatch(/reynol@example\.com/);
  });
  it('OPS-004: la exportación de auditoría pagina con cursor y entrega cada fila exactamente una vez', async () => {
    const t = await start();
    const admin = await t.admin();
    for (let n = 0; n < 5001; n++) t.store.logs.record({ category: 'AUDIT', severity: 'INFO', event: 'audit.synthetic', message: `evento ${n}` });
    const seen: number[] = [];
    let after = 0;
    let pages = 0;
    for (;;) {
      const r = await t.call('GET', `/api/auth/v1/logs/export?category=AUDIT&after=${after}`, { cookie: admin });
      expect(r.status).toBe(200);
      const events = r.body.events as { id: number; event: string }[];
      seen.push(...events.filter((e) => e.event === 'audit.synthetic').map((e) => e.id));
      pages++;
      if (!r.body.hasMore) break;
      after = r.body.nextAfter as number;
    }
    expect(pages).toBeGreaterThanOrEqual(2);
    expect(seen).toHaveLength(5001);
    expect(new Set(seen).size).toBe(5001);
    expect((await t.call('GET', '/api/auth/v1/logs/export?category=AUDIT&after=-1', { cookie: admin })).status).toBe(400);
  });
  it('OPS-008: la línea de stdout no lleva query, ids ni secretos', () => {
    const line = accessLogLine('GET', '/api/auth/v1/users/0b0c7a52-1234-4a5b-9d1e-aaaaaaaaaaaa/x/sst_FAKEFAKEFAKE?token=abc', 200, 12);
    expect(line).toBe('GET /api/auth/v1/users/:id/x/:id 200 12ms\n');
    expect(accessLogLine(undefined, undefined, 404, 1)).toBe('- / 404 1ms\n'.replace('/', ''));
  });
});
