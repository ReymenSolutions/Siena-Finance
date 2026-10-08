import { investmentThesisRowSchema, thesisRevisionSchema, thesisReviewRunSchema, thesisContentSchema, thesisThematicEvidence, projectThesisContent, uuidv7Generator } from '@siena/domain';
import type { InvestmentThesis, ThesisContent, InvestmentThesisRevision, SienaServices, AccessContext } from '@siena/domain';
import { agentCall, isPaired } from './shortcuts-relay';
export async function saveThesisContent(services: SienaServices, ctx: AccessContext, thesis: InvestmentThesis, content: ThesisContent, reason: string, reactivate: boolean, remote=true) {
  if(content.thematicResearch?.input.sources.some((s)=>s.origin==='MOCK_TEST_DATA')||content.thematicResearch?.candidates.some((c)=>c.researchEvidence?.origin==='MOCK_TEST_DATA'))throw new Error('Evidencia de pruebas rechazada');
  if (!remote) return services.investmentIntelligence.commitThesis(ctx,{thesisId:thesis.id,expectedHeadRevisionId:thesis.thesisDetails?.headRevisionId??null,content,reason,reactivate});
  if(!await isPaired())throw new Error('Conexión requerida; borrador conservado');
  if(!thesis.thesisDetails)throw new Error('Importa baseline legacy antes de editar');
  const at=new Date().toISOString(), id=uuidv7Generator.next(), d=thesis.thesisDetails;
  const revision=thesisRevisionSchema.parse({id,workspaceId:thesis.workspaceId,thesisId:thesis.id,revisionNumber:d.contentVersion+1,previousVersion:d.contentVersion,newVersion:d.contentVersion+1,parentRevisionId:d.headRevisionId,previousContent:d.content,newContent:thesisContentSchema.parse(content),reason,reactivation:reactivate,changeOrigin:'USER_EDIT',evidenceRefs:thesisThematicEvidence(content,thesis.assetId,at),researchRunId:null,portfolioRunId:null,reevaluationRunId:null,aiInvolvement:'NONE',provider:null,model:null,promptVersion:null,createdBy:ctx.userId,createdAt:at,updatedAt:at,version:1,deletedAt:null,originDeviceId:null});
  const row=investmentThesisRowSchema.parse({...thesis,...projectThesisContent(content,thesis.currency),updatedAt:at,version:thesis.version+1,thesisDetails:{...d,content,headRevisionId:id,contentVersion:d.contentVersion+1}});
  if(!thesis.accountId)throw new Error('Selecciona una cuenta BROKERAGE para confirmación remota WATCHLIST');
  const result=await agentCall<{thesis:unknown;revision:unknown}>('/thesis/commit',{selection:{workspaceId:thesis.workspaceId,accountIds:[thesis.accountId],baseCurrency:thesis.currency},expectedHeadRevisionId:d.headRevisionId,thesis:row,revision,reactivate});
  const confirmed=investmentThesisRowSchema.parse(result.thesis) as InvestmentThesis;await servicesStore(services,ctx,confirmed,thesisRevisionSchema.parse(result.revision) as InvestmentThesisRevision);return confirmed;
}
// Public services expose their authorized restore boundary rather than a raw local store.
async function servicesStore(services:SienaServices,ctx:AccessContext,thesis:InvestmentThesis,revision:InvestmentThesisRevision){const backup=await services.backup.createBackup(ctx);await services.backup.restoreBackup(ctx,{...backup,data:{...backup.data,investmentTheses:backup.data.investmentTheses.map((t)=>t.id===thesis.id?thesis:t),investmentThesisRevisions:[...backup.data.investmentThesisRevisions.filter((r)=>r.id!==revision.id),revision]}});}
export async function reviewThesis(thesis:InvestmentThesis,useAI:boolean,operation:'REEVALUATE'|'SUGGEST'|'COMPARE'='REEVALUATE',compareRevisionIds?:[string,string]){
  if(!thesis.accountId||!thesis.thesisDetails)throw new Error('Tesis requiere baseline y selección BROKERAGE');
  const response=await agentCall<{run:unknown}>('/thesis/review',{selection:{workspaceId:thesis.workspaceId,accountIds:[thesis.accountId],baseCurrency:thesis.currency},thesisId:thesis.id,expectedHeadRevisionId:thesis.thesisDetails.headRevisionId,useAI,operation,...(compareRevisionIds?{compareRevisionIds}:{})});const run=thesisReviewRunSchema.parse(response.run);if(run.evidence.some((e)=>e.origin==='MOCK_TEST_DATA'))throw new Error('Evidencia mock rechazada');return run;
}
export async function decideThesis(thesis:InvestmentThesis,runId:string,decision:'ACCEPTED'|'REJECTED',reason:string){return agentCall('/thesis/decision',{selection:{workspaceId:thesis.workspaceId,accountIds:[thesis.accountId],baseCurrency:thesis.currency},thesisId:thesis.id,expectedHeadRevisionId:thesis.thesisDetails?.headRevisionId,runId,decision,reason});}
