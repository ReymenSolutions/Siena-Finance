import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { deriveVaultKey, openVault, sealVault } from '@siena/domain';
import { createRelay } from '../src/app';
import { RelayStore } from '../src/store';

const PAIRING = 'codigo-de-emparejamiento-123';
const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((c) => c()));

async function start() {
  const store = new RelayStore(':memory:');
  const handle = createRelay({ store, pairingCode: PAIRING });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  closers.push(() => (server.close(), store.close()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, auth?: string, body?: unknown) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: { 'x-forwarded-proto': 'https', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(auth ? { authorization: auth } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const pair = async (name: string) => {
    const res = await fetch(`${origin}/api/shortcuts/v1/devices`, { method: 'POST', headers: { 'x-forwarded-proto': 'https', 'x-siena-pairing-code': PAIRING, 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
    const d = (await res.json()) as { deviceId: string; deviceSecret: string };
    return `Device ${d.deviceId}.${d.deviceSecret}`;
  };
  return { call, pair, store };
}

describe('encrypted sync vault', () => {
  it('stores opaque envelopes with optimistic versions; two phones never overwrite each other', async () => {
    const { call, pair, store } = await start();
    const phone = await pair('iPhone');
    const ipad = await pair('iPad');
    const k = await deriveVaultKey('frase secreta larga de prueba', undefined, 100_000);
    const env1 = sealVault(k, '{"ledger":"v1 Juan me debe 1500"}');
    expect((await call('GET', '/api/sync/v1/vault', phone)).body).toEqual({ latest: null, role: 'OWNER' });
    expect((await call('PUT', '/api/sync/v1/vault', phone, { baseVersion: null, envelope: env1 })).body).toEqual({ ok: true, version: 1 });
    // The iPad still thinks there is nothing: conflict, must merge first.
    const stale = await call('PUT', '/api/sync/v1/vault', ipad, { baseVersion: null, envelope: sealVault(k, '{"ledger":"ipad"}') });
    expect(stale.status).toBe(409);
    expect(stale.body.latest).toBe(1);
    const got = await call('GET', '/api/sync/v1/vault?data=1', ipad);
    expect(got.body.latest).toMatchObject({ version: 1, deviceName: 'iPhone' });
    expect(openVault(k, got.body.envelope as never)).toContain('Juan');
    expect((await call('PUT', '/api/sync/v1/vault', ipad, { baseVersion: 1, envelope: sealVault(k, '{"ledger":"merged"}') })).body).toEqual({ ok: true, version: 2 });
    expect(((await call('GET', '/api/sync/v1/vault/history', phone)).body.versions as unknown[]).length).toBe(2);
    const v1 = await call('GET', '/api/sync/v1/vault/history/1', phone);
    expect(openVault(k, v1.body.envelope as never)).toContain('v1');
    // The server only ever has ciphertext.
    expect(JSON.stringify(store.vaultVersion('', 1))).not.toContain('Juan');
  });

  it('rejects unauthenticated calls and malformed envelopes', async () => {
    const { call, pair } = await start();
    const phone = await pair('iPhone');
    expect((await call('GET', '/api/sync/v1/vault')).status).toBe(401);
    expect((await call('PUT', '/api/sync/v1/vault', phone, { baseVersion: null, envelope: { v: 1, data: 'plaintext!' } })).status).toBe(400);
    expect((await call('GET', '/api/sync/v1/vault/history/99', phone)).status).toBe(404);
  });

  it('keeps only the last 10 versions', async () => {
    const { call, pair } = await start();
    const phone = await pair('iPhone');
    const k = await deriveVaultKey('frase secreta larga de prueba', undefined, 100_000);
    for (let i = 0; i < 12; i++) await call('PUT', '/api/sync/v1/vault', phone, { baseVersion: i === 0 ? null : i, envelope: sealVault(k, `v${i}`) });
    const versions = (await call('GET', '/api/sync/v1/vault/history', phone)).body.versions as { version: number }[];
    expect(versions.map((v) => v.version)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
  });
});

describe('shared spaces', () => {
  it('an invitation lets another person join only that space, once', async () => {
    const { call, pair } = await start();
    const mine = await pair('iPhone');
    const created = await call('POST', '/api/sync/v1/spaces', mine);
    expect(created.status).toBe(201);
    const spaceId = created.body.spaceId as string;
    const base = `/api/sync/v1/spaces/${spaceId}`;
    const invite = await call('POST', `${base}/invites`, mine);
    const code = invite.body.code as string;
    expect(code).toMatch(/^inv_/);

    // No pairing code: the invitation is the credential.
    const joined = await call('POST', '/api/sync/v1/join', undefined, { code, name: 'Ana' });
    expect(joined.status).toBe(201);
    expect(joined.body.spaceId).toBe(spaceId);
    const ana = `Device ${joined.body.deviceId as string}.${joined.body.deviceSecret as string}`;
    // Single use.
    expect((await call('POST', '/api/sync/v1/join', undefined, { code, name: 'Otro' })).status).toBe(401);

    const k = await deriveVaultKey('secreto-del-espacio-aleatorio', undefined, 100_000);
    expect((await call('PUT', `${base}/vault`, mine, { baseVersion: null, envelope: sealVault(k, 'casa v1') })).body).toEqual({ ok: true, version: 1 });
    const got = await call('GET', `${base}/vault?data=1`, ana);
    expect(openVault(k, got.body.envelope as never)).toBe('casa v1');
    expect((await call('PUT', `${base}/vault`, ana, { baseVersion: 1, envelope: sealVault(k, 'casa v2') })).body).toEqual({ ok: true, version: 2 });

    // Separate from the personal space, which Ana cannot reach; nor AI, market or Shortcuts.
    expect((await call('GET', '/api/sync/v1/vault', mine)).body).toEqual({ latest: null, role: 'OWNER' });
    expect((await call('GET', '/api/sync/v1/vault', ana)).status).toBe(403);
    expect((await call('GET', '/api/shortcuts/v1/inbox', ana)).status).toBe(403);
    expect((await call('POST', '/api/sync/v1/spaces', ana)).status).toBe(403);

    const members = (await call('GET', `${base}/members`, ana)).body.members as { name: string; creator: boolean; you: boolean }[];
    expect(members.map((m) => [m.name, m.creator, m.you])).toEqual([['iPhone', true, false], ['Ana', false, true]]);
    expect((members as unknown as { role: string }[]).map((m) => m.role)).toEqual(['OWNER', 'EDITOR']);

    // Removing Ana revokes her device.
    const anaId = (joined.body.deviceId as string);
    expect((await call('DELETE', `${base}/members/${anaId}`, mine)).status).toBe(200);
    expect((await call('GET', `${base}/vault`, ana)).status).toBe(401);
  });

  it('read-only members download but the server refuses their uploads', async () => {
    const { call, pair } = await start();
    const mine = await pair('iPhone');
    const spaceId = (await call('POST', '/api/sync/v1/spaces', mine)).body.spaceId as string;
    const base = `/api/sync/v1/spaces/${spaceId}`;
    const k = await deriveVaultKey('secreto-del-espacio-aleatorio', undefined, 100_000);
    await call('PUT', `${base}/vault`, mine, { baseVersion: null, envelope: sealVault(k, 'v1') });
    const code = (await call('POST', `${base}/invites`, mine, { role: 'VIEWER' })).body.code as string;
    const joined = await call('POST', '/api/sync/v1/join', undefined, { code, name: 'Mamá' });
    expect(joined.body.role).toBe('VIEWER');
    const viewer = `Device ${joined.body.deviceId as string}.${joined.body.deviceSecret as string}`;
    const got = await call('GET', `${base}/vault?data=1`, viewer);
    expect(got.body.role).toBe('VIEWER');
    expect((await call('PUT', `${base}/vault`, viewer, { baseVersion: 1, envelope: sealVault(k, 'hack') })).status).toBe(403);
    // Nor can they invite others or change roles.
    expect((await call('POST', `${base}/invites`, viewer)).status).toBe(403);
    expect((await call('PATCH', `${base}/members/${joined.body.deviceId as string}`, viewer, { role: 'EDITOR' })).status).toBe(403);
    // The creator can promote them.
    expect((await call('PATCH', `${base}/members/${joined.body.deviceId as string}`, mine, { role: 'EDITOR' })).status).toBe(200);
    expect((await call('PUT', `${base}/vault`, viewer, { baseVersion: 1, envelope: sealVault(k, 'v2') })).body).toEqual({ ok: true, version: 2 });
  });

  it('outsiders and expired or unknown invitations get nothing', async () => {
    const { call, pair } = await start();
    const mine = await pair('iPhone');
    const other = await pair('Laptop');
    const spaceId = (await call('POST', '/api/sync/v1/spaces', mine)).body.spaceId as string;
    expect((await call('GET', `/api/sync/v1/spaces/${spaceId}/vault`, other)).status).toBe(404);
    expect((await call('POST', `/api/sync/v1/spaces/${spaceId}/invites`, other)).status).toBe(404);
    expect((await call('POST', '/api/sync/v1/join', undefined, { code: `inv_${'A'.repeat(43)}`, name: 'X' })).status).toBe(401);
    expect((await call('POST', '/api/sync/v1/join', undefined, { code: 'nope', name: 'X' })).status).toBe(401);
  });
});

describe('relay database migration', () => {
  it('moves the pre-spaces vault into the personal space', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const { mkdtempSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const file = join(mkdtempSync(join(tmpdir(), 'relay-')), 'relay.db');
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE devices (id TEXT PRIMARY KEY, name TEXT NOT NULL, secret_hash TEXT NOT NULL, push_token TEXT, created_at TEXT NOT NULL, last_seen_at TEXT, revoked_at TEXT);
      CREATE TABLE vault (version INTEGER PRIMARY KEY, device_id TEXT NOT NULL, device_name TEXT NOT NULL, size INTEGER NOT NULL, envelope TEXT NOT NULL, created_at TEXT NOT NULL);
      INSERT INTO devices VALUES ('d1', 'iPhone', 'h', NULL, '2026-09-01', NULL, NULL);
      INSERT INTO vault VALUES (3, 'd1', 'iPhone', 2, '{}', '2026-09-01');`);
    old.close();
    const store = new RelayStore(file);
    expect(store.vaultLatest('')?.version).toBe(3);
    expect(store.device('d1')?.space_id).toBeNull();
    store.close();
  });
});
