import { AgentProviderError, UnconfiguredAgentAIProvider } from '@siena/domain';
import { aiPaused } from '../ai-quota';
import type { RelayStore } from '../store';
import type { ResearchOptions } from './research-orchestrator';

/** One account-authoritative gate for every Agent model call, including calls after routing. */
export function agentAIAllowed(store: RelayStore, owner: string): boolean {
  const user = store.user(owner);
  return !!user && !user.disabled_at && user.ai_cloud !== 0 && user.ai_blocked !== 1 && !aiPaused(store);
}

export function enforceAgentAI<T extends ResearchOptions>(options: T, store: RelayStore, owner: string): T {
  if (!agentAIAllowed(store, owner)) return { ...options, ai: new UnconfiguredAgentAIProvider(), model: null };
  const provider = options.ai;
  return { ...options, ai: { id: provider.id, generateStructured: (request) => {
    // Permissions may change between opening the page, tools, and inference.
    if (!agentAIAllowed(store, owner)) return Promise.reject(new AgentProviderError('NOT_CONFIGURED', provider.id));
    return provider.generateStructured(request);
  } } };
}
