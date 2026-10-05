import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AiEngine } from '../src/ai';
import { describeAiFailure } from '../src/ai';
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

const api = (status: number, message: string) => Anthropic.APIError.generate(status, { type: 'error', error: { type: 'x', message } }, message, new Headers());
const engine = (ping?: () => Promise<void>): AiEngine => ({
  modelId: 'claude-sonnet-5-5',
  ...(ping ? { ping } : {}),
  parse: async () => ({ entries: [], unparsed: [] }),
  receipt: async () => ({ entry: null, items: [] }),
  ask: async () => ({ answer: 'ok' }),
  statement: async () => ({ isStatement: false, rows: [] }),
});

async function start(ai?: AiEngine) {
  const store = new RelayStore(':memory:');
  const handle = createRelay({ store, now: () => new Date('2026-10-05T18:00:00.000Z'), webPasswordHash: ADMIN_HASH, adminLogin: 'reynol@example.com', publicOrigin: ORIGIN, secretKey: randomBytes(32), ...(ai ? { ai } : {}) });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  closers.push(() => (server.close(), store.close()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, init: { cookie?: string; body?: unknown } = {}) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: { 'x-forwarded-proto': 'https', 'x-real-ip': '203.0.113.7', 'x-siena-request': '1', 'sec-fetch-site': 'same-origin', origin: ORIGIN, ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const text = await res.text();
    const setCookie = res.headers.get('set-cookie');
    return { status: res.status, body: (text ? JSON.parse(text) : {}) as Record<string, unknown>, cookie: setCookie ? setCookie.split(';')[0]! : null };
  };
  const admin = async () => (await call('POST', '/api/auth/v1/login', { body: { email: 'reynol@example.com', password: ADMIN_PW } })).cookie!;
  return { call, admin, store };
}

describe('describeAiFailure', () => {
  it('says what to fix, in words, for each way Anthropic can refuse', () => {
    const m = 'claude-opus-5';
    expect(describeAiFailure(api(401, 'invalid x-api-key'), m)).toMatchObject({ reason: 'invalid_key' });
    expect(describeAiFailure(api(403, 'forbidden'), m)).toMatchObject({ reason: 'forbidden' });
    expect(describeAiFailure(api(404, 'model: nope'), m)).toMatchObject({ reason: 'model' });
    expect(describeAiFailure(api(404, 'model: nope'), m).message).toContain('claude-opus-5');
    expect(describeAiFailure(api(400, 'Your credit balance is too low to access the Anthropic API.'), m)).toMatchObject({ reason: 'no_credit' });
    expect(describeAiFailure(api(400, 'max_tokens: bad'), m)).toMatchObject({ reason: 'bad_request' });
    expect(describeAiFailure(api(429, 'rate'), m)).toMatchObject({ reason: 'rate_limit' });
    expect(describeAiFailure(api(529, 'overloaded'), m)).toMatchObject({ reason: 'anthropic_down' });
    expect(describeAiFailure(new Anthropic.APIConnectionError({ message: 'getaddrinfo ENOTFOUND' }), m)).toMatchObject({ reason: 'network' });
    expect(describeAiFailure(new Error('algo raro'), m)).toMatchObject({ reason: 'unknown' });
  });

  it('never repeats a key that ended up in an error message', () => {
    const failure = describeAiFailure(api(401, 'invalid x-api-key sk-ant-api03-SECRET'), 'm');
    expect(JSON.stringify(failure)).not.toContain('sk-ant');
  });
});

describe('«Probar la IA»', () => {
  it('works for administrators only, and answers with the model when all is well', async () => {
    const t = await start(engine(async () => undefined));
    expect((await t.call('POST', '/api/auth/v1/settings/ai-test')).status).toBe(401);
    const r = await t.call('POST', '/api/auth/v1/settings/ai-test', { cookie: await t.admin() });
    expect(r.body).toMatchObject({ ok: true, model: 'claude-sonnet-5-5' });
  });

  it('explains the failure instead of a bare error', async () => {
    const bad = await start(engine(async () => Promise.reject(api(400, 'Your credit balance is too low to access the Anthropic API.'))));
    expect((await bad.call('POST', '/api/auth/v1/settings/ai-test', { cookie: await bad.admin() })).body).toMatchObject({ ok: false, reason: 'no_credit' });
    const none = await start();
    expect((await none.call('POST', '/api/auth/v1/settings/ai-test', { cookie: await none.admin() })).body).toMatchObject({ ok: false, reason: 'no_key' });
  });

  it('the server status says whether the AI is configured and which model it asks', async () => {
    const on = await start(engine());
    expect((await on.call('GET', '/api/auth/v1/server-status', { cookie: await on.admin() })).body).toMatchObject({ ai: { configured: true, model: 'claude-sonnet-5-5' } });
    const off = await start();
    expect((await off.call('GET', '/api/auth/v1/server-status', { cookie: await off.admin() })).body).toMatchObject({ ai: { configured: false, model: null } });
  });
});

describe('workspace-scoped keys', () => {
  it('explains the missing workspace instead of dumping the raw error', () => {
    const err = Anthropic.APIError.generate(400, { type: 'error', error: { type: 'invalid_request_error', message: 'This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header' } }, undefined, new Headers());
    const out = describeAiFailure(err, 'claude-sonnet-5-5');
    expect(out.reason).toBe('workspace');
    expect(out.message).toContain('ANTHROPIC_WORKSPACE_ID');
  });
});

describe('estadísticas de la IA del mes', () => {
  it('sums the tokens really spent and estimates the cost, for administrators only', async () => {
    const t = await start(engine());
    expect((await t.call('GET', '/api/auth/v1/settings/ai-stats')).status).toBe(401);
    const cookie = await t.admin();
    expect((await t.call('GET', '/api/auth/v1/settings/ai-stats', { cookie })).body).toMatchObject({ month: '2026-10', uses: 0, calls: 0, estimatedUsd: null });
    t.store.addAiTokens('2026-10', 'claude-sonnet-5-5', 1_000_000, 100_000);
    t.store.addAiTokens('2026-10', 'claude-sonnet-5-5', 500_000, 0);
    const r = (await t.call('GET', '/api/auth/v1/settings/ai-stats', { cookie })).body;
    expect(r).toMatchObject({ calls: 2, inputTokens: 1_500_000, outputTokens: 100_000 });
    expect(r.estimatedUsd).toBeCloseTo(1.5 * 2 + 0.1 * 10, 6);
    t.store.addAiTokens('2026-10', 'un-modelo-nuevo', 10, 10);
    expect((await t.call('GET', '/api/auth/v1/settings/ai-stats', { cookie })).body.estimatedUsd).toBeNull();
  });
});
