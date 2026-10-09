import { useEffect,useRef } from 'react';
import { AppState } from 'react-native';
import { useSession } from '../data/session';
import { agentCall,isPaired } from './shortcuts-relay';
import { monitoringHistory } from './investment-monitoring';
import type { MonitoringRule } from '@siena/domain';
/** Relay owns global events; foreground checks never invoke AI or vendors. */
export function MonitoringForeground(){const session=useSession(),ref=useRef(session);useEffect(()=>{ref.current=session;});const ready=session.status==='ready'&&session.workspace?.kind==='PERSONAL'&&!!session.account;
 useEffect(()=>{if(!ready)return;let stopped=false,busy=false;const run=async()=>{const s=ref.current;if(stopped||busy||s.status!=='ready'||!s.ctx||!s.workspace||!await isPaired())return;busy=true;try{const {rules}=await agentCall<{rules:{rule:MonitoringRule;operational:{nextDueAt:string}|null}[]}>('/monitoring/rules',{});for(const item of rules.filter(r=>r.rule.workspaceId===s.workspace!.id&&r.rule.enabled&&!r.rule.deletedAt&&(!r.operational||r.operational.nextDueAt<=new Date().toISOString())).slice(0,5)){if(stopped)break;await agentCall('/monitoring/check',{ruleId:item.rule.id,mode:'APP_FOREGROUND_CHECK',fetchMarket:false});}await monitoringHistory(s.workspace.id);}catch{/* Optional/degraded relay mode; no local promotion or AI fallback. */}finally{busy=false;}};void run();const timer=setInterval(()=>{if(AppState.currentState==='active')void run();},60000),sub=AppState.addEventListener('change',state=>{if(state==='active')void run();});return ()=>{stopped=true;clearInterval(timer);sub.remove();};},[ready,session.account?.id]);return null;}
