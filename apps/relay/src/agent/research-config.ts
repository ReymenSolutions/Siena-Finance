import type { RelayStore } from '../store';
import { developmentMarketFromEnv } from '../market-data/fmp-basic';
import { agentAIFromEnv } from './anthropic-provider';
import type { ResearchOptions } from './research-orchestrator';
import type { ChatOptions } from './chat-orchestrator';

/** Module availability is separate from market-data licensing. Both modes are explicit opt-ins.
 * Development flags remain ineffective in production; FMP Basic stays development-only.
 */
export function agentModuleEnabled(env: NodeJS.ProcessEnv, key: string): boolean {
  return env.NODE_ENV === 'production' ? env[key] === 'production' : env[key] === 'development';
}

export function researchFromEnv(env: NodeJS.ProcessEnv, store: RelayStore): ResearchOptions | null {
  if (!agentModuleEnabled(env, 'SIENA_AGENT_RESEARCH_MODE')) return null;
  return { market: developmentMarketFromEnv(env, store), ai: agentAIFromEnv(env), model: env.SIENA_AGENT_AI_MODEL ?? null, dataOrigin: 'LIVE_DATA' };
}

/** Portfolio evaluation has a separate opt-in and shares the existing provider when available. */
export function portfolioFromEnv(env: NodeJS.ProcessEnv, store: RelayStore, shared?: ResearchOptions | null): ResearchOptions | null {
  if (!agentModuleEnabled(env, 'SIENA_AGENT_PORTFOLIO_MODE')) return null;
  return shared ?? { market: developmentMarketFromEnv(env, store), ai: agentAIFromEnv(env), model: env.SIENA_AGENT_AI_MODEL ?? null, dataOrigin: 'LIVE_DATA' };
}

export function thesisFromEnv(env: NodeJS.ProcessEnv, store: RelayStore, shared?: ResearchOptions | null): ResearchOptions | null {
  if (!agentModuleEnabled(env, 'SIENA_AGENT_THESIS_MODE')) return null;
  return shared ?? { market: null, ai: agentAIFromEnv(env), model: env.SIENA_AGENT_AI_MODEL ?? null, dataOrigin: 'LIVE_DATA' };
}

export function thesisBudgetFromEnv(env:NodeJS.ProcessEnv){
 const limit=(key:string,fallback:number,max:number)=>{const n=Number(env[key]??fallback);return Number.isInteger(n)&&n>0?Math.min(n,max):fallback;};
 return {inputTokenBudget:limit('SIENA_AGENT_THESIS_INPUT_TOKENS',7000,7000),contextBudget:limit('SIENA_AGENT_THESIS_CONTEXT_TOKENS',5000,5000),outputTokenBudget:limit('SIENA_AGENT_THESIS_OUTPUT_TOKENS',2000,2000)};
}

export function scoutFromEnv(env:NodeJS.ProcessEnv,store:RelayStore,shared?:ResearchOptions|null):ResearchOptions|null {
 if(!agentModuleEnabled(env, 'SIENA_AGENT_SCOUT_MODE'))return null;
 return shared??{market:developmentMarketFromEnv(env,store),ai:agentAIFromEnv(env),model:env.SIENA_AGENT_AI_MODEL??null,dataOrigin:'LIVE_DATA'};
}

export function monitoringFromEnv(env:NodeJS.ProcessEnv,store:RelayStore,shared?:ResearchOptions|null):ResearchOptions|null{if(!agentModuleEnabled(env, 'SIENA_AGENT_MONITORING_MODE'))return null;return shared??{market:developmentMarketFromEnv(env,store),ai:agentAIFromEnv(env),model:env.SIENA_AGENT_AI_MODEL??null,dataOrigin:'LIVE_DATA'};}

export function advancedFromEnv(env:NodeJS.ProcessEnv,store:RelayStore,shared?:ResearchOptions|null):ResearchOptions|null{if(!agentModuleEnabled(env, 'SIENA_AGENT_ADVANCED_MODE'))return null;return shared??{market:developmentMarketFromEnv(env,store),ai:agentAIFromEnv({...env,SIENA_AGENT_AI_MODEL:(env.SIENA_AGENT_REASONING_MODEL?.trim()||env.SIENA_AGENT_AI_MODEL?.trim())}),model:(env.SIENA_AGENT_REASONING_MODEL?.trim()||env.SIENA_AGENT_AI_MODEL?.trim())??null,dataOrigin:'LIVE_DATA'};}

export function chatFromEnv(env:NodeJS.ProcessEnv,store:RelayStore,shared?:ResearchOptions|null):ChatOptions|null {
 if(!agentModuleEnabled(env, 'SIENA_AGENT_CHAT_MODE'))return null;
 const reasoning=agentAIFromEnv({...env,SIENA_AGENT_AI_MODEL:(env.SIENA_AGENT_REASONING_MODEL?.trim()||env.SIENA_AGENT_AI_MODEL?.trim())});
 // An absent FAST model never falls back to reasoning.
 const fast=agentAIFromEnv({...env,SIENA_AGENT_AI_MODEL:env.SIENA_AGENT_FAST_MODEL??''});
 const bounded=(key:string,fallback:number,max:number)=>{const n=Number(env[key]??fallback);return Number.isInteger(n)&&n>0?Math.min(n,max):fallback;};
 return {domain:{...(shared??{market:developmentMarketFromEnv(env,store),dataOrigin:'LIVE_DATA' as const}),ai:reasoning,model:(env.SIENA_AGENT_REASONING_MODEL?.trim()||env.SIENA_AGENT_AI_MODEL?.trim())??null},fast,reasoning,turnsPerDay:bounded('SIENA_AGENT_CHAT_DAILY_TURNS',20,20),reasoningPerDay:bounded('SIENA_AGENT_CHAT_DAILY_REASONING',5,5),retentionDays:bounded('SIENA_AGENT_CHAT_RETENTION_DAYS',90,365)};
}
