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
    expect((await call('GET', '/api/sync/v1/vault', phone)).body).toEqual({ latest: null });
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
    expect(JSON.stringify(store.vaultVersion(1))).not.toContain('Juan');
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
