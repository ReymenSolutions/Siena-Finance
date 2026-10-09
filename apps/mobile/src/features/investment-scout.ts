import { scoutReportSchema,scoutRequestSchema,versionedInvestmentProposalSchema,selectionKey } from '@siena/domain';
import type { ScoutRequest,ScoutReport } from '@siena/domain';
import { agentCall } from './shortcuts-relay';
export async function runScout(request:ScoutRequest,mode:'screen'|'analyze'|'enrich',runId:string|null,idempotencyKey:string):Promise<ScoutReport>{
 const body={request:scoutRequestSchema.parse(request),runId,idempotencyKey};
 const response=await agentCall<{report:unknown}>(`/opportunities/${mode}`,body);const report=scoutReportSchema.parse(response.report);
 if(selectionKey(report.request.selection)!==selectionKey(request.selection)||report.results.some(c=>c.evidenceRefs.some(e=>e.origin==='MOCK_TEST_DATA')))throw new Error('Scout de otra selección o datos de prueba');return report;
}
export async function scoutHandoff(report:ScoutReport,opportunityId:string,accountId:string){return agentCall<{portfolioRunId:string;assetId:string;accountId:string}>('/opportunities/handoff',{request:report.request,runId:report.id,opportunityId,accountId});}
export async function createScoutProposal(report:ScoutReport,handoff:{portfolioRunId:string;assetId:string;accountId:string}){const response=await agentCall<{proposal:unknown}>('/portfolio/proposals',{selection:report.request.selection,runId:handoff.portfolioRunId,assetId:handoff.assetId,accountId:handoff.accountId,idempotencyKey:`scout:${handoff.portfolioRunId}:${handoff.accountId}:${handoff.assetId}`});return versionedInvestmentProposalSchema.parse(response.proposal);}

let actionSequence=0;
export function newScoutActionKey(){return `${new Date().toISOString()}-${++actionSequence}`;}
