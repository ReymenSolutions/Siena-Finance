import { SienaAgentOrchestrator } from '../src/agent/research-orchestrator';
import { researchRunSchema, researchFundamentalSection } from '@siena/domain';
import { commitThesisRevision } from '../src/agent/thesis-commit';
import { ThesisOrchestrator } from '../src/agent/thesis-orchestrator';
import { decideThesisSuggestion } from '../src/agent/thesis-decision';
import { mapWorkspaceMetadata, analyzeThematic, thematicInputSchema, thematicReportSchema, versionedAgentRunSchema, thesisContentSchema,thesisReviewRunSchema } from '@siena/domain';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rowsFromBackup, UnconfiguredAgentAIProvider } from '@siena/domain';
import type { AgentAIProvider, PortfolioCandidate } from '@siena/domain';
import { createTestEnv } from '@siena/domain/testing';
import { RelayStore } from '../src/store';
import { sealSecret, openSecret } from '../src/accounts';
import { PortfolioOrchestrator } from '../src/agent/portfolio-orchestrator';
import { AgentEvidenceRepository } from '../src/agent/repository';
import { createRelay } from '../src/app';
import { hashSecret, newSecret } from '../src/security';
const AT = '2026-10-08T12:00:00.000Z'; const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((f) => f()));
const empty: PortfolioCandidate = { overallAssessment: 'Evidence incomplete', portfolioRisks: [], concentrationIssues: [], diversificationIssues: [], positionRecommendations: [] };
function ai(output: unknown = empty): AgentAIProvider { return { id: 'fixture-ai', generateStructured: vi.fn(async (request) => ({ output: request.outputSchema.parse(typeof output==='function'?output(request.context):output), usage: { provider: 'fixture-ai', model: 'fixture', inputTokens: 100, outputTokens: 50, cachedTokens: 0, estimatedCostUsd: null, latencyMs: 0 } })) }; }
async function setup(provider: AgentAIProvider = new UnconfiguredAgentAIProvider(), enabled = true) {
  const store = new RelayStore(':memory:'); closers.push(() => store.close());
  const key = randomBytes(32); const cipher = { seal: (s: string) => sealSecret(s, key), open: (s: string) => openSecret(s, key) };
  const owner = (id: string, spaceId?: string) => { store.insertUser({ id, email: `${id}@example.com`, name: id, passwordHash: 'unused', role: 'MEMBER', personalSpace: `${id}-space`, at: AT }); const secret = newSecret('sdk'), deviceId = randomUUID(); store.insertDevice({ id: deviceId, name: id, secretHash: hashSecret(secret), userId: id, at: AT, ...(spaceId ? { spaceId } : {}) }); return `Device ${deviceId}.${secret}`; };
  const auth = owner('alice'), bob = owner('bob'), shared = owner('guest', 'shared');
  const e = await createTestEnv({ baseCurrency: 'USD', now: AT }); const broker = await e.services.accounts.createAccount(e.ctx, { name: 'Broker', type: 'BROKERAGE', currency: 'USD', openingBalance: '1000' });
  await e.services.investments.recordBuy(e.ctx, { accountId: broker.id, symbol: 'AAPL', quantity: '1', unitPrice: '100' }); const asset = (await e.services.investments.listAssets(e.ctx))[0]!;
  await e.services.investments.upsertAsset(e.ctx, { symbol: asset.symbol, currency: 'USD', identity: { originalMarket: 'NASDAQ', originalTicker: 'AAPL', underlyingCurrency: 'USD', isin: 'US0378331005', providerMappings: [{ provider: 'fmp-basic-development', symbol: 'AAPL', representation: 'ORIGINAL', market: 'NASDAQ', currency: 'USD', verifiedAt: AT, evidence: 'Fixture' }], holdings: [] } });
  await e.services.investmentIntelligence.saveStrategy(e.ctx, { accountId: broker.id, assetId: asset.id, strategy: 'LONG_TERM', timeHorizon: { value: 3, unit: 'YEARS' }, targetReturn: null, maxPositionSizeBps: 2500, targetAllocationBps: 2500, riskLevel: 'MODERATE' });
  const sync = async () => { const rows = rowsFromBackup(await e.services.backup.createBackup(e.ctx), null); store.accountRowsPut('alice', rows.map((r) => ({ tbl: r.table, rowId: r.id, updatedAt: r.updatedAt, deleted: r.deleted, body: cipher.seal(JSON.stringify(r.row)) }))); };
  await sync(); const selection = { workspaceId: e.workspace.id, accountIds: [broker.id], baseCurrency: 'USD' };
  const options = { market: null, ai: provider, model: provider.id === 'unconfigured' ? null : 'fixture', dataOrigin: 'LIVE_DATA' as const };
  let now = AT; const clock = () => new Date(now);
  const agent = new PortfolioOrchestrator(store, 'alice', cipher, options, clock), repo = new AgentEvidenceRepository(store, 'alice', cipher);
  const handle = createRelay({ store, secretKey: key, allowHttp: true, agentEnabled: true, ...(enabled ? { thesis: options } : {}), now: clock });
  const server = createServer((req, res) => void handle(req, res)); await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); closers.unshift(() => { server.close(); server.closeAllConnections(); });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (path: string, token = auth, body: unknown = { selection }, method = 'POST') => { const r = await fetch(`${origin}/api/agent/v1${path}`, { method, headers: { authorization: token, 'content-type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json() }; };
  return { origin, e, asset, broker, store, cipher, selection, agent, repo, provider, sync, call, auth, bob, shared, setNow: (at: string) => { now = at; } };
}
async function subject(provider:AgentAIProvider=new UnconfiguredAgentAIProvider(),conditions:unknown[]=[]){const s=await setup(provider);const strategy=(await s.e.services.investmentIntelligence.listStrategies(s.e.ctx))[0]!;const content=thesisContentSchema.parse({summary:'Business growth',strategy:'LONG_TERM',timeHorizon:{value:3,unit:'YEARS'},bullCase:'Growth',baseCase:'Stable',bearCase:'Decline',catalysts:[],risks:[],conditions,targets:[],lifecycleStatus:'ACTIVE',lastAcceptedAssessment:null,nextReviewAt:null});const thesis=await s.e.services.investmentIntelligence.createThesis(s.e.ctx,{strategyId:strategy.id,entryPrice:null,initialPositionSizeMinor:null,currency:'USD',investmentReasons:[content.summary],bullCase:content.bullCase,baseCase:content.baseCase,bearCase:content.bearCase,risks:[],invalidationConditions:[],targetPrices:[],reviewEvents:[],notes:null,status:'THESIS_UNCHANGED'},content);const revision=(await s.e.services.investmentIntelligence.thesisHistory(s.e.ctx,thesis.id))[0]!;const request={selection:s.selection,expectedHeadRevisionId:null,thesis,revision,reactivate:false};commitThesisRevision(s.store,'alice',s.cipher,request);const agent=new ThesisOrchestrator(s.store,'alice',s.cipher,{market:null,ai:provider,model:provider.id==='unconfigured'?null:'fixture',dataOrigin:'LIVE_DATA'},()=>new Date(AT));return {...s,thesis,revision,request,thesisAgent:agent};}
describe('Thesis relay isolation concurrency and zero tokens',()=>{
 it('confirms head/revision atomically and makes retries idempotent',async()=>{const s=await subject();const before=s.store.accountLedgerCursor('alice');expect(commitThesisRevision(s.store,'alice',s.cipher,s.request).revision.id).toBe(s.revision.id);expect(s.store.accountLedgerCursor('alice')).toBe(before);});
 it('rejects stale head instead of latest-write-wins',async()=>{const s=await subject();s.e.clock.set('2026-10-08T12:01:00Z');const next=await s.e.services.investmentIntelligence.commitThesis(s.e.ctx,{thesisId:s.thesis.id,expectedHeadRevisionId:s.revision.id,content:{...s.thesis.thesisDetails!.content,summary:'New'},reason:'Edit'});const revision=(await s.e.services.investmentIntelligence.thesisHistory(s.e.ctx,s.thesis.id))[1]!;const request={...s.request,thesis:next,revision,expectedHeadRevisionId:s.revision.id};commitThesisRevision(s.store,'alice',s.cipher,request);expect(()=>commitThesisRevision(s.store,'alice',s.cipher,{...request,revision:{...revision,id:'other'},thesis:{...next,thesisDetails:{...next.thesisDetails!,headRevisionId:'other'}}})).toThrow(/Head/);expect(s.thesisAgent.read(s.selection,s.thesis.id).revisions).toHaveLength(2);});
 it('rejects immutable revision overwrite and spoofed AI metadata',async()=>{const s=await subject();expect(()=>commitThesisRevision(s.store,'alice',s.cipher,{...s.request,revision:{...s.revision,reason:'Overwrite'}})).toThrow(/inmutable/);expect(()=>commitThesisRevision(s.store,'bob',s.cipher,s.request)).toThrow();});
 it('opening and deterministic review do not invoke AI or mutate thesis',async()=>{const s=await subject();const before=s.store.accountRow('alice','investmentTheses',s.thesis.id);expect((await s.call('/thesis/read',s.auth,{selection:s.selection,thesisId:s.thesis.id})).status).toBe(200);const run=await s.thesisAgent.review({selection:s.selection,thesisId:s.thesis.id,expectedHeadRevisionId:s.revision.id,useAI:false});expect(run.usage).toBeNull();expect(run.aiState).toBe('NOT_REQUESTED');expect(run.deterministic.assessment).toBeNull();expect(s.store.accountRow('alice','investmentTheses',s.thesis.id)).toEqual(before);expect(thesisReviewRunSchema.parse(JSON.parse(s.cipher.open(s.store.agentRun('alice',run.id)!.body))).kind).toBe('THESIS_REVIEW');});
 it('AI unconfigured degrades and wrong owners/shared requests fail before reasoning',async()=>{const s=await subject();const request={selection:s.selection,thesisId:s.thesis.id,expectedHeadRevisionId:s.revision.id,useAI:true};expect((await s.thesisAgent.review(request)).aiState).toBe('UNAVAILABLE');expect((await s.call('/thesis/review',s.bob,request)).status).toBe(404);expect((await s.call('/thesis/review',s.shared,request)).status).toBe(403);expect((await s.call('/thesis/review',s.auth,{...request,userId:'bob'})).status).toBe(400);});
 it('rejects generic sync overwrite and exposes v4 without breaking v3',async()=>{const s=await subject();const dataCall=async(path:string,method='GET',body?:unknown)=>{const r=await fetch(`${s.origin}/api/data/v1${path}`,{method,headers:{authorization:s.auth,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json() as {rows:{table:string;row:Record<string,unknown>}[];supportedCapabilities:string[]}};};expect((await dataCall('/status')).body.supportedCapabilities).toContain('investment-intelligence-v4');const v3=await dataCall('/rows?since=0&capability=investment-intelligence-v3');expect(v3.body.rows.some((r)=>r.table==='investmentThesisRevisions')).toBe(false);expect(v3.body.rows.find((r)=>r.table==='investmentTheses')!.row.thesisDetails).toBeUndefined();const v4=await dataCall('/rows?since=0&capability=investment-intelligence-v4');expect(v4.body.rows.some((r)=>r.table==='investmentThesisRevisions')).toBe(true);const row=v4.body.rows.find((r)=>r.table==='investmentTheses');expect((await dataCall('/rows','POST',{rows:[row],capability:'investment-intelligence-v4'})).status).toBe(409);});
 it('rejection records audit without a content revision',async()=>{const s=await subject();const run=await s.thesisAgent.review({selection:s.selection,thesisId:s.thesis.id,expectedHeadRevisionId:s.revision.id});const request={selection:s.selection,thesisId:s.thesis.id,runId:run.id,expectedHeadRevisionId:s.revision.id,decision:'REJECTED',reason:'User rejects'};const decision=decideThesisSuggestion(s.store,'alice',s.cipher,s.thesisAgent,request,AT);expect(decision.decision.decision).toBe('REJECTED');expect(s.thesisAgent.read(s.selection,s.thesis.id).revisions).toHaveLength(1);expect(decideThesisSuggestion(s.store,'alice',s.cipher,s.thesisAgent,request,AT).decision).toEqual(decision.decision);});
});

describe('AI-003: confirmaciones múltiples reúnen un periodo por corrida',()=>{
 const condition=(confirmations:number)=>({id:'growth',kind:'FUNDAMENTAL',description:'Crecimiento de ingresos',critical:true,metric:'revenueGrowthYoYPct',operator:'GT',threshold:10,currency:null,unit:'percent',period:null,listing:null,confirmations,source:'fixture'});
 const period=(year:number,revenue:string)=>({endDate:`${year}-12-31`,publishedAt:`${year+1}-02-01T00:00:00.000Z`,fiscalYear:year,quarter:null,currency:'USD',revenue,eps:'5',grossProfit:'50',operatingIncome:'30',netIncome:'20',operatingCashFlow:'25',capex:'-5',debt:'40',cash:'10',ebitda:'40',equity:'80',investedCapital:'100',nopat:'25'});
 async function seedRun(s:Awaited<ReturnType<typeof subject>>,id:string,periods:ReturnType<typeof period>[],effectiveAt:string,createdAt:string){
  const report=await new SienaAgentOrchestrator(s.store,'alice',s.cipher,{market:null,ai:new UnconfiguredAgentAIProvider(),model:null,dataOrigin:'LIVE_DATA'},()=>new Date(AT)).research(s.selection,s.asset.id,false);
  report.sections.fundamentals=researchFundamentalSection({assetId:s.asset.id,assetType:'EQUITY',currency:'USD',asOf:effectiveAt,periods,valuation:null,earnings:[],guidance:null,peers:[],industry:null},{source:'fixture-normalized-primary',origin:'LIVE_DATA',state:'READY',effectiveAt,retrievedAt:effectiveAt,reasons:['Simulated provenance for tests only']});
  const run=researchRunSchema.parse({schemaVersion:2,kind:'ASSET_RESEARCH',id,userId:'alice',selection:s.selection,assetId:s.asset.id,operation:'stockAnalysis',state:'DEGRADED',promptVersion:'research-v1',provider:'unconfigured',model:null,budget:{inputTokenBudget:7000,contextBudget:5500,outputTokenBudget:1800},inputSnapshot:{...report,id},validatedOutput:{...report,id},inputTokens:0,outputTokens:0,cachedTokens:0,estimatedCostUsd:null,latencyMs:0,createdAt});
  s.store.insertAgentRun('alice',run.id,createdAt,s.cipher.seal(JSON.stringify(run)));
 }
 const review=(s:Awaited<ReturnType<typeof subject>>)=>s.thesisAgent.review({selection:s.selection,thesisId:s.thesis.id,expectedHeadRevisionId:s.revision.id,useAI:false});
 it('dos periodos distintos con dos confirmaciones → TRIGGERED; con una sola corrida → UNAVAILABLE',async()=>{
  const s=await subject(new UnconfiguredAgentAIProvider(),[condition(2)]);
  await seedRun(s,'run-2025',[period(2025,'100'),period(2024,'80')],'2026-10-07T12:00:00.000Z','2026-10-07T12:00:00.000Z');
  expect((await review(s)).deterministic.findings[0]!.status).toBe('UNAVAILABLE');
  await seedRun(s,'run-2024',[period(2024,'80'),period(2023,'60')],'2026-09-08T12:00:00.000Z','2026-09-08T12:00:00.000Z');
  const run=await review(s);
  expect(run.deterministic.findings[0]).toMatchObject({status:'TRIGGERED'});
  expect(new Set(run.evidence.filter((e)=>e.metric==='revenueGrowthYoYPct').map((e)=>e.period)).size).toBe(2);
  expect(run.evidence.length).toBeLessThanOrEqual(100);
 });
 it('dos descargas del mismo periodo no cuentan como dos confirmaciones',async()=>{
  const s=await subject(new UnconfiguredAgentAIProvider(),[condition(2)]);
  await seedRun(s,'run-a',[period(2025,'100'),period(2024,'80')],'2026-10-07T12:00:00.000Z','2026-10-07T12:00:00.000Z');
  await seedRun(s,'run-b',[period(2025,'100'),period(2024,'80')],'2026-10-06T12:00:00.000Z','2026-10-06T12:00:00.000Z');
  expect((await review(s)).deterministic.findings[0]!.status).toBe('UNAVAILABLE');
 });
});

describe('AUTH-003: Thesis deshabilitado responde 503 tipado',()=>{
 it('módulo apagado: 503 agent_module_disabled en read, review y commit; anónimo 401',async()=>{
  const s=await setup(new UnconfiguredAgentAIProvider(),false);
  for(const path of ['/thesis/read','/thesis/review','/thesis/decision','/thesis/commit']){
   const r=await s.call(path,s.auth,{selection:s.selection});
   expect([path,r.status,(r.body as {error?:string}).error]).toEqual([path,503,'agent_module_disabled']);
  }
  expect((await s.call('/thesis/read','',{selection:s.selection})).status).toBe(401);
 });
 it('módulo encendido: un recurso ajeno sigue siendo 404',async()=>{
  const s=await subject();
  expect((await s.call('/thesis/read',s.bob,{selection:s.selection,thesisId:s.thesis.id})).status).toBe(404);
 });
});

describe('Explicit AI suggestions and thematic research',()=>{
 it('accepts only validated redaction atomically, preserves lifecycle/targets, retries once',async()=>{
  const s=await subject();const base=await s.thesisAgent.review({selection:s.selection,thesisId:s.thesis.id,expectedHeadRevisionId:s.revision.id});
  const evidence={id:'verified-metric',type:'FUNDAMENTAL_METRIC',source:'fixture-primary',reference:'sections.fundamentals.revenueGrowthPct',runId:'research-fixture',assetId:s.asset.id,metric:'revenueGrowthPct',value:10,currency:null,unit:'percent',period:'2026-Q3',listing:'NASDAQ',effectiveAt:AT,retrievedAt:AT,freshness:'READY',origin:'LIVE_DATA',qualityReason:'Test fixture only'};
  const run=thesisReviewRunSchema.parse({...base,id:'accepted-test',evidence:[evidence],aiState:'READY',validation:'VALIDATED_EVIDENCE_AND_DIFF',provider:'fixture-ai',model:'fixture',inputTokens:10,outputTokens:10,cachedTokens:0,usage:{provider:'fixture-ai',model:'fixture',inputTokens:10,outputTokens:10,cachedTokens:0,estimatedCostUsd:null,latencyMs:0},ai:{summary:'Evidence supports updated wording',assessment:null,evidenceRefs:[evidence.id],supportingEvidence:[evidence.id],contradictingEvidence:[],suggestedChanges:[{field:'summary',value:'Updated evidenced thesis',reason:'User confirms evidence',evidenceRefs:[evidence.id]}]}});
  s.store.insertAgentRun('alice',run.id,AT,s.cipher.seal(JSON.stringify(run)));const before=s.thesisAgent.read(s.selection,s.thesis.id).thesis;
  const request={selection:s.selection,thesisId:s.thesis.id,runId:run.id,expectedHeadRevisionId:s.revision.id,decision:'ACCEPTED',reason:'Explicit user confirmation'};
  expect(s.thesisAgent.read(s.selection,s.thesis.id).revisions).toHaveLength(1);
  const result=decideThesisSuggestion(s.store,'alice',s.cipher,s.thesisAgent,request,AT);expect(result.thesis.thesisDetails!.content.summary).toBe('Updated evidenced thesis');expect(result.thesis.thesisDetails!.content.lifecycleStatus).toBe(before.thesisDetails!.content.lifecycleStatus);expect(result.thesis.thesisDetails!.content.targets).toEqual(before.thesisDetails!.content.targets);
  expect(s.thesisAgent.read(s.selection,s.thesis.id).revisions[1]!.aiInvolvement).toBe('SUGGESTED');decideThesisSuggestion(s.store,'alice',s.cipher,s.thesisAgent,request,AT);expect(s.thesisAgent.read(s.selection,s.thesis.id).revisions).toHaveLength(2);
 });
 it('refuses stale accepted suggestion and preserves immutable baseline',async()=>{const s=await subject();const run=await s.thesisAgent.review({selection:s.selection,thesisId:s.thesis.id,expectedHeadRevisionId:s.revision.id});expect(()=>decideThesisSuggestion(s.store,'alice',s.cipher,s.thesisAgent,{selection:s.selection,thesisId:s.thesis.id,runId:run.id,expectedHeadRevisionId:s.revision.id,decision:'ACCEPTED',reason:'Confirm'},'2026-10-08T13:00:00.000Z')).toThrow(/stale/);expect(s.thesisAgent.read(s.selection,s.thesis.id).revisions).toHaveLength(1);});
 it('curated thematic preview is zero AI and strips client claims of verified commercial evidence',async()=>{const provider=ai({summary:'Research hypothesis',hypotheses:[],counterarguments:['Evidence missing'],nextResearchSteps:['Verify primary sources']});const s=await setup(provider);const input=thematicInputSchema.parse({trend:'Demand',horizon:'Long term',trendType:'STRUCTURAL',assetIds:[s.asset.id],drivers:[],reversalRisks:[],sources:[{id:'claim',url:'https://example.com',title:'User assertion',kind:'FINANCIAL_REPORT',dataAt:AT,consultedAt:AT,evidenceExcerpt:'Company supplies market',verification:'VERIFIED',origin:'LIVE_DATA'}],relations:[{id:'relation',fromAssetId:null,toAssetId:s.asset.id,stageFrom:'Demand',stageTo:'Supply',payerAssetId:null,payeeAssetId:s.asset.id,mechanism:'Alleged supply',order:'SECOND',claimState:'REPORTED_FACT',sourceIds:['claim'],assumptions:[],expectedHorizon:'Long term',benefit:'POSITIVE',materialRevenueExposurePct:80}],bottlenecks:[]});const request={selection:s.selection,input};const before=s.store.agentRecentRuns('alice').length;
  const preview=await s.call('/thematic/preview',s.auth,request);expect(preview.status).toBe(200);const report=thematicReportSchema.parse((preview.body as {report:unknown}).report);expect(report.relations[0]!.claimState).toBe('HYPOTHESIS');expect(report.candidates[0]!.materialExposurePct).toBeNull();expect(provider.generateStructured).not.toHaveBeenCalled();expect(s.store.agentRecentRuns('alice')).toHaveLength(before);
  expect((await s.call('/thematic/preview',s.bob,request)).status).toBe(404);expect((await s.call('/thematic/preview',s.shared,request)).status).toBe(403);
  const live=await s.call('/thematic/analyze',s.auth,request);expect(live.status).toBe(200);expect(provider.generateStructured).toHaveBeenCalledTimes(1);const run=versionedAgentRunSchema.parse(JSON.parse(s.cipher.open(s.store.agentRecentRuns('alice')[0]!.body)));expect('kind'in run&&run.kind).toBe('THEMATIC_RESEARCH_RUN');
  const again=await s.call('/thematic/analyze',s.auth,request);expect(again.status).toBe(200);expect(provider.generateStructured).toHaveBeenCalledTimes(1);expect(thematicReportSchema.parse((again.body as {report:unknown}).report).aiOrigin).toBe('CACHED_LIVE_DATA');
 });
});

it('explicit thesis reasoning consumes normalized Research evidence and never automatically writes',async()=>{
 const provider=ai((context:string)=>{const input=JSON.parse(context) as {evidence:{id:string;freshness:string}[]};const ref=input.evidence.find((e)=>e.freshness==='READY')!.id;return {summary:'Business evidence reviewed',assessment:null,evidenceRefs:[ref],supportingEvidence:[ref],contradictingEvidence:[],suggestedChanges:[{field:'summary',value:'Business supported by sourced evidence',reason:'New Research',evidenceRefs:[ref]}]};});
 const s=await subject(provider),report=await new SienaAgentOrchestrator(s.store,'alice',s.cipher,{market:null,ai:new UnconfiguredAgentAIProvider(),model:null,dataOrigin:'LIVE_DATA'},()=>new Date(AT)).research(s.selection,s.asset.id,false);
 const period=(year:number,revenue:string)=>({endDate:`${year}-12-31`,publishedAt:`${year+1}-02-01T00:00:00.000Z`,fiscalYear:year,quarter:null,currency:'USD',revenue,eps:'5',grossProfit:'50',operatingIncome:'30',netIncome:'20',operatingCashFlow:'25',capex:'-5',debt:'40',cash:'10',ebitda:'40',equity:'80',investedCapital:'100',nopat:'25'});
 report.sections.fundamentals=researchFundamentalSection({assetId:s.asset.id,assetType:'EQUITY',currency:'USD',asOf:AT,periods:[period(2025,'100'),period(2024,'80')],valuation:null,earnings:[],guidance:null,peers:[],industry:null},{source:'fixture-normalized-primary',origin:'LIVE_DATA',state:'READY',effectiveAt:AT,retrievedAt:AT,reasons:['Simulated provenance for tests only']});
 const research=researchRunSchema.parse({schemaVersion:2,kind:'ASSET_RESEARCH',id:report.id,userId:'alice',selection:s.selection,assetId:s.asset.id,operation:'stockAnalysis',state:'DEGRADED',promptVersion:'research-v1',provider:'unconfigured',model:null,budget:{inputTokenBudget:7000,contextBudget:5500,outputTokenBudget:1800},inputSnapshot:report,validatedOutput:report,inputTokens:0,outputTokens:0,cachedTokens:0,estimatedCostUsd:null,latencyMs:0,createdAt:AT});s.store.insertAgentRun('alice',research.id,AT,s.cipher.seal(JSON.stringify(research)));
 const before=s.store.accountRow('alice','investmentTheses',s.thesis.id),request={selection:s.selection,thesisId:s.thesis.id,expectedHeadRevisionId:s.revision.id,useAI:true,researchRunId:research.id};const run=await s.thesisAgent.review(request);expect(run.aiState).toBe('READY');expect(run.ai!.assessment).toBeNull();expect(run.evidence.some((e)=>e.runId===research.id&&e.origin==='CACHED_LIVE_DATA')).toBe(true);expect(provider.generateStructured).toHaveBeenCalledTimes(1);expect(s.store.accountRow('alice','investmentTheses',s.thesis.id)).toEqual(before);expect(s.thesisAgent.read(s.selection,s.thesis.id).revisions).toHaveLength(1);
});

it('thesis confirmation rejects fabricated verified thematic facts before changing the head',async()=>{
 const s=await subject(),input=thematicInputSchema.parse({trend:'Theme',horizon:'Long term',trendType:'STRUCTURAL',assetIds:[s.asset.id],drivers:[],reversalRisks:[],sources:[{id:'source',url:'https://example.com',title:'Unverified document',kind:'FINANCIAL_REPORT',dataAt:AT,consultedAt:AT,evidenceExcerpt:'Owner assertion',verification:'VERIFIED',origin:'LIVE_DATA'}],relations:[],bottlenecks:[]});const thematicResearch=analyzeThematic(input,[],null,'theme-report',AT);
 const next=await s.e.services.investmentIntelligence.commitThesis(s.e.ctx,{thesisId:s.thesis.id,expectedHeadRevisionId:s.revision.id,content:{...s.thesis.thesisDetails!.content,thematicResearch},reason:'Attach manual assertion'}),revision=(await s.e.services.investmentIntelligence.thesisHistory(s.e.ctx,s.thesis.id))[1]!;expect(()=>commitThesisRevision(s.store,'alice',s.cipher,{selection:s.selection,expectedHeadRevisionId:s.revision.id,thesis:next,revision,reactivate:false})).toThrow(/no verificadas/);expect(s.thesisAgent.read(s.selection,s.thesis.id).thesis.thesisDetails!.headRevisionId).toBe(s.revision.id);
});

it('restored device preserves immutable authors and confirms against canonical remote scope',async()=>{
 const s=await subject(),backup=await s.e.services.backup.createBackup(s.e.ctx),second=await createTestEnv({baseCurrency:'USD',now:AT});await second.services.backup.restoreBackup(second.ctx,backup);const history=await second.services.investmentIntelligence.thesisHistory(second.ctx,s.thesis.id);expect(history[0]!.createdBy).toBe(s.revision.createdBy);expect(history[0]!.workspaceId).toBe(second.workspace.id);
 const row=(await second.services.investmentIntelligence.listTheses(second.ctx))[0]!;expect(row.createdBy).toBe(s.thesis.createdBy);const next=await second.services.investmentIntelligence.commitThesis(second.ctx,{thesisId:row.id,expectedHeadRevisionId:s.revision.id,content:{...row.thesisDetails!.content,summary:'Second device edit'},reason:'Explicit edit on restored device'}),revision=(await second.services.investmentIntelligence.thesisHistory(second.ctx,row.id))[1]!;
 const canonical=mapWorkspaceMetadata({selection:{...s.selection,workspaceId:second.workspace.id},expectedHeadRevisionId:s.revision.id,thesis:next,revision,reactivate:false},{[second.workspace.id]:s.e.workspace.id});const response=await s.call('/thesis/commit',s.auth,canonical);expect(response.status).toBe(200);const local=mapWorkspaceMetadata(response.body,{[s.e.workspace.id]:second.workspace.id}) as {thesis:typeof row;revision:typeof revision};expect(local.thesis.workspaceId).toBe(second.workspace.id);expect(local.revision.createdBy).toBe(second.user.id);expect(s.thesisAgent.read(s.selection,row.id).revisions).toHaveLength(2);
});
