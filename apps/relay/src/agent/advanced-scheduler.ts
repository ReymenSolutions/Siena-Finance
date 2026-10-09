import type { RelayStore } from '../store';
import type { EvidenceCipher } from './repository';
import type { ResearchOptions } from './research-orchestrator';
import { brokerageSelectionSchema } from '@siena/domain';
import { AdvancedIntelligenceOrchestrator } from './advanced-orchestrator';
/** Opt-in daily capture only, no market dispatch, AI, retrospective catch-up or Monitoring table reuse. */
export class AdvancedScheduler {
 private running=false;
 constructor(private readonly store:RelayStore,private readonly cipher:EvidenceCipher,private readonly options:ResearchOptions,private readonly now:()=>Date=()=>new Date()){}
 async tick(){if(this.running)return;this.running=true;try{for(const job of this.store.advanced.due(this.now().toISOString())){const at=this.now().toISOString(),token=this.store.advanced.claim(job.owner,job.selection_key,at);if(!token)continue;try{const selection=brokerageSelectionSchema.parse(JSON.parse(this.cipher.open(job.body)));await new AdvancedIntelligenceOrchestrator(this.store,job.owner,this.cipher,this.options,this.now).capture(selection,{key:job.selection_key,token});}catch{try{this.store.advanced.finish(job.owner,job.selection_key,token,this.now().toISOString(),'UNAVAILABLE');}catch{/* Superseded worker never updates scheduling state. */}}}}finally{this.running=false;}}
 start(){const timer=setInterval(()=>void this.tick().catch(()=>undefined),60000);timer.unref();return ()=>clearInterval(timer);}
}
