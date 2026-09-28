import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AccountRow } from '@siena/domain';
import { rowsFromBackup } from '@siena/domain';
import { createTestEnv } from '@siena/domain/testing';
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

async function start(secretKey: Buffer | null = randomBytes(32)) {
  const store = new RelayStore(':memory:');
  const handle = createRelay({ store, webPasswordHash: ADMIN_HASH, adminLogin: 'reynol@example.com', publicOrigin: ORIGIN, secretKey, pairingCode: 'codigo-de-emparejamiento-123' });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  closers.push(() => (server.close(), store.close()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, init: { cookie?: string; auth?: string; body?: unknown } = {}) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {
        'x-forwarded-proto': 'https',
        'x-real-ip': '203.0.113.7',
        ...(init.auth ? { authorization: init.auth } : { 'x-siena-request': '1', 'sec-fetch-site': 'same-origin', origin: ORIGIN }),
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const text = await res.text();
    const setCookie = res.headers.get('set-cookie');
    return { status: res.status, body: (text ? JSON.parse(text) : {}) as Record<string, unknown>, cookie: setCookie ? setCookie.split(';')[0]! : null };
  };
  const login = async (email: string, password: string) => (await call('POST', '/api/auth/v1/login', { body: { email, password } })).cookie!;
  const admin = () => login('reynol@example.com', ADMIN_PW);
  const onboard = async (email: string, name: string, password: string) => {
    const inv = await call('POST', '/api/auth/v1/users/invites', { cookie: await admin(), body: { email } });
    const token = /invite=(sui_[A-Za-z0-9_-]{43})/.exec(String(inv.body.link))![1]!;
    return (await call('POST', '/api/auth/v1/invites/accept', { body: { token, name, password } })).cookie!;
  };
  return { store, call, login, admin, onboard };
}

/** Rows of a real ledger: an account and an expense with a merchant name. */
async function ledgerRows(merchant: string): Promise<AccountRow[]> {
  const e = await createTestEnv();
  await e.services.categories.seedDefaults(e.ctx);
  const bank = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '1000' });
  await e.services.transactions.recordExpense(e.ctx, { accountId: bank.id, amount: '42', occurredOn: '2026-09-27', merchantName: merchant });
  return JSON.parse(JSON.stringify(rowsFromBackup(await e.services.backup.createBackup(e.ctx), null))) as AccountRow[];
}

describe('account data on the server', () => {
  it('each account reads and writes only its own rows; another session of the same account gets them', async () => {
    const { call, admin, onboard, login } = await start();
    const a = await admin();
    const b = await onboard('ana@example.com', 'Ana', 'otra frase larga para ana');
    const rowsA = await ledgerRows('Tienda de Reynol');

    const put = await call('POST', '/api/data/v1/rows', { cookie: a, body: { rows: rowsA } });
    expect(put.body).toMatchObject({ accepted: rowsA.length, unchanged: 0, keptNewer: 0 });
    // Ana sees nothing of it.
    expect((await call('GET', '/api/data/v1/rows?since=0', { cookie: b })).body.rows).toEqual([]);
    expect((await call('GET', '/api/data/v1/status', { cookie: b })).body).toMatchObject({ rows: 0 });
    // Another session (another phone) of Reynol's account gets everything.
    const a2 = await login('reynol@example.com', ADMIN_PW);
    const pulled = await call('GET', '/api/data/v1/rows?since=0', { cookie: a2 });
    expect((pulled.body.rows as AccountRow[]).map((r) => `${r.table}:${r.id}`).sort()).toEqual(rowsA.map((r) => `${r.table}:${r.id}`).sort());
    expect(JSON.stringify(pulled.body.rows)).toContain('Tienda de Reynol');

    // Ana pushing a row with the same id only touches her own copy.
    const same = rowsA.find((r) => r.table === 'accounts')!;
    expect((await call('POST', '/api/data/v1/rows', { cookie: b, body: { rows: [same] } })).body).toMatchObject({ accepted: 1 });
    expect((await call('GET', '/api/data/v1/status', { cookie: a })).body).toMatchObject({ rows: rowsA.length });
    // Nothing in the request can point at another account: an extra user id is ignored.
    await call('POST', '/api/data/v1/rows', { cookie: b, body: { rows: [], userId: 'reynol' } });
    expect((await call('GET', '/api/data/v1/rows?since=0', { cookie: b })).body.rows).toHaveLength(1);
  });

  it('pushing the same rows again changes nothing; older copies never overwrite newer ones', async () => {
    const { call, admin } = await start();
    const a = await admin();
    const rows = await ledgerRows('OXXO');
    await call('POST', '/api/data/v1/rows', { cookie: a, body: { rows } });
    const status = (await call('GET', '/api/data/v1/status', { cookie: a })).body;
    expect((await call('POST', '/api/data/v1/rows', { cookie: a, body: { rows } })).body).toMatchObject({ accepted: 0, unchanged: rows.length });
    expect((await call('GET', '/api/data/v1/status', { cookie: a })).body).toEqual(status);

    const acc = rows.find((r) => r.table === 'accounts')!;
    const newer = { ...acc, updatedAt: '2026-09-29T10:00:00.000Z', row: { ...(acc.row as object), name: 'BBVA Nómina', updatedAt: '2026-09-29T10:00:00.000Z' } };
    expect((await call('POST', '/api/data/v1/rows', { cookie: a, body: { rows: [newer] } })).body).toMatchObject({ accepted: 1 });
    expect((await call('POST', '/api/data/v1/rows', { cookie: a, body: { rows: [acc] } })).body).toMatchObject({ keptNewer: 1 });
    // Pull from the last cursor: only what changed.
    const since = Number(status.cursor);
    const delta = (await call('GET', `/api/data/v1/rows?since=${since}`, { cookie: a })).body.rows as AccountRow[];
    expect(delta).toHaveLength(1);
    expect(delta[0]!.row).toMatchObject({ name: 'BBVA Nómina' });
  });

  it('rejects invalid rows as a whole; guests of a shared space have no account data', async () => {
    const { call, admin } = await start();
    const a = await admin();
    const rows = await ledgerRows('OXXO');
    const bad = { ...rows[0]!, row: { ...(rows[0]!.row as object), id: 'otro' } };
    expect((await call('POST', '/api/data/v1/rows', { cookie: a, body: { rows: [rows[1], bad] } })).status).toBe(400);
    expect((await call('GET', '/api/data/v1/status', { cookie: a })).body).toMatchObject({ rows: 0 });
    expect((await call('GET', '/api/data/v1/status')).status).toBe(401);
  });

  it('rows are encrypted at rest and erased with the account data', async () => {
    const { store, call, admin } = await start();
    const a = await admin();
    await call('POST', '/api/data/v1/rows', { cookie: a, body: { rows: await ledgerRows('Farmacia Secreta') } });
    const raw = JSON.stringify((store as unknown as { db: { prepare(s: string): { all(): unknown[] } } }).db.prepare('SELECT body FROM account_rows').all());
    expect(raw).not.toContain('Farmacia Secreta');
    expect(raw).toContain('v1.');
    expect((await call('POST', '/api/auth/v1/erase', { cookie: a, body: { confirm: 'ELIMINAR' } })).body).toMatchObject({ ok: true });
    const again = await admin();
    expect((await call('GET', '/api/data/v1/status', { cookie: again })).body).toMatchObject({ rows: 0 });
  });

  it('verify tells which rows are missing', async () => {
    const { call, admin } = await start();
    const a = await admin();
    const rows = await ledgerRows('OXXO');
    await call('POST', '/api/data/v1/rows', { cookie: a, body: { rows: rows.slice(1) } });
    const keys = rows.map((r) => `${r.table}:${r.id}`);
    expect((await call('POST', '/api/data/v1/verify', { cookie: a, body: { keys } })).body).toEqual({ missing: [keys[0]], missingCount: 1 });
  });
});
