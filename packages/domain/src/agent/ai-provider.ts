import { z } from 'zod';
import { AgentProviderError } from '../market/intelligence-provider';

export const AGENT_OPERATIONS = ['stockAnalysis', 'positionAnalysis', 'portfolioAnalysis', 'thesisReview', 'opportunityScout', 'quickQuestion', 'deepResearch', 'monitoringInterpretation', 'advancedExplanation'] as const;
export type AgentOperation = (typeof AGENT_OPERATIONS)[number];
export const agentBudgetSchema = z.object({
  inputTokenBudget: z.number().int().min(1).max(100000),
  outputTokenBudget: z.number().int().min(1).max(32000),
  contextBudget: z.number().int().min(1).max(100000),
}).strict().refine((b) => b.contextBudget <= b.inputTokenBudget, 'Context cannot exceed input budget');
export type AgentBudget = z.infer<typeof agentBudgetSchema>;
export interface AgentUsage {
  readonly provider: string;
  readonly model: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedTokens: number;
  readonly estimatedCostUsd: number | null;
  readonly latencyMs: number;
}
export interface AgentAIRequest<T> {
  readonly operation: AgentOperation;
  readonly promptVersion: string;
  readonly system: string;
  /** Only a compact, already-authorized context. No raw credentials or ledger rows. */
  readonly context: string;
  readonly budget: AgentBudget;
  readonly outputSchema: z.ZodType<T>;
  readonly signal?: AbortSignal;
}
/** Distinct from quick-entry AIProvider and relay AiEngine; no tool loop in Foundation. */
export interface AgentAIProvider {
  readonly id: string;
  generateStructured<T>(request: AgentAIRequest<T>): Promise<{ output: T; usage: AgentUsage }>;
}
/** Fail closed until configured. Merely opening a future Agent UI must never call this. */
export class UnconfiguredAgentAIProvider implements AgentAIProvider {
  readonly id = 'unconfigured';
  generateStructured<T>(_request: AgentAIRequest<T>): Promise<{ output: T; usage: AgentUsage }> {
    return Promise.reject(new AgentProviderError('NOT_CONFIGURED', this.id));
  }
}
