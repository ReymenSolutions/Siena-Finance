import { monitoringRuleSchema,monitoringOutcomeSchema,monitoringEvidenceSchema } from './monitoring-schemas';
import type { MonitoringRule,MonitoringOutcome,MonitoringEvidence,MonitoringContext } from './monitoring-schemas';
/** Adapters supply authorized normalized facts. This evaluator has no AI or IO dependency. */
export interface MonitoringFacts { context?:MonitoringContext; evidence:MonitoringEvidence[]; signal?:boolean|null; signalReason?:string; requiresReview?:boolean; unavailableReason?:string; }
export function evaluateMonitoring(raw:MonitoringRule,facts:MonitoringFacts,at:string):MonitoringOutcome {
 const r=monitoringRuleSchema.parse(raw),now=Date.parse(at);if(!Number.isFinite(now))throw new Error('Invalid evaluation clock');
 const evidence=facts.evidence.map(e=>monitoringEvidenceSchema.parse(e));
 let usedEvidence=evidence.slice(-100);
 const out=(state:MonitoringOutcome['state'],reason:string,value:number|null=null,capability:MonitoringOutcome['capability']='AVAILABLE')=>monitoringOutcomeSchema.parse({state,reason,context:facts.context??null,evidence:usedEvidence,effectiveAt:evidence.filter(e=>e.effectiveAt&&Date.parse(e.effectiveAt)<=now).map(e=>e.effectiveAt!).sort().at(-1)??null,value,capability});
 if(r.ruleType==='EARNINGS_UPCOMING')return out('UNAVAILABLE','Earnings capability unavailable in current provider',null,'UNAVAILABLE');
 if(evidence.some(e=>e.origin==='MOCK_TEST_DATA'))return out('UNAVAILABLE','Test evidence is forbidden in runtime',null,'UNAVAILABLE');
 if(r.ruleType==='THESIS_REVIEW_DUE')return out(now>=Date.parse(r.config.dueAt!)?'TRIGGERED':'NOT_TRIGGERED','Explicit review date; age alone does not invalidate thesis');
 const valid=evidence.filter(e=>e.effectiveAt&&Date.parse(e.effectiveAt)<=now&&Date.parse(e.retrievedAt)<=now&&e.origin!=='UNAVAILABLE');
 if(r.ruleType==='DATA_STALE'){
  if(!valid.length)return out('UNAVAILABLE','Timestamp unavailable; missing is not stale',null,'UNAVAILABLE');
  const newest=[...valid].sort((a,b)=>a.effectiveAt!.localeCompare(b.effectiveAt!)).at(-1)!;const stale=now-Date.parse(newest.effectiveAt!)>r.freshnessRequirements.maxAgeSeconds*1000||newest.freshness==='STALE';
  return out(stale?'TRIGGERED':'NOT_TRIGGERED','Data age exceeds explicit freshness requirement');
 }
 if(facts.requiresReview)return out('REQUIRES_USER_REVIEW',facts.signalReason??'Qualitative evidence requires user review',null,'PARTIAL');
 if(facts.unavailableReason)return out('UNAVAILABLE',facts.unavailableReason,null,'UNAVAILABLE');
 if(!valid.length)return out('UNAVAILABLE','Compatible dated evidence unavailable',null,'UNAVAILABLE');
 const compatiblePrices=valid.filter(e=>e.unit==='price'&&e.currency===r.config.currency&&e.listing===r.config.listing&&e.value!==null&&e.value>0&&['LIVE_DATA','CACHED_LIVE_DATA'].includes(e.origin));
 const freshnessInputs=['PRICE_ABOVE','PRICE_BELOW','PRICE_CHANGE_PCT','DRAWDOWN'].includes(r.ruleType)?[...compatiblePrices].sort((a,b)=>a.effectiveAt!.localeCompare(b.effectiveAt!)).slice(-1):valid;
 if(freshnessInputs.some(e=>e.freshness==='STALE'||now-Date.parse(e.effectiveAt!)>r.freshnessRequirements.maxAgeSeconds*1000))return out('STALE','Evidence stale; prior episode remains unchanged',null,'PARTIAL');
 if(valid.some(e=>e.freshness==='UNAVAILABLE'))return out('UNAVAILABLE','Required evidence unavailable',null,'UNAVAILABLE');
 if(['PRICE_ABOVE','PRICE_BELOW','PRICE_CHANGE_PCT','DRAWDOWN'].includes(r.ruleType)){
  const prices=valid.filter(e=>e.unit==='price'&&e.currency===r.config.currency&&e.listing===r.config.listing&&e.value!==null&&e.value>0&&['LIVE_DATA','CACHED_LIVE_DATA'].includes(e.origin)).sort((a,b)=>a.effectiveAt!.localeCompare(b.effectiveAt!));
  const latest=prices.at(-1);if(!latest)return out('UNAVAILABLE','Compatible real EOD price required',null,'UNAVAILABLE');
  usedEvidence=[latest];let value=latest.value!,triggered=false;
  if(r.ruleType==='PRICE_ABOVE')triggered=value>r.config.threshold!;
  else if(r.ruleType==='PRICE_BELOW')triggered=value<r.config.threshold!;
  else {
   const start=Date.parse(latest.effectiveAt!)-r.config.windowDays*86400000;
   const baseline=prices.filter(p=>Date.parse(p.effectiveAt!)<=start).at(-1);
   if(!baseline)return out('UNAVAILABLE','Explicit comparison window lacks a baseline',null,'PARTIAL');
   // Unknown adjustment cannot certify returns/drawdown across corporate actions.
   if(prices.filter(p=>Date.parse(p.effectiveAt!)>=Date.parse(baseline.effectiveAt!)).some(p=>p.source==='fmp-basic-development'||p.adjustment!=='ADJUSTED'))return out('UNAVAILABLE','Corporate-action compatible adjusted prices required for variation/drawdown',null,'PARTIAL');
   const peak=r.ruleType==='DRAWDOWN'?Math.max(...prices.filter(p=>Date.parse(p.effectiveAt!)>=start).map(p=>p.value!),baseline.value!):baseline.value!;
   usedEvidence=[baseline,latest,...(r.ruleType==='DRAWDOWN'?[prices.find(p=>p.value===peak)!].filter(Boolean):[])];
   value=r.ruleType==='DRAWDOWN'?(peak-latest.value!)/peak*100:(latest.value!-peak)/peak*100;
   triggered=r.ruleType==='DRAWDOWN'?value>=r.config.threshold!:r.config.threshold!>=0?value>=r.config.threshold!:value<=r.config.threshold!;
  }
  return out(triggered?'TRIGGERED':'NOT_TRIGGERED','EOD condition observed; no exact intraday crossing claimed',value,'PARTIAL');
 }
 if(facts.signal===undefined||facts.signal===null)return out('UNAVAILABLE','Deterministic compatible input unavailable',null,'PARTIAL');
 return out(facts.signal?'TRIGGERED':'NOT_TRIGGERED',facts.signalReason??'Deterministic condition evaluated',valid[0]?.value??null,valid.some(e=>e.freshness==='PARTIAL'||e.origin==='USER_REPORTED')?'PARTIAL':'AVAILABLE');
}
export interface MonitoringEpisode { state:'UNKNOWN'|'NOT_TRIGGERED'|'TRIGGERED';episode:number; }
export function monitoringTransition(previous:MonitoringEpisode,outcome:MonitoringOutcome){
 if(!['TRIGGERED','NOT_TRIGGERED'].includes(outcome.state))return {next:previous,transition:null};
 if(outcome.state==='TRIGGERED'&&previous.state!=='TRIGGERED')return {next:{state:'TRIGGERED' as const,episode:previous.episode+1},transition:previous.episode?'TRIGGERED_AGAIN' as const:'TRIGGERED' as const};
 if(outcome.state==='NOT_TRIGGERED'&&previous.state==='TRIGGERED')return {next:{state:'NOT_TRIGGERED' as const,episode:previous.episode},transition:'RESOLVED' as const};
 return {next:{...previous,state:outcome.state as 'NOT_TRIGGERED'|'TRIGGERED'},transition:null};
}
