import { chatRunSchema } from './chat';
import { advancedRunSchema } from '../investments/intelligence/advanced-schemas';
import { monitoringEventBodySchema,monitoringInterpretationSchema } from '../investments/intelligence/monitoring-schemas';
import { opportunityRunSchema } from '../investments/intelligence/scout-schemas';
import { thematicRunSchema } from '../investments/intelligence/thematic-run';
import { thesisReviewRunSchema } from '../investments/intelligence/thesis-engine';
import { z } from 'zod';
import { investmentProposalSchema } from '../investments/intelligence/schemas';
import { portfolioProposalSchema, portfolioRunSchema } from '../investments/intelligence/portfolio-schemas';
import { researchRunSchema } from '../investments/intelligence/research-schemas';
import { AGENT_OPERATIONS, agentBudgetSchema } from './ai-provider';
import { marketInstantSchema } from '../market/intelligence-provider';
import { ANALYSIS_STATES, brokerageSelectionSchema, proposalOutputSchema, proposalSnapshotSchema } from '../investments/intelligence/schemas';

export const agentRunSchema = z.object({
  id: z.string().min(1).max(64), userId: z.string().min(1).max(64),
  selection: brokerageSelectionSchema, operation: z.enum(AGENT_OPERATIONS),
  state: z.enum(ANALYSIS_STATES), promptVersion: z.string().min(1).max(80),
  provider: z.string().min(1).max(80), model: z.string().min(1).max(120),
  budget: agentBudgetSchema,
  inputSnapshot: proposalSnapshotSchema,
  /** Structured candidate only. Raw vendor messages/headers are never persisted. */
  rawOutput: proposalOutputSchema.nullable(), validatedOutput: proposalOutputSchema.nullable(),
  riskOverrides: z.array(z.string().min(1).max(500)).max(20),
  inputTokens: z.number().int().nonnegative().max(1000000),
  outputTokens: z.number().int().nonnegative().max(1000000),
  cachedTokens: z.number().int().nonnegative().max(1000000),
  estimatedCostUsd: z.number().finite().nonnegative().nullable(),
  latencyMs: z.number().int().nonnegative(), retryCount: z.number().int().min(0).max(5),
  createdAt: marketInstantSchema,
}).strict().superRefine((r, ctx) => {
  // Preserve failed-run telemetry even if upstream exceeded the requested budget.
  if (r.state === 'READY' && (r.inputTokens > r.budget.inputTokenBudget || r.outputTokens > r.budget.outputTokenBudget)) ctx.addIssue({ code: 'custom', path: ['budget'], message: 'Ready run cannot exceed token budget' });
  if (r.state === 'READY' && r.validatedOutput === null) ctx.addIssue({ code: 'custom', path: ['validatedOutput'], message: 'Ready execution needs validated output' });
  if (r.state !== 'READY' && r.validatedOutput !== null) ctx.addIssue({ code: 'custom', path: ['validatedOutput'], message: 'Incomplete execution cannot have recommendation' });
  if (r.validatedOutput !== null && r.validatedOutput.currentPrice !== r.inputSnapshot.price) ctx.addIssue({ code: 'custom', path: ['validatedOutput'], message: 'Price must match snapshot' });
});
export type AgentRun = z.infer<typeof agentRunSchema>;

/** Additive decoder; legacy AgentRun remains unchanged. Research cannot become a proposal. */
export const monitoringInterpretationRunSchema=z.object({schemaVersion:z.literal(6),kind:z.literal('MONITORING_INTERPRETATION'),id:z.string(),userId:z.string(),eventId:z.string(),selection:brokerageSelectionSchema,inputSnapshot:monitoringEventBodySchema,validatedOutput:monitoringInterpretationSchema.nullable(),usage:z.object({provider:z.string(),model:z.string(),inputTokens:z.number().int().nonnegative(),outputTokens:z.number().int().nonnegative(),cachedTokens:z.number().int().nonnegative(),estimatedCostUsd:z.number().nullable(),latencyMs:z.number().nonnegative()}).nullable(),validation:z.string(),promptVersion:z.string(),model:z.string().nullable(),createdAt:marketInstantSchema}).strict();
export const versionedAgentRunSchema = z.union([advancedRunSchema,chatRunSchema,monitoringInterpretationRunSchema,opportunityRunSchema,agentRunSchema, researchRunSchema, portfolioRunSchema, thesisReviewRunSchema, thematicRunSchema]);

export const versionedInvestmentProposalSchema = z.union([investmentProposalSchema, portfolioProposalSchema]);
export type VersionedInvestmentProposal = z.infer<typeof versionedInvestmentProposalSchema>;
