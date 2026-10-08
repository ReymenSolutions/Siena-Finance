import type { RelayStore } from '../store';
import { developmentMarketFromEnv } from '../market-data/fmp-basic';
import { agentAIFromEnv } from './anthropic-provider';
import type { ResearchOptions } from './research-orchestrator';

/** Evaluation is an explicit opt-in; never infer commercial rights from free provider keys. */
export function researchFromEnv(env: NodeJS.ProcessEnv, store: RelayStore): ResearchOptions | null {
  if (env.SIENA_AGENT_RESEARCH_MODE !== 'development' || env.NODE_ENV === 'production') return null;
  return { market: developmentMarketFromEnv(env, store), ai: agentAIFromEnv(env), model: env.SIENA_AGENT_AI_MODEL ?? null, dataOrigin: 'LIVE_DATA' };
}

/** Portfolio evaluation has a separate opt-in and shares the existing provider when available. */
export function portfolioFromEnv(env: NodeJS.ProcessEnv, store: RelayStore, shared?: ResearchOptions | null): ResearchOptions | null {
  if (env.SIENA_AGENT_PORTFOLIO_MODE !== 'development' || env.NODE_ENV === 'production') return null;
  return shared ?? { market: developmentMarketFromEnv(env, store), ai: agentAIFromEnv(env), model: env.SIENA_AGENT_AI_MODEL ?? null, dataOrigin: 'LIVE_DATA' };
}
