import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { rowsFromBackup, type AgentRun, type InvestmentProposal } from '@siena/domain';
import { createTestEnv } from '@siena/domain/testing';
import { RelayStore } from '../src/store';
import { AgentEvidenceRepository } from '../src/agent/repository';
import { sealSecret, openSecret } from '../src/accounts';
import { hashSecret, newSecret } from '../src/security';
import { createRelay } from '../src/app';

const AT = '2026-10-07T12:00:00.000Z';
const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((close) => close()));
async function setup(enabled = true) {
  const store = new RelayStore(':memory:');
  const key = randomBytes(32);
  const cipher = { seal: (s: string) => sealSecret(s, key), open: (s: string) => openSecret(s, key) };
  const owner = (id: string, spaceId?: string) => {
    store.insertUser({ id, email: `${id}@example.com`, name: id, passwordHash: 'unused', role: 'MEMBER', personalSpace: `${id}-space`, at: AT });
    const secret = newSecret('sdk');
    const deviceId = randomUUID();
    store.insertDevice({ id: deviceId, name: id, secretHash: hashSecret(secret), userId: id, at: AT, ...(spaceId ? { spaceId } : {}) });
    return `Device ${deviceId}.${secret}`;
  };
  const auth = owner('alice'); const otherAuth = owner('bob'); const sharedAuth = owner('guest', 'shared');
  const e = await createTestEnv({ baseCurrency: 'USD' });
  const broker = await e.services.accounts.createAccount(e.ctx, { name: 'Broker', type: 'BROKERAGE', currency: 'USD', openingBalance: '1000' });
  await e.services.investments.recordBuy(e.ctx, { accountId: broker.id, symbol: 'NBIS', quantity: '1', unitPrice: '100' });
  const asset = (await e.services.finance.snapshot(e.ctx)).assets[0]!;
  const rows = rowsFromBackup(await e.services.backup.createBackup(e.ctx), null);
  store.accountRowsPut('alice', rows.map((r) => ({ tbl: r.table, rowId: r.id, updatedAt: r.updatedAt, deleted: r.deleted, body: cipher.seal(JSON.stringify(r.row)) })));
  const selection = { workspaceId: e.ctx.workspaceId, accountIds: [broker.id], baseCurrency: 'USD' };
  const snapshot = { schemaVersion: 1 as const, cursor: rows.length, sources: [{ source: 'fixture', retrievedAt: AT, marketTimestamp: AT }], price: '100', currency: 'USD', quantity: '1', costBasisMinor: '10000' };
  const output = { action: 'HOLD' as const, strategy: 'SWING' as const, currentPrice: '100', entryZone: null, aggressiveEntry: null, invalidationPrice: null, targets: [], suggestedPositionChangeBps: 0, maxPortfolioAllocationBps: 800, thesisStatus: 'THESIS_UNCHANGED' as const, bullishFactors: [], bearishFactors: [], risks: ['Fixture only'], catalysts: [], reasoning: 'Test evidence', nextReviewDate: null };
  const run: AgentRun = { id: 'run-1', userId: 'alice', selection, operation: 'positionAnalysis', state: 'READY', promptVersion: 'fixture-v1', provider: 'fixture', model: 'fixture', budget: { inputTokenBudget: 1000, outputTokenBudget: 500, contextBudget: 500 }, inputSnapshot: snapshot, rawOutput: output, validatedOutput: output, riskOverrides: [], inputTokens: 10, outputTokens: 10, cachedTokens: 0, estimatedCostUsd: null, latencyMs: 1, retryCount: 0, createdAt: AT };
  const proposal: InvestmentProposal = { id: 'proposal-1', userId: 'alice', selection, assetId: asset.id, accountId: broker.id, thesisId: null, runId: run.id, output, confidence: 50, dataSnapshot: snapshot, status: 'PENDING', createdAt: AT, expiresAt: '2026-10-08T12:00:00.000Z', decisionAt: null, idempotencyKey: 'fixture-event-1' };
  const repo = new AgentEvidenceRepository(store, 'alice', cipher);
  const handle = createRelay({ store, secretKey: key, allowHttp: true, agentEnabled: enabled, now: () => new Date(AT) });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  closers.push(() => { server.close(); store.close(); });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (path: string, token = auth, body?: unknown) => {
    const res = await fetch(`${origin}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...(token ? { authorization: token } : {}), 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, body: await res.json() as Record<string, unknown> };
  };
  return { store, repo, cipher, run, proposal, auth, otherAuth, sharedAuth, call };
}
describe('Agent Foundation evidence', () => {
  it('stores immutable encrypted evidence and idempotent proposals with matching snapshots', async () => {
    const { repo, store, run, proposal } = await setup();
    repo.insertRun(run); expect(repo.insertRun(run)).toEqual(run);
    expect(store.agentRun('alice', run.id)!.body).not.toContain('Test evidence');
    expect(() => repo.insertRun({ ...run, latencyMs: 2 })).toThrow(/inmutable/);
    expect(() => repo.insertRun({ ...run, id: 'bad', apiKey: 'secret' })).toThrow(/inválida/);
    expect(() => repo.insertRun({ ...run, id: 'bad', userId: 'bob' })).toThrow(/otra cuenta/);
    expect(() => repo.insertRun({ ...run, id: 'missing', selection: { ...run.selection, accountIds: ['missing'] } })).toThrow(/no encontrada/);
    expect(() => repo.insertProposal({ ...proposal, output: { ...proposal.output, reasoning: 'Different' } })).toThrow(/evidencia/);
    repo.insertProposal(proposal); expect(repo.insertProposal(proposal)).toEqual(proposal);
    expect(() => repo.insertProposal({ ...proposal, id: 'duplicate' })).toThrow(/ya tiene/);
    expect(repo.listProposals()).toHaveLength(1);
  });
  it('retains failed-run token telemetry without allowing failed evidence to produce a proposal', async () => {
    const { repo, run, proposal } = await setup();
    const failed = { ...run, id: 'failed-run', state: 'PROVIDER_ERROR', inputTokens: 2000, rawOutput: null, validatedOutput: null };
    expect(repo.insertRun(failed).inputTokens).toBe(2000);
    expect(() => repo.insertProposal({ ...proposal, runId: failed.id })).toThrow(/evidencia/);
    expect(() => repo.insertRun({ ...run, inputTokens: 2000 })).toThrow(/inválida/);
  });
  it('isolates accounts, expires decisions, and never changes the ledger on acceptance', async () => {
    const { repo, store, cipher, run, proposal } = await setup();
    repo.insertRun(run); repo.insertProposal(proposal);
    const other = new AgentEvidenceRepository(store, 'bob', cipher);
    expect(other.listProposals()).toEqual([]);
    expect(() => other.decide(proposal.id, 'ACCEPTED', AT)).toThrow(/no encontrada/);
    expect(() => repo.decide(proposal.id, 'ACCEPTED', proposal.expiresAt)).toThrow(/vencida/);
    const ledgerBefore = store.accountRowsSince('alice', 0, 1000);
    expect(repo.decide(proposal.id, 'ACCEPTED', AT).status).toBe('ACCEPTED');
    expect(repo.decide(proposal.id, 'ACCEPTED', AT).status).toBe('ACCEPTED');
    expect(() => repo.decide(proposal.id, 'REJECTED', AT)).toThrow(/resuelta/);
    expect(store.accountRowsSince('alice', 0, 1000)).toEqual(ledgerBefore);
    store.eraseUserData('alice', AT);
    expect(store.agentRun('alice', run.id)).toBeUndefined(); expect(repo.listProposals()).toEqual([]);
    expect(store.user('bob')).toBeDefined();
  });
  it('requires personal authentication and strict decisions; exposes no generation endpoint', async () => {
    const { repo, run, proposal, call, otherAuth, sharedAuth, auth } = await setup();
    repo.insertRun(run); repo.insertProposal(proposal);
    expect((await call('/api/agent/v1/proposals', '')).status).toBe(401);
    expect((await call('/api/agent/v1/proposals', sharedAuth)).status).toBe(403);
    expect((await call('/api/agent/v1/proposals', otherAuth)).body.proposals).toEqual([]);
    expect((await call('/api/agent/v1/proposals')).body.proposals).toHaveLength(1);
    const path = `/api/agent/v1/proposals/${proposal.id}/decision`;
    expect((await call(path, otherAuth, { decision: 'ACCEPTED' })).status).toBe(404);
    expect((await call(path, auth, { decision: 'ACCEPTED', userId: 'bob' })).status).toBe(400);
    expect((await call(path, auth, { decision: 'ACCEPTED' })).status).toBe(200);
    expect((await call(path, auth, { decision: 'REJECTED' })).status).toBe(409);
    expect((await call('/api/agent/v1/analyze', auth, {})).status).toBe(404);
  });
  it('keeps the feature disabled by default', async () => {
    const { call } = await setup(false);
    expect((await call('/api/agent/v1/proposals')).status).toBe(404);
  });
});
