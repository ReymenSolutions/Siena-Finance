import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { AGENT_OPERATIONS, AgentProviderError, agentBudgetSchema, UnconfiguredAgentAIProvider } from '@siena/domain';
import type { AgentAIProvider, AgentAIRequest, AgentUsage } from '@siena/domain';

export interface AgentTransportInput { model: string; system: string; context: string; schema: z.ZodType; maxTokens: number }
export interface AgentTransport {
  count(input: AgentTransportInput, signal?: AbortSignal): Promise<{ inputTokens: number; contextTokens: number }>;
  generate(input: AgentTransportInput, signal?: AbortSignal): Promise<{ output: unknown; stopReason: string; inputTokens: number; outputTokens: number; cachedTokens: number }>;
}
/** No legacy prompts, fallback models, tools, autonomous retries or direct HTTP routes. */
function sdkTransport(key: string): AgentTransport {
  const client = new Anthropic({ apiKey: key, maxRetries: 0, timeout: 60_000 });
  return {
    async count(input, signal) {
      const options = signal ? { signal } : {};
      const context = await client.messages.countTokens({ model: input.model, messages: [{ role: 'user', content: input.context }] }, options);
      const complete = await client.messages.countTokens({ model: input.model, system: input.system, messages: [{ role: 'user', content: input.context }], output_config: { format: zodOutputFormat(input.schema) } }, options);
      return { inputTokens: complete.input_tokens, contextTokens: context.input_tokens };
    },
    async generate(input, signal) {
      const response = await client.messages.parse({ model: input.model, system: input.system, messages: [{ role: 'user', content: input.context }], max_tokens: input.maxTokens, output_config: { format: zodOutputFormat(input.schema) } }, signal ? { signal } : {});
      const cachedTokens = response.usage.cache_read_input_tokens ?? 0;
      return { output: response.parsed_output, stopReason: response.stop_reason ?? 'unknown', inputTokens: response.usage.input_tokens + cachedTokens + (response.usage.cache_creation_input_tokens ?? 0), outputTokens: response.usage.output_tokens, cachedTokens };
    },
  };
}
const countsSchema = z.object({ inputTokens: z.number().int().nonnegative(), contextTokens: z.number().int().nonnegative() });
const usageSchema = z.object({ inputTokens: z.number().int().nonnegative(), outputTokens: z.number().int().nonnegative(), cachedTokens: z.number().int().nonnegative() });
export class AnthropicAgentProvider implements AgentAIProvider {
  readonly id = 'anthropic-siena-agent';
  private readonly transport: AgentTransport;
  constructor(key: string, private readonly model: string, transport?: AgentTransport, private readonly now: () => number = Date.now) {
    if (!key || !/^[A-Za-z0-9._:-]{1,120}$/.test(model)) throw new AgentProviderError('NOT_CONFIGURED', this.id);
    this.transport = transport ?? sdkTransport(key);
  }
  async generateStructured<T>(request: AgentAIRequest<T>): Promise<{ output: T; usage: AgentUsage }> {
    if (request.signal?.aborted) throw new AgentProviderError('CANCELLED', this.id);
    const budget = agentBudgetSchema.safeParse(request.budget);
    if (!budget.success || !AGENT_OPERATIONS.includes(request.operation) || !request.promptVersion || request.promptVersion.length > 80 || request.system.length > 100000 || !request.context || request.context.length > 400000) throw new AgentProviderError('INVALID_DATA', this.id);
    const input = { model: this.model, system: `[Siena Agent ${request.operation}; prompt ${request.promptVersion}]\n${request.system}`, context: request.context, schema: request.outputSchema, maxTokens: budget.data.outputTokenBudget };
    const start = this.now();
    try {
      const counted = countsSchema.parse(await this.transport.count(input, request.signal));
      if (counted.contextTokens > budget.data.contextBudget || counted.inputTokens > budget.data.inputTokenBudget) throw new AgentProviderError('BUDGET_EXCEEDED', this.id);
      if (request.signal?.aborted) throw new AgentProviderError('CANCELLED', this.id);
      const response = await this.transport.generate(input, request.signal);
      if (request.signal?.aborted) throw new AgentProviderError('CANCELLED', this.id);
      if (response.stopReason === 'refusal') throw new AgentProviderError('REFUSED', this.id);
      if (response.stopReason === 'max_tokens') throw new AgentProviderError('TRUNCATED', this.id);
      if (response.stopReason !== 'end_turn') throw new AgentProviderError('INVALID_DATA', this.id);
      const usage = usageSchema.parse(response);
      if (usage.inputTokens > budget.data.inputTokenBudget || usage.outputTokens > budget.data.outputTokenBudget || usage.cachedTokens > usage.inputTokens) throw new AgentProviderError('BUDGET_EXCEEDED', this.id);
      const output = request.outputSchema.parse(response.output);
      return { output, usage: { ...usage, provider: this.id, model: this.model, estimatedCostUsd: null, latencyMs: Math.max(0, this.now() - start) } };
    } catch (error) {
      if (request.signal?.aborted) throw new AgentProviderError('CANCELLED', this.id);
      if (error instanceof AgentProviderError) throw error;
      if (error instanceof z.ZodError) throw new AgentProviderError('INVALID_DATA', this.id);
      if (error instanceof Anthropic.APIConnectionTimeoutError) throw new AgentProviderError('TIMEOUT', this.id);
      if (error instanceof Anthropic.RateLimitError) throw new AgentProviderError('RATE_LIMITED', this.id);
      if (error instanceof Anthropic.AuthenticationError) throw new AgentProviderError('NOT_CONFIGURED', this.id);
      throw new AgentProviderError('UNAVAILABLE', this.id);
    }
  }
}
/** Internal only: Agent gets its own explicit model/key config; legacy ClaudeAi untouched. */
export function agentAIFromEnv(env: NodeJS.ProcessEnv): AgentAIProvider {
  return env.SIENA_AGENT_AI_KEY && env.SIENA_AGENT_AI_MODEL ? new AnthropicAgentProvider(env.SIENA_AGENT_AI_KEY, env.SIENA_AGENT_AI_MODEL) : new UnconfiguredAgentAIProvider();
}
