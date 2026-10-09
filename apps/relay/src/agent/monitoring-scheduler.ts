import type { RelayStore } from '../store';
import type { EvidenceCipher } from './repository';
import type { ResearchOptions } from './research-orchestrator';
import { MonitoringOrchestrator } from './monitoring-orchestrator';
/** Timer only wakes SQLite work. No AI is reachable from this worker. */
export class MonitoringScheduler {
 private running=false;
 constructor(private readonly store:RelayStore,private readonly cipher:EvidenceCipher,private readonly options:ResearchOptions,private readonly now:()=>Date=()=>new Date(),private readonly timeZone='America/Mexico_City',private readonly sendPush?: (message:{to:string;title:string;body:string;data:Record<string,string>})=>Promise<void>){}
 async tick(){if(this.running)return;this.running=true;try{
  const jobs=this.store.monitoring.due(this.now().toISOString());
  jobs.sort((a,b)=>{const rank=(owner:string,id:string)=>{const r=this.store.monitoring.rule(owner,id,this.cipher);return r?.severity==='CRITICAL'?0:r?.thesisId?1:['PORTFOLIO_CONCENTRATION','RISK_LIMIT','CASH_RESERVE'].includes(r?.ruleType??'')?2:r?.ruleType==='SAVED_OPPORTUNITY_CHANGED'?4:3;};return rank(a.owner,a.rule_id)-rank(b.owner,b.rule_id);});
  for(const job of jobs){const rule=this.store.monitoring.rule(job.owner,job.rule_id,this.cipher),user=this.store.user(job.owner);if(!user||user.disabled_at||!rule||!rule.enabled||rule.deletedAt){this.store.monitoring.park(job.owner,job.rule_id,this.now().toISOString());continue;}try{await new MonitoringOrchestrator(this.store,job.owner,this.cipher,this.options,this.now,this.timeZone).check(job.rule_id,'SCHEDULED_BACKGROUND_CHECK',true);}catch{/* Sanitized failure/retry state already persisted. */}}

  if(this.sendPush)for(const delivery of this.store.monitoring.pendingPush(this.now().toISOString())){
   const user=this.store.user(delivery.owner);if(!user||user.disabled_at){const at=this.now().toISOString(),token=this.store.monitoring.claimPush(delivery.owner,delivery.event_id,delivery.channel,at);if(token)this.store.monitoring.finishPush(delivery.owner,delivery.event_id,delivery.channel,token,at,'UNAVAILABLE');continue;}
   if(delivery.channel==='PUSH'){this.store.monitoring.expandPush(delivery.owner,delivery.event_id,this.now().toISOString());continue;}
   const at=this.now().toISOString(),token=this.store.monitoring.claimPush(delivery.owner,delivery.event_id,delivery.channel,at);if(!token)continue;
   const device=this.store.monitoring.pushDevices(delivery.owner).find(d=>delivery.channel===`PUSH:${d.id}`),{event}=this.store.monitoring.event(delivery.owner,delivery.event_id,this.cipher),prefs=this.store.monitoring.preferences(delivery.owner),rule=this.store.monitoring.rule(delivery.owner,event.ruleId,this.cipher);
   if(!prefs.push||!rule||!rule.enabled||rule.deletedAt||rule.muted||rule.snoozedUntil&&rule.snoozedUntil>at||event.assetId&&prefs.mutedAssets.includes(event.assetId)){this.store.monitoring.finishPush(delivery.owner,delivery.event_id,delivery.channel,token,at,'SUPPRESSED');continue;}
   if(!device){this.store.monitoring.finishPush(delivery.owner,delivery.event_id,delivery.channel,token,at,'UNAVAILABLE');continue;}
   this.store.audit('MONITORING_DELIVERY_ATTEMPT',at,{userId:delivery.owner});
   try{await this.sendPush({to:device.push_token,title:'Siena',body:'Tienes una alerta de inversiones para revisar.',data:{url:`siena://investment/monitoring/event/${event.eventId}`}});this.store.monitoring.finishPush(delivery.owner,delivery.event_id,delivery.channel,token,at,'ACCEPTED_NOT_CONFIRMED');}
   catch{this.store.monitoring.finishPush(delivery.owner,delivery.event_id,delivery.channel,token,at,delivery.attempts>=2?'UNAVAILABLE':'RETRY');}
  }
 }finally{this.running=false;}}
 start(){const timer=setInterval(()=>void this.tick().catch(()=>undefined),60000);timer.unref();void this.tick().catch(()=>undefined);return ()=>clearInterval(timer);}
}
