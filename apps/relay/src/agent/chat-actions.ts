import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { DomainError, monitoringRuleSchema, savedOpportunitySchema, thesisReviewRunSchema, selectionKey } from '@siena/domain';
import type { RelayStore } from '../store';
import type { EvidenceCipher } from './repository';
import { AgentEvidenceRepository } from './repository';
import { PortfolioOrchestrator } from './portfolio-orchestrator';
import { MonitoringOrchestrator } from './monitoring-orchestrator';
import { ThesisOrchestrator } from './thesis-orchestrator';
import { decideThesisSuggestion } from './thesis-decision';
import type { ResearchOptions } from './research-orchestrator';
import { PersonalAccountDataSource } from './account-data-source';
import { ChatTools } from './chat-tools';
import { prepareChatActionSchema } from './chat-action-schemas';
export { prepareChatActionSchema } from './chat-action-schemas';

/** Which Agent modules this server runs; a chat action only works while its own module does (AI-002). */
export interface ChatActionModules {
 readonly monitoring: boolean;
 readonly portfolio: boolean;
 readonly scout: boolean;
 readonly thesis: boolean;
 /** Asset Research: its reads and analyses inside the chat (AI-002). */
 readonly research: boolean;
}
export const ALL_CHAT_ACTION_MODULES: ChatActionModules = { monitoring: true, portfolio: true, scout: true, thesis: true, research: true };
/** The module an action type belongs to. */
function moduleOf(type: string): keyof ChatActionModules | null {
 if (type === 'CREATE_ALERT' || type === 'CREATE_MONITORING_RULE') return 'monitoring';
 if (type === 'CREATE_PROPOSAL') return 'portfolio';
 if (type === 'SAVE_OPPORTUNITY') return 'scout';
 if (type === 'UPDATE_THESIS') return 'thesis';
 return null;
}
/** Thrown when the chat is asked to use a module that is switched off: the route answers 503 `agent_module_disabled`. */
export class AgentModuleDisabledError extends Error {
 constructor(readonly module: string) {super(`${module} no habilitado`);this.name='AgentModuleDisabledError';}
}
/** No model is given this executor. Prepared payloads are bound to server-derived references. */
export class ChatActions {
 constructor(private readonly store:RelayStore,private readonly owner:string,private readonly cipher:EvidenceCipher,private readonly options:ResearchOptions,private readonly now:()=>Date,private readonly modules:ChatActionModules=ALL_CHAT_ACTION_MODULES){}
 private requireModule(type:string){const m=moduleOf(type);if(m&&!this.modules[m])throw new AgentModuleDisabledError(m);}
 prepare(conversationId:string,version:number,raw:unknown,activeTurn?:string){
  const c=this.store.chat.read(this.owner,conversationId,this.cipher);if(c.version!==version||c.activeTurn&&c.activeTurn!==activeTurn)throw new DomainError('CONFLICT','Refresca antes de preparar');new ChatTools(this.store,this.owner,this.cipher,c.context,this.options,this.now);const input=prepareChatActionSchema.parse(raw),s=c.context.selection;this.requireModule(input.type);if(!s)throw new DomainError('VALIDATION_FAILED','Selección requerida');const at=this.now().toISOString(),repo=new AgentEvidenceRepository(this.store,this.owner,this.cipher);let params:Record<string,unknown>,evidence:string[]=[],expected:Record<string,unknown>={ledgerCursor:this.store.accountLedgerCursor(this.owner),context:c.context,conversationVersion:c.version+(activeTurn?1:0)};
  if(input.type==='CREATE_ALERT'){
   const assetId=c.context.entry.assetId;if(!assetId)throw new DomainError('VALIDATION_FAILED','Selecciona un activo');const a=new PersonalAccountDataSource(this.store,this.owner,this.cipher.open).validateSelection(s,assetId).asset!;
   if(!a.identity||input.currency!==a.identity.underlyingCurrency||input.listing!==a.identity.originalMarket||a.currency!==input.currency)throw new DomainError('CURRENCY_MISMATCH','Listing/moneda original compatibles requeridos; SIC no implica precio MXN');
   const ruleId=randomUUID(),rule=monitoringRuleSchema.parse({schemaVersion:1,id:ruleId,ruleId,workspaceId:s.workspaceId,selection:s,assetId,thesisId:null,accountId:null,ruleType:input.direction,config:{threshold:input.threshold,currency:input.currency,listing:input.listing,referenceId:null,dueAt:null},severity:'WATCH',enabled:true,freshnessRequirements:{maxAgeSeconds:36*3600},sourceProvenance:'USER_CONFIGURED',createdBy:this.owner,createdAt:at,updatedAt:at,version:1,deletedAt:null,originDeviceId:null});params={rule,expectedVersion:0};evidence=[assetId];
  }else if(input.type==='CREATE_MONITORING_RULE'){if(selectionKey(input.commit.rule.selection)!==selectionKey(s))throw new DomainError('FORBIDDEN','Regla fuera de contexto');params=input.commit;const r=this.store.monitoring.rule(this.owner,input.commit.rule.id,this.cipher);expected={...expected,ruleVersion:r?.version??0};}
  else if(input.type==='CREATE_PROPOSAL'){const run=repo.recentPortfolio(s).find(r=>r.id===input.runId);if(!run||!run.validatedOutput.decision?.proposedActions.some(a=>a.assetId===input.assetId&&a.accountId===input.accountId))throw new DomainError('VALIDATION_FAILED','Propuesta requiere decisión validada propia');params={...input,selection:s};evidence=[run.id];expected={...expected,runCreatedAt:run.createdAt,proposal:run.validatedOutput.decision!.proposedActions.find(a=>a.assetId===input.assetId&&a.accountId===input.accountId)};}
  else if(input.type==='SAVE_OPPORTUNITY'){const e=c.context.entry;if(!e.opportunityId||!e.opportunityRunId)throw new DomainError('VALIDATION_FAILED','Selecciona una candidata');const run=repo.opportunity(e.opportunityRunId,s,e.opportunityId),candidate=run.validatedOutput.results.find(r=>r.opportunityId===e.opportunityId)!;const old=repo.saved(s).find(x=>x.assetId===candidate.assetId&&x.category===candidate.category);const saved=savedOpportunitySchema.parse({id:old?.id??randomUUID(),workspaceId:s.workspaceId,assetId:candidate.assetId,category:candidate.category,state:'SAVED',snoozedUntil:null,sourceRunId:run.id,sourceOpportunityId:candidate.opportunityId,note:input.note,createdBy:old?.createdBy??this.owner,createdAt:old?.createdAt??at,updatedAt:at,version:(old?.version??0)+1,deletedAt:null,originDeviceId:old?.originDeviceId??null});params={saved};expected={...expected,savedVersion:old?.version??0};evidence=[run.id];}
  else {const thesisId=c.context.entry.thesisId;if(!thesisId)throw new DomainError('VALIDATION_FAILED','Selecciona una tesis');const t=new ThesisOrchestrator(this.store,this.owner,this.cipher,this.options,this.now).read(s,thesisId),row=this.store.agentRun(this.owner,input.runId),run=row?thesisReviewRunSchema.parse(JSON.parse(this.cipher.open(row.body))):null;if(!run||run.userId!==this.owner||run.thesisId!==thesisId||!run.ai||run.aiState!=='READY'||!run.ai.suggestedChanges.length||run.headRevisionId!==t.thesis.thesisDetails?.headRevisionId)throw new DomainError('VALIDATION_FAILED','Sugerencia validada requerida');params={selection:s,thesisId,runId:run.id,expectedHeadRevisionId:run.headRevisionId,decision:'ACCEPTED',reason:input.reason};evidence=[run.id];expected={...expected,headRevisionId:run.headRevisionId,suggestedChanges:run.ai.suggestedChanges};}
  return this.store.chat.prepare(this.owner,{conversationId,type:input.type,params,expected,evidence,expiresAt:new Date(Date.parse(at)+15*60000).toISOString(),idempotencyKey:randomUUID(),createdAt:at},this.cipher);
 }
 decide(id:string,hash:string,decision:'ACCEPTED'|'REJECTED'){
  const result=this.store.chat.decide(this.owner,id,hash,decision,this.now().toISOString(),this.cipher,p=>{
   this.requireModule(p.type);
   const c=this.store.chat.read(this.owner,p.conversationId,this.cipher);new ChatTools(this.store,this.owner,this.cipher,c.context,this.options,this.now);
   if(this.store.accountLedgerCursor(this.owner)!==p.expected.ledgerCursor||JSON.stringify(c.context)!==JSON.stringify(p.expected.context)||c.version!==p.expected.conversationVersion)throw new DomainError('CONFLICT','Datos/contexto cambiaron; approval invalid');
   const s=c.context.selection!;
   if(p.type==='CREATE_ALERT'||p.type==='CREATE_MONITORING_RULE')return new MonitoringOrchestrator(this.store,this.owner,this.cipher,this.options,this.now).commit(p.params);
   if(p.type==='CREATE_PROPOSAL'){const input=z.object({type:z.literal('CREATE_PROPOSAL'),selection:z.unknown(),runId:z.string(),assetId:z.string(),accountId:z.string()}).strict().parse(p.params);return new PortfolioOrchestrator(this.store,this.owner,this.cipher,this.options,this.now).createProposal({selection:s,runId:input.runId,assetId:input.assetId,accountId:input.accountId,idempotencyKey:p.idempotencyKey});}
   if(p.type==='SAVE_OPPORTUNITY'){const saved=savedOpportunitySchema.parse(p.params.saved);new PersonalAccountDataSource(this.store,this.owner,this.cipher.open).validateSelection(s,saved.assetId);return new AgentEvidenceRepository(this.store,this.owner,this.cipher).savePreparedOpportunity(s,saved,Number(p.expected.savedVersion));}
   if(p.type==='UPDATE_THESIS')return decideThesisSuggestion(this.store,this.owner,this.cipher,new ThesisOrchestrator(this.store,this.owner,this.cipher,this.options,this.now),p.params,this.now().toISOString());
   throw new DomainError('FORBIDDEN','Acción no disponible');
  });this.store.audit(`CHAT_ACTION_${decision}`,this.now().toISOString(),{userId:this.owner});return result;
 }
}
