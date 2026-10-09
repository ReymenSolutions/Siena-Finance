import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { rowsFromBackup, researchReportSchema, portfolioReportSchema, conversationContextSchema } from '@siena/domain';
import { createTestEnv } from '@siena/domain/testing';
import { RelayStore } from '../src/store';
import { createRelay } from '../src/app';
import { sealSecret } from '../src/accounts';
import { hashSecret, newSecret } from '../src/security';
import { agentModuleEnabled, researchFromEnv, portfolioFromEnv, thesisFromEnv, scoutFromEnv, monitoringFromEnv, advancedFromEnv, chatFromEnv } from '../src/agent/research-config';
import { developmentMarketFromEnv } from '../src/market-data/fmp-basic';
import { RelayError, agentErrorMessage, relayFailureDetails, relayHttpError } from '../../mobile/src/features/relay-error';

const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach(f => f()));
const AT = '2026-10-09T12:00:00.000Z';
const moduleKeys = ['RESEARCH', 'PORTFOLIO', 'THESIS', 'SCOUT', 'MONITORING', 'CHAT', 'ADVANCED'];
const production = { NODE_ENV: 'production', ...Object.fromEntries(moduleKeys.map(k => [`SIENA_AGENT_${k}_MODE`, 'production'])) };

async function setup(enabled = true, modules = true) {
  const store = new RelayStore(':memory:'); cleanup.push(() => store.close());
  const key = randomBytes(32);
  function device(id: string, spaceId?: string) {
    store.insertUser({ id, email: `${id}@example.com`, name: id, passwordHash: 'unused', role: 'MEMBER', personalSpace: `${id}-space`, at: AT });
    const secret = newSecret('sdk'), deviceId = randomUUID();
    store.insertDevice({ id: deviceId, name: id, secretHash: hashSecret(secret), userId: id, at: AT, ...(spaceId ? { spaceId } : {}) });
    return `Device ${deviceId}.${secret}`;
  }
  const auth = device('alice'), bob = device('bob'), shared = device('guest', 'shared');
  const local = await createTestEnv({ baseCurrency: 'USD', now: AT });
  const broker = await local.services.accounts.createAccount(local.ctx, { name: 'Broker', type: 'BROKERAGE', currency: 'USD', openingBalance: '1000' });
  const other = await local.services.accounts.createAccount(local.ctx, { name: 'Other broker', type: 'BROKERAGE', currency: 'USD', openingBalance: '2000' });
  await local.services.investments.recordBuy(local.ctx, { accountId: broker.id, symbol: 'IONQ', quantity: '1', unitPrice: '100' });
  const asset = (await local.services.finance.snapshot(local.ctx)).assets[0]!;
  const rows = rowsFromBackup(await local.services.backup.createBackup(local.ctx), null);
  store.accountRowsPut('alice', rows.map(r => ({ tbl: r.table, rowId: r.id, updatedAt: r.updatedAt, deleted: r.deleted, body: sealSecret(JSON.stringify(r.row), key) })));
  const research = researchFromEnv(production, store)!;
  const handle = createRelay({ store, secretKey: key, allowHttp: true, agentEnabled: enabled, now: () => new Date(AT), ...(modules ? { research, portfolio: portfolioFromEnv(production, store, research)!, advanced: advancedFromEnv(production, store, research)!, chat: chatFromEnv(production, store, research)! } : {}) });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  cleanup.unshift(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const selection = { workspaceId: local.ctx.workspaceId, accountIds: [broker.id], baseCurrency: 'USD' };
  async function call(path: string, body: unknown, token: string | null = auth) {
    const res = await fetch(`${base}/api/agent/v1${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) }, body: JSON.stringify(body) });
    return { status: res.status, requestId: res.headers.get('x-request-id'), body: await res.json() as Record<string, unknown> };
  }
  return { store, auth, bob, shared, call, selection, other, asset };
}

describe('Agent availability across runtime and HTTP contracts', () => {
  it('requires a matching explicit mode and never promotes FMP Basic to production', () => {
    const store = new RelayStore(':memory:'); cleanup.push(() => store.close());
    for (const name of moduleKeys) {
      const key = `SIENA_AGENT_${name}_MODE`;
      expect(agentModuleEnabled({}, key)).toBe(false);
      expect(agentModuleEnabled({ NODE_ENV: 'production', [key]: 'development' }, key)).toBe(false);
      expect(agentModuleEnabled({ NODE_ENV: 'development', [key]: 'production' }, key)).toBe(false);
      expect(agentModuleEnabled(production, key)).toBe(true);
    }
    const env = { ...production, SIENA_AGENT_MARKET_MODE: 'development', FMP_API_KEY: 'test-only-not-a-live-key' };
    for (const factory of [researchFromEnv, portfolioFromEnv, thesisFromEnv, scoutFromEnv, monitoringFromEnv, advancedFromEnv]) {
      const options = factory(env, store)!;
      expect(options.market).toBeNull(); expect(options.ai.id).toBe('unconfigured'); expect(options.dataOrigin).toBe('LIVE_DATA');
    }
    expect(chatFromEnv(env, store)?.domain.market).toBeNull();
    expect(developmentMarketFromEnv(env, store)).toBeNull();
  });
  it('blank optional Compose reasoning model does not suppress the explicitly configured Agent model', () => {
    const store = new RelayStore(':memory:'); cleanup.push(() => store.close());
    const env = { ...production, SIENA_AGENT_AI_KEY: 'test-only-no-dispatch', SIENA_AGENT_AI_MODEL: 'configured-model', SIENA_AGENT_REASONING_MODEL: '', SIENA_AGENT_FAST_MODEL: '' };
    const advanced = advancedFromEnv(env, store)!, chat = chatFromEnv(env, store)!;
    expect(advanced.model).toBe('configured-model'); expect(advanced.ai.id).not.toBe('unconfigured');
    expect(chat.domain.model).toBe('configured-model'); expect(chat.reasoning.id).not.toBe('unconfigured');
    expect(chat.fast.id).toBe('unconfigured'); // FAST never falls back to reasoning.
  });
  it('serves the exact three opening routes with real local records, no financial fixtures and zero AI', async () => {
    const s = await setup(), cursor = s.store.accountLedgerCursor('alice');
    const research = await s.call('/research/preview', { selection: s.selection, assetId: s.asset.id });
    expect(research.status).toBe(200);
    const report = researchReportSchema.parse(research.body.report);
    expect(report.identity.symbol).toBe('IONQ'); expect(report.identity.originalMarket).toBeNull();
    expect(report.sections.profile.meta.reasons.join(' ')).toContain('Proveedor');
    expect(report.sections.profile.meta.reasons.join(' ')).toContain('mapping');
    expect(report.sections.history.meta.origin).toBe('UNAVAILABLE'); expect(report.sections.technical.data).toBeNull();
    expect(report.aiState).toBe('NOT_REQUESTED'); expect(report.recommendation).toBe('NO_RECOMMENDATION');
    const advanced = await s.call('/advanced/run', { selection: s.selection, operation: 'DASHBOARD' });
    expect(advanced.status).toBe(200);
    const portfolio = portfolioReportSchema.parse(advanced.body.report);
    expect(portfolio.selection.accountIds).toEqual(s.selection.accountIds); expect(portfolio.positions).toHaveLength(1);
    const other = await s.call('/advanced/run', { selection: { ...s.selection, accountIds: [s.other.id] }, operation: 'DASHBOARD' });
    expect(portfolioReportSchema.parse(other.body.report).positions).toHaveLength(0);
    const chat = await s.call('/chat/open', { entry: { source: 'HOME', workspaceId: s.selection.workspaceId, accountIds: s.selection.accountIds }, selection: s.selection });
    expect(chat.status).toBe(200); conversationContextSchema.parse((chat.body.conversation as {context:unknown}).context);
    expect(s.store.accountLedgerCursor('alice')).toBe(cursor);
    expect(s.store.agentRecentRuns('alice')).toHaveLength(0);
  });
  it.each(['/research/preview', '/advanced/run', '/chat/open'])('retains authentication and owner/shared isolation for %s', async path => {
    const s = await setup();
    const body = path.includes('research') ? { selection: s.selection, assetId: s.asset.id } : path.includes('advanced') ? { selection: s.selection, operation: 'DASHBOARD' } : { entry: { source: 'HOME', accountIds: s.selection.accountIds }, selection: s.selection };
    expect((await s.call(path, body, null)).status).toBe(401);
    expect((await s.call(path, body, s.shared)).status).toBe(403);
    expect((await s.call(path, body, s.bob)).status).toBe(404);
  });
  it('distinguishes disabled global/modules from missing routes and can recover after reconfiguration', async () => {
    const off = await setup(false), moduleOff = await setup(true, false);
    const global = await off.call('/chat/open', {});
    expect(global.status).toBe(503); expect(global.body.error).toBe('agent_disabled');
    expect(global.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(off.store.logs.query({ requestId: global.requestId! }).some(log => log.category === 'AI_AGENT' && log.status === 503)).toBe(true);
    expect((await off.call('/chat/open', {}, null)).status).toBe(401);
    for (const path of ['/chat/open', '/advanced/run', '/research/preview']) {
      const disabled = await moduleOff.call(path, {});
      expect(disabled.status).toBe(503); expect(disabled.body.error).toBe('agent_module_disabled');
    }
    const on = await setup();
    expect((await on.call('/unknown', {})).status).toBe(404);
    expect((await on.call('/research/preview', { selection: on.selection, assetId: on.asset.id })).status).toBe(200);
  });
});

describe('Spanish Agent availability errors', () => {
  it.each([null, undefined, '<h1>404</h1>', [], { message: { unsafe: true } }])('handles non-JSON and malformed HTTP error bodies: %j', body => {
    const error = relayHttpError(404, body);
    expect(error).toBeInstanceOf(RelayError); expect(error.status).toBe(404);
    expect(agentErrorMessage(error)).toContain('proxy'); expect(agentErrorMessage(error)).not.toContain('404');
  });
  it('preserves the server availability code and legacy status identity', () => {
    const id = randomUUID(), error = relayHttpError(503, { error: 'agent_module_disabled', message: 'Internal details' }, id);
    expect(error.code).toBe('agent_module_disabled'); expect(error.status).toBe(503);
    expect(error.requestId).toBe(id);
    expect(relayFailureDetails('https://host/api/agent/v1/chat/open', error.status, error.code, error.requestId).requestId).toBe(id);
    expect(relayHttpError(404, null, 'unsafe\nsecret').requestId).toBeUndefined();
    expect(agentErrorMessage(error)).toContain('deshabilitada'); expect(agentErrorMessage(error)).not.toContain('Internal');
  });
  it.each([
    [0, 'offline', 'conexión'], [0, 'timeout', 'demasiado'], [0, 'cancelled', 'cancelada'],
    [401, 'device_not_connected', 'Conecta'], [401, 'unauthorized', 'sesión'], [403, 'forbidden', 'permiso'],
    [404, undefined, 'proxy'], [404, 'not_found', 'recurso'], [503, 'agent_disabled', 'deshabilitado'],
    [503, 'agent_module_disabled', 'deshabilitada'], [503, undefined, 'temporalmente'],
    [502, undefined, 'temporalmente'], [429, 'rate_limited', 'límite'], [409, 'conflict', 'contexto'], [400, 'invalid', 'validar'],
  ])('classifies %s/%s without exposing a raw HTTP message', (status, code, text) => {
    const error = new RelayError(status as number, 'Error 404 secret response', code as string | undefined);
    expect(agentErrorMessage(error)).toContain(text); expect(agentErrorMessage(error)).not.toContain('404');
    expect(agentErrorMessage(error)).not.toContain('secret');
  });
  it('logs status/code without URL secrets, query, financial identifiers or error body', () => {
    expect(relayFailureDetails('https://private-host/api/agent/v1/research/asset-id?key=secret', 404, 'not_found')).toEqual({ service: 'agent', route: 'research/resource', status: 404, code: 'not_found' });
    expect(relayFailureDetails('https://host/api/agent/v1/chat/open', 500, 'unsafe\nbody')).toEqual({ service: 'agent', route: 'chat/open', status: 500, code: 'unknown' });
  });
});
