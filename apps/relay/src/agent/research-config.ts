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

export function thesisFromEnv(env: NodeJS.ProcessEnv, store: RelayStore, shared?: ResearchOptions | null): ResearchOptions | null {
  if (env.SIENA_AGENT_THESIS_MODE !== 'development' || env.NODE_ENV === 'production') return null;
  return shared ?? { market: null, ai: agentAIFromEnv(env), model: env.SIENA_AGENT_AI_MODEL ?? null, dataOrigin: 'LIVE_DATA' };
}

export function thesisBudgetFromEnv(env:NodeJS.ProcessEnv){
 const limit=(key:string,fallback:number,max:number)=>{const n=Number(env[key]??fallback);return Number.isInteger(n)&&n>0?Math.min(n,max):fallback;};
 return {inputTokenBudget:limit('SIENA_AGENT_THESIS_INPUT_TOKENS',7000,7000),contextBudget:limit('SIENA_AGENT_THESIS_CONTEXT_TOKENS',5000,5000),outputTokenBudget:limit('SIENA_AGENT_THESIS_OUTPUT_TOKENS',2000,2000)};
}

export function scoutFromEnv(env:NodeJS.ProcessEnv,store:RelayStore,shared?:ResearchOptions|null):ResearchOptions|null {
 if(env.SIENA_AGENT_SCOUT_MODE!=='development'||env.NODE_ENV==='production')return null;
 return shared??{market:developmentMarketFromEnv(env,store),ai:agentAIFromEnv(env),model:env.SIENA_AGENT_AI_MODEL??null,dataOrigin:'LIVE_DATA'};
}

export function monitoringFromEnv(env:NodeJS.ProcessEnv,store:RelayStore,shared?:ResearchOptions|null):ResearchOptions|null{if(env.SIENA_AGENT_MONITORING_MODE!=='development'||env.NODE_ENV==='production')return null;return shared??{market:developmentMarketFromEnv(env,store),ai:agentAIFromEnv(env),model:env.SIENA_AGENT_AI_MODEL??null,dataOrigin:'LIVE_DATA'};}
