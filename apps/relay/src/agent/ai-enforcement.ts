import { AgentProviderError, UnconfiguredAgentAIProvider } from '@siena/domain';
import { aiPaused, monthKey } from '../ai-quota';
import type { RelayStore } from '../store';
import type { ResearchOptions } from './research-orchestrator';

/** One account-authoritative gate for every Agent model call, including calls after routing. */
export function agentAIAllowed(store: RelayStore, owner: string): boolean {
  const user = store.user(owner);
  return !!user && !user.disabled_at && user.ai_cloud !== 0 && user.ai_blocked !== 1 && !aiPaused(store);
}

/**
 * Wraps the provider of an Agent module: nothing is sent when the account's AI is off, and every real inference that
 * returns usage is added once to the administrative token aggregates (`ai_tokens`, per month and model). A call that
 * fails has no usage to report: it is not counted as zero or retried here, the module records it as UNKNOWN. Cache
 * hits never reach the provider, so they add nothing. This is the Agent's own accounting: the legacy assistant keeps
 * its separate per-user quota (`ai_usage`), the two are not merged.
 */
export function enforceAgentAI<T extends ResearchOptions>(options: T, store: RelayStore, owner: string, now: () => Date = () => new Date()): T {
  if (!agentAIAllowed(store, owner)) return { ...options, ai: new UnconfiguredAgentAIProvider(), model: null };
  const provider = options.ai;
  return { ...options, ai: { id: provider.id, generateStructured: (request) => {
    // Permissions may change between opening the page, tools, and inference.
    if (!agentAIAllowed(store, owner)) return Promise.reject(new AgentProviderError('NOT_CONFIGURED', provider.id));
    return provider.generateStructured(request).then((result) => {
      store.addAiTokens(monthKey(now(), 'America/Mexico_City'), result.usage.model, result.usage.inputTokens, result.usage.outputTokens);
      return result;
    });
  } } };
}
