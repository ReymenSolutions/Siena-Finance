import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { setAiPaused } from '../src/ai-quota';
import { RelayStore } from '../src/store';
import { agentAIAllowed, enforceAgentAI } from '../src/agent/ai-enforcement';
const stores: RelayStore[] = [];
afterEach(() => stores.splice(0).forEach(s => s.close()));
describe('shared Siena Agent AI enforcement', () => {
  it.each(['opt-out', 'blocked', 'paused', 'disabled', 'missing'])('prevents all provider calls for %s while preserving market/config', async reason => {
    const store = new RelayStore(':memory:'); stores.push(store);
    store.insertUser({id:'alice',email:'alice@example.com',name:'Alice',passwordHash:'unused',role:'MEMBER',personalSpace:'personal',at:'2026-10-08T12:00:00.000Z'});
    if(reason==='opt-out')store.updateUser('alice',{aiCloud:false});
    if(reason==='blocked')store.updateUser('alice',{aiBlocked:true});
    if(reason==='disabled')store.updateUser('alice',{disabledAt:'2026-10-08T12:00:00.000Z'});
    if(reason==='paused')setAiPaused(store,true,'2026-10-08T12:00:00.000Z');
    const generate = vi.fn(), owner=reason==='missing'?'unknown':'alice';
    const config=enforceAgentAI({market:null,ai:{id:'test',generateStructured:generate},model:'test',dataOrigin:'LIVE_DATA' as const},store,owner);
    expect(agentAIAllowed(store,owner)).toBe(false);expect(config.ai.id).toBe('unconfigured');expect(config.market).toBeNull();
    await expect(config.ai.generateStructured({operation:'quickQuestion',promptVersion:'test',system:'test',context:'test',budget:{inputTokenBudget:100,contextBudget:50,outputTokenBudget:20},outputSchema:z.string()})).rejects.toThrow();
    expect(generate).not.toHaveBeenCalled();
  });
  it('rechecks permissions at inference time after configuration was constructed',async()=>{
    const store=new RelayStore(':memory:');stores.push(store);store.insertUser({id:'alice',email:'alice@example.com',name:'Alice',passwordHash:'unused',role:'MEMBER',personalSpace:'personal',at:'2026-10-08T12:00:00.000Z'});
    const generate=vi.fn();const config=enforceAgentAI({market:null,ai:{id:'test',generateStructured:generate},model:'test',dataOrigin:'LIVE_DATA' as const},store,'alice');
    setAiPaused(store,true,'2026-10-08T12:00:00.000Z');
    await expect(config.ai.generateStructured({operation:'quickQuestion',promptVersion:'test',system:'test',context:'test',budget:{inputTokenBudget:100,contextBudget:50,outputTokenBudget:20},outputSchema:z.string()})).rejects.toThrow();expect(generate).not.toHaveBeenCalled();
  });
});
