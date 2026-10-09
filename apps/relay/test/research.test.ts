import { setAiPaused } from '../src/ai-quota';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentProviderError, rowsFromBackup, UnconfiguredAgentAIProvider, researchReportSchema, versionedAgentRunSchema } from '@siena/domain';
import type { AgentAIProvider, ResearchReport, ResearchAIOutput } from '@siena/domain';
import { createTestEnv } from '@siena/domain/testing';
import { RelayStore } from '../src/store';
import { sealSecret, openSecret } from '../src/accounts';
import { AgentEvidenceRepository } from '../src/agent/repository';
import { SienaAgentOrchestrator } from '../src/agent/research-orchestrator';
import type { ResearchOptions } from '../src/agent/research-orchestrator';
import { buildResearchContext } from '../src/agent/context-builder';
import { FmpBasicDevelopmentProvider } from '../src/market-data/fmp-basic';
import { createRelay } from '../src/app';
import { researchFromEnv } from '../src/agent/research-config';
import { hashSecret, newSecret } from '../src/security';
const AT = '2026-10-07T12:00:00.000Z';
const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach((f) => f()));
const aiOutput: ResearchAIOutput = { summary: 'Identidad registrada; faltan evidencias.', positives: [], risks: ['Faltan datos'], technicalAssessment: null, fundamentalAssessment: null, valuationAssessment: null, catalysts: [], bullCase: null, baseCase: null, bearCase: null, thesisImpact: null, recommendation: 'NO_RECOMMENDATION', recommendationReason: 'Datos insuficientes', missingCriticalData: [], dataQualityState: 'PARTIAL', evidenceRefs: ['identity'] };
function mockAI(raw: unknown = aiOutput): AgentAIProvider {
  return { id: 'test-ai', generateStructured: vi.fn(async (request) => ({ output: request.outputSchema.parse(raw), usage: { provider: 'test-ai', model: 'fixture', inputTokens: 100, outputTokens: 50, cachedTokens: 0, estimatedCostUsd: null, latencyMs: 1 } })) };
}
async function setup(params: { ai?: AgentAIProvider; origin?: ResearchOptions['dataOrigin']; key?: boolean; fail?: boolean; enabled?: boolean; research?: boolean } = {}) {
  const store = new RelayStore(':memory:'); cleanup.push(() => store.close());
  const key = randomBytes(32); const cipher = { seal: (s: string) => sealSecret(s, key), open: (s: string) => openSecret(s, key) };
  const owner = (id: string, spaceId?: string) => {
    store.insertUser({ id, email: `${id}@example.com`, name: id, passwordHash: 'unused', role: 'MEMBER', personalSpace: `${id}-space`, at: AT });
    const secret = newSecret('sdk'); const deviceId = randomUUID(); store.insertDevice({ id: deviceId, name: id, secretHash: hashSecret(secret), userId: id, at: AT, ...(spaceId ? { spaceId } : {}) }); return `Device ${deviceId}.${secret}`;
  };
  const auth = owner('alice'), bob = owner('bob'), shared = owner('guest', 'shared');
  const e = await createTestEnv({ baseCurrency: 'USD' });
  const broker = await e.services.accounts.createAccount(e.ctx, { name: 'Broker', type: 'BROKERAGE', currency: 'USD', openingBalance: '1000' });
  await e.services.investments.recordBuy(e.ctx, { accountId: broker.id, symbol: 'NBIS', quantity: '1', unitPrice: '100' });
  const asset = (await e.services.finance.snapshot(e.ctx)).assets[0]!;
  await e.services.investments.upsertAsset(e.ctx, { symbol: asset.symbol, name: asset.name, currency: 'USD', exchange: 'NASDAQ', identity: { originalMarket: 'NASDAQ', originalTicker: 'NBIS', underlyingCurrency: 'USD', isin: null, providerMappings: [{ provider: 'fmp-basic-development', symbol: 'NBIS', representation: 'ORIGINAL', market: 'NASDAQ', currency: 'USD', verifiedAt: AT, evidence: 'Explicit test mapping' }], holdings: [] } });
  const strategy = await e.services.investmentIntelligence.saveStrategy(e.ctx, { assetId: asset.id, accountId: broker.id, strategy: 'LONG_TERM', timeHorizon: { value: 3, unit: 'YEARS' }, targetReturn: null, maxPositionSizeBps: 500, riskLevel: 'MODERATE' });
  await e.services.investmentIntelligence.saveThesis(e.ctx, { strategyId: strategy.id, entryPrice: null, initialPositionSizeMinor: null, currency: 'USD', investmentReasons: ['Existing user thesis'], bullCase: '', baseCase: '', bearCase: '', risks: [], invalidationConditions: [], targetPrices: [], reviewEvents: [], notes: null, status: 'THESIS_UNCHANGED' });
  const rows = rowsFromBackup(await e.services.backup.createBackup(e.ctx), null);
  store.accountRowsPut('alice', rows.map((r) => ({ tbl: r.table, rowId: r.id, updatedAt: r.updatedAt, deleted: r.deleted, body: cipher.seal(JSON.stringify(r.row)) })));
  const fetcher = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/profile') ? [{ symbol: 'NBIS', companyName: 'Nebius', currency: 'USD', exchange: 'NASDAQ', isin: null }] : [{ symbol: 'NBIS', date: '2026-10-06', price: 100, volume: 2000 }]), { status: params.fail ? 429 : 200 }));
  const market = new FmpBasicDevelopmentProvider({ key: params.key === false ? '' : 'test-key', reserve: (scope, limit, at) => store.reserveMarketCall(scope, limit, at), now: () => Date.parse(AT), fetcher });
  const ai = params.ai ?? new UnconfiguredAgentAIProvider();
  const options: ResearchOptions = { market, ai, model: ai.id === 'unconfigured' ? null : 'fixture', dataOrigin: params.origin ?? 'LIVE_DATA' };
  const selection = { workspaceId: e.ctx.workspaceId, accountIds: [broker.id], baseCurrency: 'USD' };
  const agent = new SienaAgentOrchestrator(store, 'alice', cipher, options, () => new Date(AT));
  const repo = new AgentEvidenceRepository(store, 'alice', cipher);
  const handle = createRelay({ store, secretKey: key, allowHttp: true, agentEnabled: params.enabled ?? true, ...(params.research === false ? {} : { research: options }), now: () => new Date(AT) });
  const server = createServer((req, res) => void handle(req, res)); await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)); cleanup.unshift(() => { server.close(); server.closeAllConnections(); });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (action: string, token = auth, body: unknown = { selection, assetId: asset.id }) => {
    const res = await fetch(`${origin}/api/agent/v1/research/${action}`, { method: 'POST', headers: { authorization: token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() as { report?: ResearchReport; reports?: ResearchReport[] } };
  };
  return { agent, repo, store, cipher, selection, assetId: asset.id, fetcher, ai, options, call, auth, bob, shared };
}
describe('Research evaluation', () => {
  it('evaluation factory is opt-in and refuses production regardless of configured keys', () => {
    const store = new RelayStore(':memory:'); cleanup.push(() => store.close());
    expect(researchFromEnv({}, store)).toBeNull();
    expect(researchFromEnv({ NODE_ENV: 'production', SIENA_AGENT_RESEARCH_MODE: 'development', SIENA_AGENT_MARKET_MODE: 'development', FMP_API_KEY: 'test-key' }, store)).toBeNull();
  });
  it('development factory works without keys and never installs a mock runtime provider', () => {
    const store = new RelayStore(':memory:'); cleanup.push(() => store.close());
    const config = researchFromEnv({ NODE_ENV: 'development', SIENA_AGENT_RESEARCH_MODE: 'development', SIENA_AGENT_MARKET_MODE: 'development' }, store)!;
    expect(config.ai.id).toBe('unconfigured'); expect(config.market?.capabilities.size).toBe(0); expect(config.dataOrigin).toBe('LIVE_DATA');
  });
  it('opens with zero AI tokens; preserves local strategy/thesis and unavailable technical/fundamental sections', async () => {
    const ai = mockAI(); const s = await setup({ ai }); const report = await s.agent.research(s.selection, s.assetId, false);
    expect(ai.generateStructured).not.toHaveBeenCalled(); expect(report.aiState).toBe('NOT_REQUESTED');
    expect(report.sections.strategy.data?.[0]?.strategy).toBe('LONG_TERM'); expect(report.sections.thesis.data?.[0]?.investmentReasons).toEqual(['Existing user thesis']);
    expect(report.sections.technical.meta.state).toBe('UNAVAILABLE'); expect(report.sections.fundamentals.meta.state).toBe('UNAVAILABLE'); expect(report.recommendation).toBe('NO_RECOMMENDATION');
    expect(report.sections.history.data?.adjustment).toBe('UNKNOWN'); expect(report.sections.profile.meta.origin).toBe('LIVE_DATA');
  });
  it('distinguishes cache from new live retrieval without spending repeated market calls', async () => {
    const s = await setup(); await s.agent.research(s.selection, s.assetId, false); const second = await s.agent.research(s.selection, s.assetId, false);
    expect(s.fetcher).toHaveBeenCalledTimes(2); expect(second.sections.history.meta.origin).toBe('CACHED_LIVE_DATA'); expect(second.sections.profile.meta.origin).toBe('CACHED_LIVE_DATA');
  });
  it('no key keeps useful local data and never claims live validation', async () => {
    const s = await setup({ key: false }); const r = await s.agent.research(s.selection, s.assetId, true);
    expect(s.fetcher).not.toHaveBeenCalled(); expect(r.sections.profile.meta.origin).toBe('UNAVAILABLE'); expect(r.aiState).toBe('UNAVAILABLE'); expect(r.sections.thesis.data).not.toBeNull();
    expect(s.repo.listResearch(s.assetId, s.selection)).toHaveLength(1);
  });
  it('labels fixture market evidence and blocks it from visible AI reasoning', async () => {
    const ai = mockAI(); const s = await setup({ ai, origin: 'MOCK_TEST_DATA' }); const r = await s.agent.research(s.selection, s.assetId, true);
    expect(r.sections.profile.meta.origin).toBe('MOCK_TEST_DATA'); expect(r.aiState).toBe('UNAVAILABLE'); expect(ai.generateStructured).not.toHaveBeenCalled(); expect(r.recommendation).toBe('NO_RECOMMENDATION');
  });
  it('explicit reasoning persists encrypted additive evidence without changing ledger or proposals', async () => {
    const ai = mockAI({ ...aiOutput, recommendation: 'FAVORABLE' }); const s = await setup({ ai }); const before = s.store.accountRowsSince('alice', 0, 1000);
    const r = await s.agent.research(s.selection, s.assetId, true);
    expect(ai.generateStructured).toHaveBeenCalledTimes(1); expect(r.aiState).toBe('READY'); expect(r.recommendation).toBe('NO_RECOMMENDATION'); expect(r.ai?.missingCriticalData).toContain('fundamentals: sufficient compatible fresh real data');
    const stored = s.store.agentRun('alice', r.id)!; expect(stored.body).not.toContain('Existing user thesis');
    const run = versionedAgentRunSchema.parse(JSON.parse(s.cipher.open(stored.body))); expect('schemaVersion' in run).toBe(true);
    expect(s.store.accountRowsSince('alice', 0, 1000)).toEqual(before); expect(s.repo.listProposals()).toEqual([]);
    const context = buildResearchContext(r); expect(context).not.toContain('maxPositionSizeBps'); expect(context).not.toContain('openingBalance');
  });
  it.each([{ ...aiOutput, confidence: 85 }, { ...aiOutput, summary: 'Precio objetivo 99999' }, { ...aiOutput, evidenceRefs: ['technical'] }, { ...aiOutput, technicalAssessment: 'Tendencia favorable' }])('rejects unsupported output, records sanitized failure and no recommendation', async (raw) => {
    const s = await setup({ ai: mockAI(raw) }); const r = await s.agent.research(s.selection, s.assetId, true);
    expect(r.aiState).toBe('ERROR'); expect(r.ai).toBeNull(); expect(r.recommendation).toBe('NO_RECOMMENDATION'); expect(s.repo.listResearch(s.assetId, s.selection)).toHaveLength(1);
  });
  it('reuses identical successful reasoning for the same owner/model and audits zero new tokens', async () => {
    const ai = mockAI(); const s = await setup({ ai }); await s.agent.research(s.selection, s.assetId, true);
    const later = new SienaAgentOrchestrator(s.store, 'alice', s.cipher, s.options, () => new Date(Date.parse(AT) + 60000));
    const r = await later.research(s.selection, s.assetId, true);
    expect(ai.generateStructured).toHaveBeenCalledTimes(1); expect(r.aiOrigin).toBe('CACHED_LIVE_DATA');
    const run = JSON.parse(s.cipher.open(s.store.agentRun('alice', r.id)!.body)); expect(run.inputTokens).toBe(0); expect(run.outputTokens).toBe(0);
  });
  it('typed AI/provider failures preserve deterministic data and never expose keys', async () => {
    const ai: AgentAIProvider = { id: 'test-ai', generateStructured: vi.fn(() => Promise.reject(new AgentProviderError('RATE_LIMITED', 'test-ai'))) };
    const s = await setup({ ai, fail: true }); const r = await s.agent.research(s.selection, s.assetId, true);
    expect(r.aiReason).toBe('RATE_LIMITED'); expect(r.sections.history.meta.origin).toBe('UNAVAILABLE'); expect(JSON.stringify(r)).not.toContain('test-key');
  });
  it.each(['opt-out','blocked','paused'])('Research respects common AI control %s while preview remains available', async reason => {
    const ai=mockAI(),s=await setup({ai});
    if(reason==='opt-out')s.store.updateUser('alice',{aiCloud:false});
    if(reason==='blocked')s.store.updateUser('alice',{aiBlocked:true});
    if(reason==='paused')setAiPaused(s.store,true,AT);
    expect((await s.call('preview')).status).toBe(200);
    const analyzed=await s.call('analyze');expect(analyzed.status).toBe(200);expect(analyzed.body.report?.aiState).toBe('UNAVAILABLE');expect(ai.generateStructured).not.toHaveBeenCalled();
  });
  it('authorization fails before any market or AI call for foreign owner/workspace/account', async () => {
    const s = await setup({ ai: mockAI() });
    const foreign = new SienaAgentOrchestrator(s.store, 'bob', s.cipher, s.options);
    await expect(foreign.research(s.selection, s.assetId, true)).rejects.toThrow();
    await expect(foreign.research({ ...s.selection, workspaceId: 'wrong' }, s.assetId, true)).rejects.toThrow();
    await expect(s.agent.research({ ...s.selection, accountIds: ['missing'] }, s.assetId, true)).rejects.toThrow();
    expect(s.fetcher).not.toHaveBeenCalled(); expect(s.ai.generateStructured).not.toHaveBeenCalled();
  });
  it('personal rows synced by another device (another workspaceId) stay in the owner scope', async () => {
    // Before Siena Agent each device synced with its own local workspaceId: those rows are still the owner's data.
    const s = await setup(); const otherDevice = { ...s.selection, workspaceId: 'space-of-another-device' };
    const report = await s.agent.research(otherDevice, s.assetId, false);
    expect(report.sections.strategy.data?.[0]?.strategy).toBe('LONG_TERM'); expect(report.sections.thesis.data?.[0]?.investmentReasons).toEqual(['Existing user thesis']);
    // Ownership and the selected accounts are still enforced.
    await expect(new SienaAgentOrchestrator(s.store, 'bob', s.cipher, s.options).research(otherDevice, s.assetId, false)).rejects.toThrow();
    await expect(s.agent.research({ ...otherDevice, accountIds: ['missing'] }, s.assetId, false)).rejects.toThrow();
  });
  it('HTTP preview/analyze/history are personal, strict and owner isolated', async () => {
    const s = await setup(); expect((await s.call('preview')).status).toBe(200); expect((await s.call('analyze')).status).toBe(200); expect((await s.call('history')).body.reports).toHaveLength(1);
    expect((await s.call('preview', s.bob)).status).toBe(404); expect((await s.call('preview', s.shared)).status).toBe(403);
    expect((await s.call('analyze', s.auth, { selection: s.selection, assetId: s.assetId, userId: 'bob' })).status).toBe(400);
    expect(new AgentEvidenceRepository(s.store, 'bob', s.cipher).listProposals()).toEqual([]);
  });
  it('Research stays disabled without explicit evaluation mode', async () => {
    const s = await setup({ research: false }); expect((await s.call('preview')).status).toBe(404);
    const off = await setup({ enabled: false }); expect((await off.call('analyze')).status).toBe(404);
  });
  it('immutable evidence cannot acquire a fake price/portfolio snapshot', async () => {
    const s = await setup(); const r = await s.agent.research(s.selection, s.assetId, true);
    const raw = JSON.parse(s.cipher.open(s.store.agentRun('alice', r.id)!.body));
    expect(raw.inputSnapshot.price).toBeUndefined(); expect(raw.inputSnapshot.quantity).toBeUndefined();
    expect(() => s.repo.insertResearchRun({ ...raw, userId: 'bob' })).toThrow();
    expect(() => s.repo.insertResearchRun({ ...raw, latencyMs: 999 })).toThrow();
    expect(researchReportSchema.safeParse({ ...r, confidence: 80 }).success).toBe(false);
  });
});
