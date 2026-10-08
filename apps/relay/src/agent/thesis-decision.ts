import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { thesisReviewRequestSchema, thesisReviewRunSchema, thesisContentSchema, thesisRevisionSchema, investmentThesisRowSchema, projectThesisContent, DomainError } from '@siena/domain';
import type { RelayStore } from '../store';
import type { EvidenceCipher } from './repository';
import type { ThesisOrchestrator } from './thesis-orchestrator';
import { commitThesisRevision } from './thesis-commit';
export const thesisDecisionSchema = z.object({ selection: thesisReviewRequestSchema.shape.selection, thesisId: z.string(), runId: z.string(), expectedHeadRevisionId: z.string(), decision: z.enum(['ACCEPTED','REJECTED']), reason: z.string().min(1).max(4000) }).strict();
export function decideThesisSuggestion(store: RelayStore, owner: string, cipher: EvidenceCipher, agent: ThesisOrchestrator, raw: unknown, at: string) {
  const input = thesisDecisionSchema.parse(raw), { thesis } = agent.read(input.selection,input.thesisId), stored = store.agentRun(owner,input.runId);
  if (!stored) throw new DomainError('NOT_FOUND','Review no encontrado');
  const run = thesisReviewRunSchema.parse(JSON.parse(cipher.open(stored.body)));
  if (run.userId !== owner || run.thesisId !== thesis.id || run.headRevisionId !== input.expectedHeadRevisionId) throw new DomainError('FORBIDDEN','Review incompatible');
  const key = `thesis.decision.${owner}.${run.id}`, old = store.setting(key);
  if (old) { const decision = JSON.parse(cipher.open(old)); if (decision.decision !== input.decision) throw new DomainError('CONFLICT','Decisión inmutable'); return {decision,thesis}; }
  const decision={runId:run.id,thesisId:thesis.id,decision:input.decision,reason:input.reason,at,userId:owner};
  const persist=()=>store.setSetting(key,cipher.seal(JSON.stringify(decision)),at);
  let final = thesis;
  if (input.decision === 'ACCEPTED') {
    if (thesis.thesisDetails?.headRevisionId !== run.headRevisionId) throw new DomainError('CONFLICT','Head cambió; conserva sugerencia y compara');
    if(Date.parse(at)-Date.parse(run.createdAt)>15*60000||Date.parse(at)<Date.parse(run.createdAt))throw new DomainError('CONFLICT','Reevaluación stale; vuelve a revisar');
    if (!run.ai || run.aiState !== 'READY' || !run.ai.suggestedChanges.length) throw new DomainError('VALIDATION_FAILED','Sin cambios AI validados');
    const next = thesisContentSchema.parse({...thesis.thesisDetails.content,...Object.fromEntries(run.ai.suggestedChanges.map((c)=>[c.field,c.value]))});
    const revisionId=randomUUID(), revision=thesisRevisionSchema.parse({id:revisionId,workspaceId:thesis.workspaceId,thesisId:thesis.id,revisionNumber:thesis.thesisDetails.contentVersion+1,previousVersion:thesis.thesisDetails.contentVersion,newVersion:thesis.thesisDetails.contentVersion+1,parentRevisionId:run.headRevisionId,previousContent:thesis.thesisDetails.content,newContent:next,reason:input.reason,changeOrigin:'AI_SUGGESTED',evidenceRefs:run.evidence,researchRunId:run.evidence.find((e)=>e.type==='RESEARCH'||e.type==='FUNDAMENTAL_METRIC'||e.type==='TECHNICAL_METRIC')?.runId??null,portfolioRunId:run.evidence.find((e)=>e.type==='PORTFOLIO_CONTEXT')?.runId??null,reevaluationRunId:run.id,aiInvolvement:'SUGGESTED',provider:run.provider,model:run.model,promptVersion:run.promptVersion,createdBy:thesis.createdBy,createdAt:at,updatedAt:at,version:1,deletedAt:null,originDeviceId:null});
    const row=investmentThesisRowSchema.parse({...thesis,...projectThesisContent(next,thesis.currency),updatedAt:at,version:thesis.version+1,thesisDetails:{...thesis.thesisDetails,content:next,headRevisionId:revisionId,contentVersion:revision.newVersion}});
    final=commitThesisRevision(store,owner,cipher,{selection:input.selection,expectedHeadRevisionId:run.headRevisionId,thesis:row,revision,reactivate:false},true,persist).thesis;
  }
  if(input.decision==='REJECTED')persist(); store.audit('THESIS_SUGGESTION_DECIDED',at,{userId:owner}); return {decision,thesis:final};
}
