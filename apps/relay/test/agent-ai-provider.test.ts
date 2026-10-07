import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { agentAIFromEnv, AnthropicAgentProvider } from '../src/agent/anthropic-provider';
import type { AgentTransport, AgentTransportInput } from '../src/agent/anthropic-provider';
import type { AgentAIRequest } from '@siena/domain';
const schema = z.object({ answer: z.string() }).strict();
const request: AgentAIRequest<{ answer: string }> = { operation: 'quickQuestion', promptVersion: 'v1', system: 'Authorized compact research context only.', context: 'Fixture question', outputSchema: schema, budget: { inputTokenBudget: 100, outputTokenBudget: 50, contextBudget: 40 } };
function setup() {
  let generated = 0; let counted = 0; let time = 100;
  let counts = { inputTokens: 60, contextTokens: 20 };
  let response = { output: { answer: 'Fixture' } as unknown, stopReason: 'end_turn', inputTokens: 60, outputTokens: 12, cachedTokens: 10 };
  let sent: AgentTransportInput | null = null;
  const transport: AgentTransport = { count: async () => { counted++; return counts; }, generate: async (input) => { generated++; sent = input; time += 10; return response; } };
  const provider = new AnthropicAgentProvider('fixture-key', 'fixture-model', transport, () => time);
  return { provider, setCounts: (v: typeof counts) => { counts = v; }, setResponse: (v: Partial<typeof response>) => { response = { ...response, ...v }; }, generated: () => generated, counted: () => counted, sent: () => sent };
}
describe('separate Siena Agent AI transport', () => {
  it('returns schema-validated output and usage with explicit model/prompt/output cap', async () => {
    const e = setup(); const result = await e.provider.generateStructured(request);
    expect(result.output).toEqual({ answer: 'Fixture' });
    expect(result.usage).toMatchObject({ model: 'fixture-model', inputTokens: 60, outputTokens: 12, cachedTokens: 10, latencyMs: 10, estimatedCostUsd: null });
    expect(e.sent()).toMatchObject({ maxTokens: 50, context: request.context }); expect(e.sent()!.system).toContain('quickQuestion; prompt v1');
    expect(e.generated()).toBe(1);
  });
  it('preflights exact context/input counts and never generates when either budget is exceeded', async () => {
    const e = setup(); e.setCounts({ inputTokens: 60, contextTokens: 41 });
    await expect(e.provider.generateStructured(request)).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED' });
    e.setCounts({ inputTokens: 101, contextTokens: 20 });
    await expect(e.provider.generateStructured(request)).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED' }); expect(e.generated()).toBe(0);
  });
  it('rejects invalid budgets before transport and validates actual token usage including cache', async () => {
    const e = setup();
    await expect(e.provider.generateStructured({ ...request, budget: { ...request.budget, contextBudget: 101 } })).rejects.toMatchObject({ code: 'INVALID_DATA' }); expect(e.counted()).toBe(0);
    e.setResponse({ inputTokens: 101 }); await expect(e.provider.generateStructured(request)).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED' });
  });
  it('rejects malformed output, refusals and truncation with no retries', async () => {
    const e = setup(); e.setResponse({ output: { answer: 'Fixture', apiKey: 'secret' } });
    await expect(e.provider.generateStructured(request)).rejects.toMatchObject({ code: 'INVALID_DATA' });
    e.setResponse({ stopReason: 'refusal' }); await expect(e.provider.generateStructured(request)).rejects.toMatchObject({ code: 'REFUSED' });
    e.setResponse({ stopReason: 'max_tokens' }); await expect(e.provider.generateStructured(request)).rejects.toMatchObject({ code: 'TRUNCATED' }); expect(e.generated()).toBe(3);
  });
  it('handles cancellation before generation and strips transport secrets/errors', async () => {
    const e = setup(); await expect(e.provider.generateStructured({ ...request, signal: AbortSignal.abort() })).rejects.toMatchObject({ code: 'CANCELLED' }); expect(e.counted()).toBe(0);
    const transport: AgentTransport = { count: async () => { throw new Error('apiKey=secret vendor body'); }, generate: async () => { throw new Error('never'); } };
    const p = new AnthropicAgentProvider('fixture-key', 'fixture-model', transport);
    await expect(p.generateStructured(request)).rejects.toMatchObject({ code: 'UNAVAILABLE', message: 'Provider anthropic-siena-agent: UNAVAILABLE' });
  });
  it('requires separate explicit key/model and does not reuse legacy configuration implicitly', async () => {
    const p = agentAIFromEnv({ ANTHROPIC_API_KEY: 'legacy-key' }); expect(p.id).toBe('unconfigured');
    await expect(p.generateStructured(request)).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
    expect(agentAIFromEnv({ SIENA_AGENT_AI_KEY: 'fixture-key', SIENA_AGENT_AI_MODEL: 'fixture-model' }).id).toBe('anthropic-siena-agent');
  });
});
