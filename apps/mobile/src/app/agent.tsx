import { agentErrorMessage } from '../features/relay-error';
import { useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { agentEntrySchema, conversationContextSchema, uuidv7 } from '@siena/domain';
import type { ConversationContext, PortfolioReport, ChatResponse } from '@siena/domain';
import { useData, useReady } from '../data/session';
import { View } from 'react-native';
import { Banner, Button, Card, Chip, ChipGroup, Input, Row, Screen, Text } from '../ui/primitives';
import { space } from '../ui/theme';
import { Bubble, Collapsible, Suggestions } from '../features/agent-ui';
import { agentCall } from '../features/shortcuts-relay';
import { agentDraft, cachedAgentThread, loadAgentThread, readAgentThread, sendAgentTurn, cancelAgentTurn, prepareAgentAction, decideAgentAction, deleteAgentThread, agentConversations } from '../features/siena-agent';
import type { AgentThread, AgentConversation, AgentPendingAction } from '../features/siena-agent';

const modeLabels:Record<ConversationContext['entry']['mode'],string>={GENERAL_INVESTMENTS:'Inversiones',ASSET_RESEARCH:'Investigación de activo',PORTFOLIO:'Portafolio',THESIS:'Tesis',OPPORTUNITIES:'Oportunidades',MONITORING:'Monitoreo',PROPOSALS:'Propuestas',EDUCATION:'Educación',NAVIGATION:'Navegación'};
const progressLabels:Record<string,string>={routing:'Entendiendo tu consulta',tool_started:'Consultando datos autorizados',tool_completed:'Datos consultados',validation:'Validando evidencia y límites',finalizing:'Finalizando'};
export default function AgentScreen(){
 const s=useReady(),params=useLocalSearchParams<{entry:string;conversationId?:string}>();
 const parsed=agentEntrySchema.safeParse((()=>{try{return JSON.parse(params.entry??'{"source":"HOME"}');}catch{return null;}})());
 const entry=parsed.success?parsed.data:agentEntrySchema.parse({source:'HOME'}),[accounts,setAccounts]=useState<string[]>(()=>entry.accountIds??[]);
 const [draft,setDraft]=useState(()=>entry.initialPrompt??''),[thread,setThread]=useState<AgentThread|null>(null),[online,setOnline]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState<string|null>(null),[progress,setProgress]=useState(''),[history,setHistory]=useState<AgentConversation[]>([]),[threshold,setThreshold]=useState(''),[direction,setDirection]=useState<'PRICE_ABOVE'|'PRICE_BELOW'>('PRICE_BELOW'),[proposalReport,setProposalReport]=useState<PortfolioReport|null>(null),[deletePreview,setDeletePreview]=useState(false);
 const [connecting,setConnecting]=useState(true),[retry,setRetry]=useState(0);
 const controller=useRef<AbortController|null>(null),currentTurn=useRef<string|null>(null),attempt=useRef<{id:string;text:string}|null>(null);
 const {data}=useData(async session=>session.workspace.kind==='PERSONAL'?session.services.finance.snapshot(session.ctx):null,[]);
 const contextText=JSON.stringify(conversationContextSchema.parse({entry:{...entry,workspaceId:s.workspace.id,accountIds:accounts,...(entry.initialPrompt?{initialPrompt:entry.initialPrompt}:{})},selection:accounts.length?{workspaceId:s.workspace.id,accountIds:[...accounts].sort(),baseCurrency:s.workspace.baseCurrency}:null}));
 useEffect(()=>{
  let alive=true;
  const context=JSON.parse(contextText) as ConversationContext;
  void Promise.resolve().then(()=>{
   if(!alive)return;
   setConnecting(true);setOnline(false);setMessage(null);
   setThread(cachedAgentThread(context));setDraft(agentDraft(context)||context.entry.initialPrompt||'');
   return params.conversationId?readAgentThread(params.conversationId):loadAgentThread(context);
  }).then(value=>{if(alive&&value){setThread(value);setOnline(true);setConnecting(false);setMessage(null);}},e=>{if(alive){setThread(cachedAgentThread(context));setOnline(false);setConnecting(false);setMessage(agentErrorMessage(e));}});
  return()=>{alive=false;controller.current?.abort();};
 },[contextText,params.conversationId,retry]);
 async function work(fn:()=>Promise<void>){if(busy)return;setBusy(true);setMessage(null);try{await fn();}catch(e){setMessage(agentErrorMessage(e));}finally{setBusy(false);}}
 function edit(text:string){setDraft(text);agentDraft(JSON.parse(contextText) as ConversationContext,text);}
 async function send(){if(busy||!draft.trim()||!thread||!online||JSON.stringify(thread.conversation.context)!==contextText)return;setBusy(true);setMessage(null);const aborter=new AbortController();controller.current=aborter;const text=draft,id=attempt.current?.text===text?attempt.current.id:uuidv7();attempt.current={id,text};currentTurn.current=id;const timeout=setTimeout(()=>aborter.abort(),95000);
  try{const latest=await readAgentThread(thread.conversation.id);if(latest.conversation.activeTurn&&latest.conversation.activeTurn!==id){setThread(latest);throw new Error('Otro dispositivo tiene un turno activo. Recupera la conversación.');}const result=await sendAgentTurn(latest,id,text,aborter.signal,phase=>setProgress(progressLabels[phase]??'Procesando'));setThread(result);attempt.current=null;edit('');}
  catch(e){setMessage(agentErrorMessage(e));try{const recovered=await readAgentThread(thread.conversation.id);setThread(recovered);if(recovered.messages.some(m=>m.turnId===id&&m.role==='assistant'&&m.state!=='PENDING'))attempt.current=null;}catch{/* Preserve draft and turn ID for idempotent recovery. */}}
  finally{clearTimeout(timeout);setBusy(false);setProgress('');currentTurn.current=null;controller.current=null;}
 }
 async function cancel(){controller.current?.abort();if(thread&&currentTurn.current){try{await cancelAgentTurn(thread.conversation.id,currentTurn.current);}catch{/* Network abort already propagates when connected. */}}}
 function navigate(destination:Extract<ChatResponse['suggestedActions'][number],{type:'NAVIGATE'}>['destination']){if(destination==='RESEARCH'&&entry.assetId)router.push({pathname:'/investment/research/[assetId]',params:{assetId:entry.assetId,accounts:JSON.stringify(accounts)}});else if(destination==='THESIS'&&entry.thesisId)router.push({pathname:'/investment/thesis/[thesisId]',params:{thesisId:entry.thesisId}});else router.push(destination==='RESEARCH'?'/investment/research':destination==='THESIS'?'/investment/thesis':destination==='MONITORING'?'/investment/monitoring':destination==='OPPORTUNITIES'?'/investment/opportunities':'/investment/portfolio');}
 function preview(p:AgentPendingAction){const rule=p.params.rule as {ruleType:string;config:{threshold:number|null;currency:string|null;listing:string|null}}|undefined;const saved=p.params.saved as {category:string;note:string}|undefined;return rule?`${rule.ruleType} · ${rule.config.threshold??'Condición estructurada'} ${rule.config.currency??''} · ${rule.config.listing??''} · Observación al cierre, sin certificar cruces intradía.`:saved?`Guardar candidata · ${saved.category}\n${saved.note}`:p.type==='UPDATE_THESIS'?`Aceptar exclusivamente el diff de redacción validado. ${JSON.stringify(p.expected.suggestedChanges??[])}`:`Crear propuesta de intención: ${JSON.stringify(p.expected.proposal??{})}`;}
 if(s.workspace.kind!=='PERSONAL')return <Screen back title="Siena Agent"><Banner>Siena Agent solo está disponible en tu espacio personal.</Banner></Screen>;
 const brokerage=data?.accounts.filter(a=>a.type==='BROKERAGE'&&!a.archivedAt&&!a.deletedAt)??[];
 const subject=data?.assets.find(a=>a.id===entry.assetId)?.name;
 const hidden=s.prefs.privacy!=='normal';
 const suggestions=entry.assetId?['Analizar este activo','Revisar mi tesis','Ver riesgo en mi portafolio']:entry.source==='PORTFOLIO'?['Analizar mi portafolio','Revisar concentración','Ver propuestas']:['Analizar mi portafolio','Revisar oportunidades','Ver alertas recientes','¿Qué es RSI?'];
 const lastAnswer=[...(thread?.messages??[])].reverse().find(m=>m.role==='assistant'&&m.response)?.response;
 const followUps=lastAnswer?.followUpSuggestions??[];
 const empty=!thread||thread.messages.length===0;
 const composer=<View style={{gap:space.sm}}>
  {busy?<Row style={{justifyContent:'space-between'}}><Text accessibilityRole="text" tone="muted">{progress||'Consultando a Siena…'}</Text><Button label="Cancelar consulta" kind="ghost" onPress={()=>void cancel()}/></Row>:null}
  <Row gap={space.sm} style={{alignItems:'flex-end'}}>
   <View style={{flex:1}}><Input accessibilityLabel="Mensaje para Siena" placeholder="Pregúntale a Siena…" value={draft} multiline onChangeText={edit} editable={!busy}/></View>
   <Button label="Enviar a Siena" busy={busy} disabled={!thread||!online||!draft.trim()} onPress={()=>void send()}/>
  </Row>
 </View>;
 return <Screen back title="Siena Agent" footer={composer}>
  <Card>
   <Text variant="heading">{subject?`Hablas sobre ${subject}`:'Hablas sobre tus inversiones'}</Text>
   <Text variant="caption" tone="muted">Abrir esta pantalla no usa IA. Solo se usa cuando envías un mensaje.</Text>
   {brokerage.length>0?<><Text variant="label" tone="muted">Cuentas que Siena debe considerar</Text><ChipGroup>{brokerage.map(a=><Chip key={a.id} label={a.name} selected={accounts.includes(a.id)} onPress={()=>{if(!busy){const next=accounts.includes(a.id)?accounts.filter(x=>x!==a.id):[...accounts,a.id];setAccounts(next);router.setParams({entry:JSON.stringify({...entry,workspaceId:s.workspace.id,accountIds:next})});setProposalReport(null);}}}/>)}</ChipGroup></>:null}
  </Card>
  {!parsed.success?<Banner tone="warning">No pudimos abrir esta conversación con ese contexto. Vuelve a Inversiones y elige una cuenta.</Banner>:null}
  {connecting?<Banner>Conectando con Siena Agent… tus datos locales siguen disponibles.</Banner>:!online?<Banner>Sin conexión con el servidor. Tus borradores y tu historial siguen guardados; para preguntar necesitas conexión.</Banner>:null}
  {message?<Banner tone="warning">{message}</Banner>:null}
  {empty?<Card><Text>Hola, soy Siena. Puedo revisar tu portafolio, explicarte términos de inversión y ayudarte a vigilar precios. Elige una sugerencia o escribe tu pregunta.</Text></Card>:null}
  {thread?.messages.map(m=><Bubble key={m.id} message={m} hidden={hidden}>{m.response?.suggestedActions.some(a=>a.type!=='PENDING_ACTION')?<ChipGroup>{m.response.suggestedActions.map((a,i)=>a.type==='NAVIGATE'?<Chip key={i} label={a.label} onPress={()=>navigate(a.destination)}/>:a.type==='DRAFT'?<Chip key={i} label={a.label} onPress={()=>edit(a.text)}/>:null)}</ChipGroup>:null}</Bubble>)}
  {thread?.pendingActions.filter(p=>p.status==='PENDING').map(p=><Card key={p.id}><Text variant="heading">Confirmar acción</Text><Text>{hidden?'Vista previa oculta. Desactiva el modo privacidad para revisarla antes de confirmar.':preview(p)}</Text><Text variant="caption" tone="muted">Vence {new Date(p.expiresAt).toLocaleString('es-MX')}. Si cambian tus datos, tendrás que confirmarla de nuevo.</Text><Button label="Confirmar exactamente esta acción" disabled={!online||busy||hidden} onPress={()=>void work(async()=>{await decideAgentAction(p,'ACCEPTED');setThread(await readAgentThread(thread.conversation.id));s.refresh();})}/><Button label="Rechazar acción" kind="secondary" disabled={!online||busy} onPress={()=>void work(async()=>{await decideAgentAction(p,'REJECTED');setThread(await readAgentThread(thread.conversation.id));})}/></Card>)}
  {empty||followUps.length===0?<Suggestions items={suggestions} onPick={edit} disabled={busy} current={draft}/>:<Suggestions items={followUps} onPick={edit} disabled={busy} current={draft}/>}
  {entry.assetId&&accounts.length?<Card><Text variant="heading">Avisarme si el precio cambia</Text><Text variant="caption" tone="muted">Siena prepara la alerta y tú la confirmas antes de que se cree.</Text><ChipGroup>{(['PRICE_BELOW','PRICE_ABOVE'] as const).map(v=><Chip key={v} label={v==='PRICE_BELOW'?'Si baja de':'Si sube de'} selected={direction===v} onPress={()=>setDirection(v)}/>)}</ChipGroup><Input accessibilityLabel="Precio de alerta" value={threshold} onChangeText={setThreshold} keyboardType="decimal-pad" placeholder="Precio, por ejemplo 180"/><Button label="Preparar alerta" disabled={!online||!thread||busy} onPress={()=>void work(async()=>{const a=data?.assets.find(a=>a.id===entry.assetId);if(!a?.identity||!thread)throw new Error('Este activo no tiene su mercado de origen registrado.');setThread(await prepareAgentAction(thread,{type:'CREATE_ALERT',direction,threshold:Number(threshold),currency:a.identity.underlyingCurrency,listing:a.identity.originalMarket}));})}/><Button label="Configurar otra regla" kind="ghost" onPress={()=>router.push('/investment/monitoring/edit')}/></Card>:null}
  {entry.opportunityId?<Button label="Guardar esta oportunidad" kind="secondary" disabled={!online||!thread||busy} onPress={()=>void work(async()=>{if(thread)setThread(await prepareAgentAction(thread,{type:'SAVE_OPPORTUNITY',note:''}));})}/>:null}
  {thread&&accounts.length?<Collapsible title="Propuestas de Siena" hint="Acciones sugeridas a partir de tu último análisis"><Button label="Ver acciones disponibles" kind="secondary" disabled={!online||busy} onPress={()=>void work(async()=>{const r=await agentCall<{reports:PortfolioReport[]}>('/portfolio/history',{selection:thread.conversation.context.selection});setProposalReport(r.reports[0]??null);if(!r.reports.length)setMessage('Primero pídele a Siena que analice tu portafolio; después podrás preparar una propuesta.');})}/>{proposalReport?.decision?.proposedActions.map(a=><Button key={`${a.assetId}:${a.accountId}`} label={`Preparar propuesta: ${a.action}`} disabled={!online||busy} onPress={()=>void work(async()=>setThread(await prepareAgentAction(thread,{type:'CREATE_PROPOSAL',runId:proposalReport.id,assetId:a.assetId,accountId:a.accountId})))}/>)}</Collapsible>:null}
  <Collapsible title="Más opciones" hint="Atajos, conversaciones anteriores y conexión">
   <Button label="Ver portafolio local" kind="secondary" onPress={()=>router.push('/investment/portfolio')}/>
   <Button label="Investigar una acción" kind="secondary" onPress={()=>router.push('/investment/research')}/>
   <Button label="Conversaciones anteriores" kind="secondary" disabled={!online||busy} onPress={()=>void work(async()=>setHistory(await agentConversations()))}/>
   {history.filter(c=>c.context.entry.workspaceId===s.workspace.id).map(c=><Button key={c.id} label={`${modeLabels[c.context.entry.mode]} · ${new Date(c.updatedAt).toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short'})}`} kind="ghost" onPress={()=>{if(busy)return;router.replace({pathname:'/agent',params:{entry:JSON.stringify(c.context.entry),conversationId:c.id}});setAccounts(c.context.selection?.accountIds??[]);}}/>)}
   <Button label="Reintentar conexión" kind="secondary" disabled={busy||connecting} onPress={()=>setRetry(v=>v+1)}/>
   {thread?<><Button label="Eliminar conversación" kind="danger" disabled={!online||busy} onPress={()=>setDeletePreview(true)}/>{deletePreview?<Card><Text>Se borra solo el historial de esta conversación. No cambia tus movimientos, tus inversiones ni el registro de auditoría.</Text><Button label="Confirmar eliminación del historial" kind="danger" disabled={busy} onPress={()=>void work(async()=>{await deleteAgentThread(thread);setThread(null);setDeletePreview(false);attempt.current=null;setMessage('Historial eliminado. Puedes abrir una conversación nueva.');})}/><Button label="Conservar historial" kind="secondary" onPress={()=>setDeletePreview(false)}/></Card>:null}</>:null}
  </Collapsible>
 </Screen>;
}
