import { advancedSeriesSchema } from './advanced-schemas';
import type { AdvancedSeries } from './advanced-schemas';
import { portfolioReportSchema,investmentRiskPolicySchema } from './portfolio-schemas';
import { evaluatePortfolioRisk } from './risk-engine';
import { decidePortfolio } from './decision-engine';
import { researchReportSchema } from './research-schemas';
import { researchQuality } from './research-policy';
export interface ReturnObservation {start:string;end:string;value:number}
/** All facts carry knowledge time; valid-time alone is not point-in-time evidence. */
export interface TemporalFact<T=unknown>{kind:'PRICE'|'THESIS'|'FUNDAMENTAL'|'PORTFOLIO'|'POLICY'|'RESEARCH'|'MAPPING';knownAt:string;effectiveAt:string;publishedAt?:string;value:T}
export function historicalContext<T>(facts:readonly TemporalFact<T>[],asOf:string){return facts.filter(f=>[f.knownAt,f.effectiveAt,f.publishedAt??f.knownAt].every(d=>Number.isFinite(Date.parse(d))&&Date.parse(d)<=Date.parse(asOf)));}
export function historicalReturns(raw:AdvancedSeries,asOf:string,allowMocks=false):{state:'READY'|'UNAVAILABLE';returns:ReturnObservation[];reasons:string[]}{
 const s=advancedSeriesSchema.parse(raw),reasons:string[]=[];
 if(!s.identityVerified||Date.parse(s.mappingKnownAt)>Date.parse(asOf))reasons.push('IDENTITY_NOT_KNOWN_AT_CUT');
 if(s.origin==='MOCK_TEST_DATA'&&!allowMocks)reasons.push('TEST_DATA_FORBIDDEN');
 if(!s.corporateActionContext||['UNKNOWN','UNADJUSTED'].includes(s.adjustment))reasons.push('ADJUSTMENT_OR_CORPORATE_CONTEXT_UNAVAILABLE');
 if(s.basis==='TOTAL_RETURN'&&s.adjustment!=='TOTAL_RETURN_ADJUSTED'||s.basis==='PRICE_RETURN'&&s.adjustment!=='SPLIT_ADJUSTED')reasons.push('RETURN_BASIS_MISMATCH');
 const observations=s.observations.filter(o=>o.date<=asOf.slice(0,10)&&Date.parse(o.knownAt)<=Date.parse(asOf));
 if(s.currency!==s.baseCurrency&&observations.some(o=>o.fx===null||o.fxKnownAt===null||Date.parse(o.fxKnownAt)>Date.parse(asOf)))reasons.push('COMPATIBLE_HISTORICAL_FX_UNAVAILABLE');
 if(reasons.length)return {state:'UNAVAILABLE',returns:[],reasons};
 return {state:'READY',returns:observations.slice(1).map((o,i)=>({start:observations[i]!.date,end:o.date,value:Number(o.price)/Number(observations[i]!.price)*(s.currency===s.baseCurrency?1:Number(o.fx)/Number(observations[i]!.fx))-1})),reasons:[]};
}
export function alignReturns(a:readonly ReturnObservation[],b:readonly ReturnObservation[]){const map=new Map(b.map(v=>[`${v.start}/${v.end}`,v.value]));return a.flatMap(v=>map.has(`${v.start}/${v.end}`)?[{start:v.start,end:v.end,a:v.value,b:map.get(`${v.start}/${v.end}`)!}]:[]);}
export function seriesCompatible(a:AdvancedSeries,b:AdvancedSeries){return a.basis===b.basis&&a.baseCurrency===b.baseCurrency&&a.frequency===b.frequency;}
export function economicGroupingKey(assetId:string,identity:{isin:string|null;originalMarket:string;originalTicker:string;underlyingCurrency:string}|null,verified:boolean){return verified&&identity?identity.isin??`${identity.originalMarket}:${identity.originalTicker}:${identity.underlyingCurrency}`:`ASSET:${assetId}`;}
/** Reconstruct gates from preserved contemporaneous facts, never current mutable ledger rows. */
export function reconstructDecisionAt(facts:readonly TemporalFact[],candidate:unknown,asOf:string){const known=historicalContext(facts,asOf),portfolio=known.filter(f=>f.kind==='PORTFOLIO').sort((a,b)=>b.knownAt.localeCompare(a.knownAt))[0];if(!portfolio)return {state:'UNAVAILABLE',decision:null};const report=portfolioReportSchema.parse(portfolio.value);if(Date.parse(report.createdAt)>Date.parse(asOf))return {state:'UNAVAILABLE',decision:null};const policy=known.filter(f=>f.kind==='POLICY').sort((a,b)=>b.knownAt.localeCompare(a.knownAt))[0];if(policy)report.policy=investmentRiskPolicySchema.parse(policy.value);report.risk=evaluatePortfolioRisk(report);const evidence=['portfolio:summary',...report.risk.hardRules.map(r=>`risk:${r}`)];for(const f of known.filter(f=>f.kind==='RESEARCH')){const r=researchReportSchema.safeParse(f.value);if(r.success&&!researchQuality(r.data).missing.length&&Date.parse(r.data.createdAt)<=Date.parse(asOf)&&Object.values(r.data.sections).every(s=>s.meta.origin!=='MOCK_TEST_DATA'&&(!s.meta.retrievedAt||Date.parse(s.meta.retrievedAt)<=Date.parse(asOf))))evidence.push(`research:${r.data.identity.assetId}:complete`);}return {state:'READY',decision:decidePortfolio(candidate,report,evidence)};}
