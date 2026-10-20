import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { READ_TOOLS, WRITE_TOOLS, toolInputSchema, chatEvidenceSchema, CHAT_LIMITS, DomainError, selectionKey } from '@siena/domain';
import type { ConversationContext, ResearchReport, PortfolioReport } from '@siena/domain';
import type { RelayStore } from '../store';
import type { ResearchOptions } from './research-orchestrator';
import { SienaAgentOrchestrator } from './research-orchestrator';
import { AgentEvidenceRepository } from './repository';
import type { EvidenceCipher } from './repository';
import { PersonalAccountDataSource } from './account-data-source';
import { PortfolioOrchestrator } from './portfolio-orchestrator';
import { ThesisOrchestrator } from './thesis-orchestrator';
import { MonitoringOrchestrator } from './monitoring-orchestrator';
import { chatHash } from './chat-store';
import type { ChatActionModules } from './chat-actions';
import { ALL_CHAT_ACTION_MODULES } from './chat-actions';
import { prepareChatActionSchema, pendingChatActionSchema } from './chat-action-schemas';

/** AI-002: the module each read tool belongs to; with that module switched off the tool answers «no disponible». */
const TOOL_MODULE:Partial<Record<typeof READ_TOOLS[number],keyof ChatActionModules>>={getPortfolio:'portfolio',getPosition:'portfolio',getPortfolioAllocation:'portfolio',getPortfolioRisk:'portfolio',getInvestmentProposals:'portfolio',getAssetResearch:'research',getMarketQuote:'research',getHistoricalPrices:'research',getTechnicalAnalysis:'research',getFundamentals:'research',getRecentResearch:'research',getInvestmentThesis:'thesis',getThesisHistory:'thesis',getOpportunity:'scout',getSavedOpportunities:'scout',getMonitoringEvents:'monitoring',getMonitoringRules:'monitoring'};
export const toolOutputSchema=z.object({name:z.enum(READ_TOOLS),state:z.enum(['READY','PARTIAL','UNAVAILABLE','ERROR']),handle:z.string().nullable(),data:z.json().nullable(),evidence:z.array(chatEvidenceSchema).max(30),summary:z.string().max(500)}).strict();
export type ToolResult=z.infer<typeof toolOutputSchema>;
type Reference={kind:'asset'|'thesis'|'opportunity'|'event'|'portfolio';id:string;runId?:string};
export const CHAT_TOOL_REGISTRY=[...READ_TOOLS.map(name=>({name,effect:'READ_ONLY',input:toolInputSchema,output:toolOutputSchema,maxPayload:CHAT_LIMITS.maxPayload,timeoutMs:15000,capabilities:['AUTHORIZED_PERSONAL_CONTEXT']})),...WRITE_TOOLS.map(name=>({name,effect:'WRITE_WITH_CONFIRMATION',input:prepareChatActionSchema,output:pendingChatActionSchema,maxPayload:CHAT_LIMITS.maxPayload,timeoutMs:15000,capabilities:['AUTHORIZED_PERSONAL_CONTEXT','EXPLICIT_EXACT_CONFIRMATION']})),{name:'createInvestmentPlan',effect:'NOT_AVAILABLE_YET'}] as const;
/** Handles live for one authorized turn; business objects are loaded again on every execution. */
export class ChatTools {
 readonly handles=new Map<string,Reference>();
 readonly calls:{name:typeof READ_TOOLS[number];inputHash:string;outputHash:string;state:string}[]=[];
 private readonly cache=new Map<string,ToolResult>();
 private readonly inflight=new Map<string,Promise<ToolResult>>();
 private bytes=0;
 private readonly ledgerVersion:number;
 private portfolioValue:Promise<PortfolioReport>|null=null;
 constructor(private readonly store:RelayStore,private readonly owner:string,private readonly cipher:EvidenceCipher,readonly context:ConversationContext,private readonly options:ResearchOptions,private readonly now:()=>Date,private readonly modules:ChatActionModules=ALL_CHAT_ACTION_MODULES){
  this.authorize();this.ledgerVersion=store.accountLedgerCursor(owner);
  const e=context.entry;
  if(e.assetId)this.issue({kind:'asset',id:e.assetId});if(e.thesisId)this.issue({kind:'thesis',id:e.thesisId});
  if(e.opportunityId&&e.opportunityRunId)this.issue({kind:'opportunity',id:e.opportunityId,runId:e.opportunityRunId});
  if(e.monitoringEventId)this.issue({kind:'event',id:e.monitoringEventId});
 }
 private source(){return new PersonalAccountDataSource(this.store,this.owner,this.cipher.open);}
 private repo(){return new AgentEvidenceRepository(this.store,this.owner,this.cipher);}
 private selection(){if(!this.context.selection)throw new DomainError('VALIDATION_FAILED','Selecciona cuentas BROKERAGE explícitamente');return this.context.selection;}
 authorize(){const user=this.store.user(this.owner);if(!user||user.disabled_at)throw new DomainError('FORBIDDEN','Cuenta no disponible');const e=this.context.entry,s=this.context.selection;if(s){if(e.workspaceId&&e.workspaceId!==s.workspaceId||e.accountIds&&JSON.stringify([...e.accountIds].sort())!==JSON.stringify([...s.accountIds].sort()))throw new DomainError('FORBIDDEN','Contexto fuera de selección');this.source().validateSelection(s,e.assetId);if(e.thesisId)new ThesisOrchestrator(this.store,this.owner,this.cipher,this.options,this.now).read(s,e.thesisId);if(e.opportunityId){if(!e.opportunityRunId)throw new DomainError('VALIDATION_FAILED','Opportunity run requerido');this.repo().opportunity(e.opportunityRunId,s,e.opportunityId);}if(e.monitoringEventId){const event=this.store.monitoring.event(this.owner,e.monitoringEventId,this.cipher).event;if(selectionKey(event.selection)!==selectionKey(s))throw new DomainError('FORBIDDEN','Evento fuera de selección');}}else if(e.assetId||e.thesisId||e.opportunityId||e.monitoringEventId)throw new DomainError('VALIDATION_FAILED','Selección requerida para contexto financiero');}
 issue(ref:Reference){for(const [handle,value] of this.handles)if(chatHash(ref)===chatHash(value))return handle;const handle=`ref:${randomUUID()}`;this.handles.set(handle,ref);return handle;}
 resolve(handle:string|undefined,kind:Reference['kind']){const ref=handle?this.handles.get(handle):[...this.handles.values()].find(r=>r.kind===kind);if(!ref||ref.kind!==kind)throw new DomainError('NOT_FOUND','Referencia autorizada requerida');return ref;}
 assertCurrent(){this.authorize();if(this.store.accountLedgerCursor(this.owner)!==this.ledgerVersion)throw new DomainError('CONFLICT','Datos financieros cambiaron durante el turno; vuelve a consultar');}
 async portfolio(){this.assertCurrent();this.portfolioValue??=new PortfolioOrchestrator(this.store,this.owner,this.cipher,this.options,this.now).portfolio(this.selection(),false);return this.portfolioValue;}
 async research(assetId:string,signal?:AbortSignal):Promise<ResearchReport>{this.source().validateSelection(this.selection(),assetId);return this.repo().listResearch(assetId,this.selection())[0]??await new SienaAgentOrchestrator(this.store,this.owner,this.cipher,this.options,this.now).research(this.selection(),assetId,false,signal);}
 async run(name:typeof READ_TOOLS[number],raw:unknown={},signal?:AbortSignal):Promise<ToolResult>{
  this.assertCurrent();const input=toolInputSchema.parse(raw),key=chatHash({name,input});if(this.inflight.has(key))return this.inflight.get(key)!;
  const work=this.perform(name,input,signal);let timer:ReturnType<typeof setTimeout>|undefined;
  let onAbort:()=>void=()=>{};const bounded=Promise.race([work,new Promise<ToolResult>((_,reject)=>{onAbort=()=>reject(new DomainError('CONFLICT','Turno cancelado'));if(signal?.aborted)onAbort();else signal?.addEventListener('abort',onAbort,{once:true});timer=setTimeout(()=>reject(new DomainError('VALIDATION_FAILED','Tool timeout')),15000);})]).finally(()=>{clearTimeout(timer);signal?.removeEventListener('abort',onAbort);});this.inflight.set(key,bounded);return bounded;
 }
 private async perform(name:typeof READ_TOOLS[number],raw:unknown={},signal?:AbortSignal):Promise<ToolResult>{
  const input=toolInputSchema.parse(raw);this.authorize();if(signal?.aborted)throw new DomainError('CONFLICT','Turno cancelado');
  const needed=TOOL_MODULE[name];
  if(needed&&!this.modules[needed])return toolOutputSchema.parse({name,state:'UNAVAILABLE',handle:null,data:null,evidence:[],summary:'Este análisis no está habilitado en este servidor.'});
  const key=chatHash({name,input});if(this.cache.has(key))return this.cache.get(key)!;
  if(this.calls.length>=CHAT_LIMITS.maxToolCalls)throw new DomainError('VALIDATION_FAILED','Límite de tools');
  // Claim before await so parallel requests share the same total limit.
  const call={name,inputHash:chatHash(input),outputHash:chatHash(null),state:'ERROR'};this.calls.push(call);
  let result:ToolResult;const sectionEvidence:ToolResult['evidence']=[];
  try{let data:unknown=null,state:ToolResult['state']='READY',reference:Reference|null=null,timestamp:string|null=this.now().toISOString(),origin:ToolResult['evidence'][number]['origin']='LOCAL_LEDGER';
   if(['getPortfolio','getPosition','getPortfolioAllocation','getPortfolioRisk'].includes(name)){const p=await this.portfolio();timestamp=p.createdAt;state=p.dataQualityState==='READY'?'READY':'PARTIAL';reference={kind:'portfolio',id:p.id};if(name==='getPosition'){const asset=this.resolve(input.handle,'asset');data=p.positions.filter(x=>x.assetId===asset.id);}else data=name==='getPortfolio'?{id:p.id,selection:p.selection,analytics:p.analytics,risk:p.risk,positions:p.positions.slice(0,input.limit),warnings:p.warnings,missingCriticalData:p.missingCriticalData}:name==='getPortfolioAllocation'?p.analytics:p.risk;}
   else if(['getAssetResearch','getMarketQuote','getHistoricalPrices','getTechnicalAnalysis','getFundamentals','getRecentResearch'].includes(name)){reference=this.resolve(input.handle,'asset');const r=await this.research(reference.id,signal);if(Object.values(r.sections).some(s=>s.meta.origin==='MOCK_TEST_DATA'))throw new DomainError('VALIDATION_FAILED','Mocks no disponibles en runtime');timestamp=r.createdAt;for(const [sectionName,section] of Object.entries(r.sections)){if(section.meta.origin==='UNAVAILABLE')continue;const effective=section.meta.effectiveAt?new Date(section.meta.effectiveAt).toISOString():section.meta.retrievedAt;sectionEvidence.push({id:`research:${r.id}:${sectionName}`,source:section.meta.source??'SIENA',reference:`${r.id}:${sectionName}`,timestamp:effective,freshness:effective&&this.now().getTime()-Date.parse(effective)>(sectionName==='fundamentals'?180*86400000:36*3600000)?'STALE':section.meta.state,origin:section.meta.origin==='MOCK_TEST_DATA'?'UNAVAILABLE':section.meta.origin});}if(name==='getRecentResearch'){data=this.repo().listResearch(reference.id,this.selection()).slice(0,input.limit).map(r=>({id:r.id,createdAt:r.createdAt,dataQualityState:r.dataQualityState,recommendation:r.recommendation}));}
    else if(name==='getAssetResearch'){data={id:r.id,identity:r.identity,availability:Object.fromEntries(Object.entries(r.sections).map(([k,v])=>[k,v.meta])),profile:r.sections.profile.data,strategy:r.sections.strategy.data,thesis:r.sections.thesis.data,missingCriticalData:r.missingCriticalData};state=r.dataQualityState==='READY'?'READY':'PARTIAL';}
    else {const key=name==='getTechnicalAnalysis'?'technical':name==='getFundamentals'?'fundamentals':'history',s=r.sections[key];if(s.meta.origin==='MOCK_TEST_DATA')throw new DomainError('VALIDATION_FAILED','Mocks no disponibles en runtime');data=name==='getMarketQuote'?{kind:'EOD_REFERENCE',latest:r.sections.history.data?.prices.at(-1)??null,currency:r.identity.quoteCurrency,listing:r.identity.originalMarket,adjustment:'UNKNOWN',intraday:false}:name==='getHistoricalPrices'?s.data:s.data;timestamp=s.meta.effectiveAt?new Date(s.meta.effectiveAt).toISOString():null;origin=s.meta.origin==='UNAVAILABLE'?'UNAVAILABLE':'CACHED_LIVE_DATA';state=s.meta.state==='UNAVAILABLE'?'UNAVAILABLE':s.meta.state==='READY'?'READY':'PARTIAL';if(name==='getHistoricalPrices'&&r.sections.history.data)data={...r.sections.history.data,prices:r.sections.history.data.prices.slice(-input.limit)};}
   } else if(name==='getInvestmentThesis'||name==='getThesisHistory'){reference=this.resolve(input.handle,'thesis');const value=new ThesisOrchestrator(this.store,this.owner,this.cipher,this.options,this.now).read(this.selection(),reference.id);timestamp=value.thesis.updatedAt;data=name==='getThesisHistory'?value.revisions.slice(-input.limit):{thesis:value.thesis,lastRevision:value.revisions.at(-1)??null};}
   else if(name==='getOpportunity'){reference=this.resolve(input.handle,'opportunity');const run=this.repo().opportunity(reference.runId!,this.selection(),reference.id);data=run.validatedOutput.results.find(r=>r.opportunityId===reference!.id);timestamp=run.createdAt;state='PARTIAL';origin='CACHED_LIVE_DATA';}
   else if(name==='getSavedOpportunities'){data=this.repo().saved(this.selection()).slice(0,input.limit);}
   else if(name==='getMonitoringEvents'){const rows=this.context.entry.monitoringEventId?[this.store.monitoring.event(this.owner,this.context.entry.monitoringEventId,this.cipher)]:this.store.monitoring.history(this.owner,this.cipher);data=rows.filter(r=>selectionKey(r.event.selection)===selectionKey(this.selection())).slice(0,input.limit).map(r=>({event:r.event,userState:r.userState}));}
   else if(name==='getMonitoringRules'){data=new MonitoringOrchestrator(this.store,this.owner,this.cipher,this.options,this.now).list().filter(r=>selectionKey(r.rule.selection)===selectionKey(this.selection())).slice(0,input.limit);}
   else if(name==='getInvestmentProposals'){data=this.repo().listProposals().filter(p=>selectionKey(p.selection)===selectionKey(this.selection())).slice(0,input.limit);}
   if(data===null)state='UNAVAILABLE';const handle=reference?this.issue(reference):null;
   result=toolOutputSchema.parse({name,state,handle,data:data===undefined?null:JSON.parse(JSON.stringify(data)),evidence:[{id:`tool:${this.calls.length}:${name}`,source:'SIENA_AUTHORIZED_SERVICE',reference:handle??name,timestamp,freshness:timestamp&&this.now().getTime()-Date.parse(timestamp)>36*3600000?'STALE':state==='READY'?'READY':state==='UNAVAILABLE'?'UNAVAILABLE':'PARTIAL',origin}],summary:state==='UNAVAILABLE'?'Datos no disponibles':name==='getMarketQuote'?'Referencia EOD; no precio ejecutable intraday':`${name}: ${state}`});
  }catch(e){if(e instanceof DomainError&&['FORBIDDEN','NOT_FOUND'].includes(e.code))throw e;result=toolOutputSchema.parse({name,state:'ERROR',handle:null,data:null,evidence:[],summary:e instanceof DomainError?e.message:'Servicio no disponible'});}
  if(sectionEvidence.length)result={...result,evidence:[...result.evidence,...sectionEvidence].slice(0,30)};
  const bytes=Buffer.byteLength(JSON.stringify(result));if(bytes>CHAT_LIMITS.maxPayload||this.bytes+bytes>CHAT_LIMITS.maxTotalPayload){result={...result,state:'UNAVAILABLE',data:null,evidence:[],summary:'Payload excede límite; acota la consulta'};}else this.bytes+=bytes;
  call.outputHash=chatHash(result);call.state=result.state;this.cache.set(key,result);return result;
 }
}
