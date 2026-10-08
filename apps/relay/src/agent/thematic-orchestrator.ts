import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { brokerageSelectionSchema,thematicInputSchema,thematicAISchema,thematicReportSchema,thematicRunSchema,selectionKey,analyzeThematic,validateThematicAI,researchRunSchema,portfolioRunSchema,DomainError,AgentProviderError } from '@siena/domain';
import type { ResearchReport,PortfolioReport,AgentUsage } from '@siena/domain';
import type { RelayStore } from '../store';
import type { EvidenceCipher } from './repository';
import type { ResearchOptions } from './research-orchestrator';
import { PortfolioOrchestrator } from './portfolio-orchestrator';
import { PersonalAccountDataSource } from './account-data-source';
export const thematicRequestSchema=z.object({selection:brokerageSelectionSchema,input:thematicInputSchema,portfolioRunId:z.string().nullable().optional()}).strict();
import { THEMATIC_PROMPT_VERSION, THEMATIC_SYSTEM } from './prompts/thematic-v1';
export { THEMATIC_PROMPT_VERSION } from './prompts/thematic-v1';

export class ThematicOrchestrator{
 constructor(private readonly store:RelayStore,private readonly owner:string,private readonly cipher:EvidenceCipher,private readonly options:ResearchOptions,private readonly now:()=>Date=()=>new Date(),private readonly budget={inputTokenBudget:7000,contextBudget:5000,outputTokenBudget:2000}){}
 async analyze(raw:unknown,useAI:boolean,signal?:AbortSignal){
  const request=thematicRequestSchema.parse(raw),source=new PersonalAccountDataSource(this.store,this.owner,this.cipher.open);source.validateSelection(request.selection);
  for(const assetId of request.input.assetIds)source.validateSelection(request.selection,assetId);
  if(request.input.sources.some((s)=>s.origin==='MOCK_TEST_DATA'))throw new DomainError('VALIDATION_FAILED','Fixtures no disponibles en runtime');
  // User sources may cite primary material but are never independently verified by this API.
  const input={...request.input,sources:request.input.sources.map((s)=>({...s,verification:'USER_REPORTED' as const,origin:'LIVE_DATA' as const}))};
  const at=this.now().toISOString(),runs=this.store.agentRecentRuns(this.owner),research:ResearchReport[]=[];
  for(const stored of runs){const r=researchRunSchema.safeParse(JSON.parse(this.cipher.open(stored.body)));if(r.success&&Date.parse(r.data.createdAt)<=Date.parse(at)&&r.data.userId===this.owner&&selectionKey(r.data.selection)===selectionKey(request.selection)&&request.input.assetIds.includes(r.data.assetId)&&!research.some((v)=>v.identity.assetId===r.data.assetId))research.push(r.data.validatedOutput);}
  let portfolio:PortfolioReport|null=null;
  if(request.portfolioRunId){const stored=this.store.agentRun(this.owner,request.portfolioRunId),p=stored?portfolioRunSchema.safeParse(JSON.parse(this.cipher.open(stored.body))):null;if(!p?.success||p.data.userId!==this.owner||p.data.selection.workspaceId!==request.selection.workspaceId||JSON.stringify([...p.data.selection.accountIds].sort())!==JSON.stringify([...request.selection.accountIds].sort()))throw new DomainError('NOT_FOUND','Portfolio fuera de selección');if(Date.parse(p.data.createdAt)<=Date.parse(at)&&p.data.validatedOutput.cursor===this.store.accountLedgerCursor(this.owner)&&Date.parse(at)-Date.parse(p.data.createdAt)<=15*60000)portfolio=p.data.validatedOutput;}
  if(!request.portfolioRunId)portfolio=await new PortfolioOrchestrator(this.store,this.owner,this.cipher,this.options,this.now).portfolio(request.selection,false);
  const id=randomUUID(),report=analyzeThematic(input,research,portfolio,id,at),inputReport=structuredClone(report);let usage:AgentUsage|null=null;
  if(useAI){
   if(this.options.ai.id==='unconfigured')report.aiState='UNAVAILABLE';
   else{try{
    const context=JSON.stringify({input,candidates:report.candidates,portfolio:report.thematicPortfolio,relations:report.relations,bottlenecks:report.bottlenecks,missingData:report.missingData});
    if(context.length>this.budget.contextBudget*3)throw new AgentProviderError('BUDGET_EXCEEDED',this.options.ai.id);
    const cached=runs.flatMap((r)=>{const parsed=thematicRunSchema.safeParse(JSON.parse(this.cipher.open(r.body)));return parsed.success&&parsed.data.userId===this.owner&&parsed.data.promptVersion===THEMATIC_PROMPT_VERSION&&parsed.data.provider===this.options.ai.id&&parsed.data.model===this.options.model&&parsed.data.validatedOutput.aiState==='READY'&&Date.parse(parsed.data.createdAt)<=Date.parse(at)&&Date.parse(at)-Date.parse(parsed.data.createdAt)<=15*60000&&JSON.stringify(parsed.data.input)===JSON.stringify(input)&&JSON.stringify(parsed.data.selection)===JSON.stringify(request.selection)&&JSON.stringify(parsed.data.inputReport.candidates)===JSON.stringify(report.candidates)&&JSON.stringify(parsed.data.inputReport.thematicPortfolio)===JSON.stringify(report.thematicPortfolio)?[parsed.data]:[];})[0];
    if(cached){report.aiSummary=cached.validatedOutput.aiSummary;report.aiHypotheses=cached.validatedOutput.aiHypotheses;report.counterarguments=cached.validatedOutput.counterarguments;report.nextResearchSteps=cached.validatedOutput.nextResearchSteps;report.aiState='READY';report.aiOrigin='CACHED_LIVE_DATA';usage={provider:this.options.ai.id,model:this.options.model??'unknown',inputTokens:0,outputTokens:0,cachedTokens:0,estimatedCostUsd:0,latencyMs:0};}
    else{const result=await this.options.ai.generateStructured({operation:'thesisReview',promptVersion:THEMATIC_PROMPT_VERSION,system:THEMATIC_SYSTEM,context,budget:this.budget,outputSchema:thematicAISchema,...(signal?{signal}:{})});usage=result.usage;if(usage.inputTokens>this.budget.inputTokenBudget||usage.outputTokens>this.budget.outputTokenBudget)throw new AgentProviderError('BUDGET_EXCEEDED',this.options.ai.id);const validated=validateThematicAI(result.output,report);report.aiSummary=validated.summary;report.aiHypotheses=validated.hypotheses;report.counterarguments=validated.counterarguments;report.nextResearchSteps=validated.nextResearchSteps;report.aiState='READY';report.aiOrigin='LIVE_DATA';}
   }catch{report.aiState='ERROR';report.aiOrigin='UNAVAILABLE';report.aiSummary=null;report.aiHypotheses=[];}}
  }
  if(useAI){report.auditRunId=id;const run=thematicRunSchema.parse({schemaVersion:4,kind:'THEMATIC_RESEARCH_RUN',id,userId:this.owner,selection:request.selection,input,inputReport,validatedOutput:report,promptVersion:THEMATIC_PROMPT_VERSION,provider:this.options.ai.id,model:usage?.model??this.options.model,usage:usage?{inputTokens:usage.inputTokens,outputTokens:usage.outputTokens,cachedTokens:usage.cachedTokens,estimatedCostUsd:usage.estimatedCostUsd}:null,createdAt:at});this.store.insertAgentRun(this.owner,id,at,this.cipher.seal(JSON.stringify(run)));}
  return thematicReportSchema.parse(report);
 }
}
