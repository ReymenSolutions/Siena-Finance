import { router } from 'expo-router';
import { agentEntrySchema, conversationContextSchema, chatResponseSchema } from '@siena/domain';
import type { z } from 'zod';
import type { ConversationContext, ChatResponse } from '@siena/domain';
import { kv } from '../data/kv';
import { agentCall, agentProgressTurn, RelayError } from './shortcuts-relay';
export type AgentEntry=z.infer<typeof agentEntrySchema>;
export interface AgentConversation {id:string;context:ConversationContext;version:number;summary:string;createdAt:string;updatedAt:string;activeTurn:string|null}
export interface AgentMessage {id:string;turnId:string;sequence:number;role:'user'|'assistant';text:string;response:ChatResponse|null;state:string;createdAt:string}
export interface AgentPendingAction {id:string;type:string;params:Record<string,unknown>;expected:Record<string,unknown>;previewHash:string;expiresAt:string;status:string;result:unknown}
export interface AgentThread {conversation:AgentConversation;messages:AgentMessage[];pendingActions:AgentPendingAction[]}
export function openSienaAgent(entry:z.input<typeof agentEntrySchema>={source:'HOME'}){const parsed=agentEntrySchema.parse(entry);router.push({pathname:'/agent',params:{entry:JSON.stringify(parsed)}});}
function key(context:ConversationContext){return `agent.chat.${JSON.stringify(conversationContextSchema.parse(context))}`;}
function cache(thread:AgentThread){conversationContextSchema.parse(thread.conversation.context);for(const m of thread.messages)if(m.response)chatResponseSchema.parse(m.response);const bounded={...thread,messages:thread.messages.slice(-100),pendingActions:thread.pendingActions.slice(0,20)};const k=key(thread.conversation.context);kv.setItemSync(k,JSON.stringify(bounded));const keys: string[]=JSON.parse(kv.getItemSync('agent.chat.cache-keys')??'[]');const next=[k,...keys.filter(x=>x!==k)];for(const old of next.slice(10))kv.removeItemSync(old);kv.setItemSync('agent.chat.cache-keys',JSON.stringify(next.slice(0,10)));return bounded;}
export function cachedAgentThread(context:ConversationContext):AgentThread|null{try{const value=kv.getItemSync(key(context));if(!value)return null;const thread=JSON.parse(value) as AgentThread;if(JSON.stringify(thread.conversation.context)!==JSON.stringify(conversationContextSchema.parse(context))||Date.now()-Date.parse(thread.conversation.updatedAt)>90*86400000)return null;return cache(thread);}catch{return null;}}
export async function loadAgentThread(context:ConversationContext){const cached=cachedAgentThread(context);if(cached){try{return await readAgentThread(cached.conversation.id);}catch(e){if(!(e instanceof RelayError)||e.status!==404)throw e;/* Preserve cached history until opening a replacement succeeds: a proxy 404 is not deletion. */}}const result=await agentCall<{conversation:AgentConversation}>('/chat/open',context);return cache({conversation:result.conversation,messages:[],pendingActions:[]});}
export async function readAgentThread(conversationId:string){return cache(await agentCall<AgentThread>('/chat/read',{conversationId}));}
export async function sendAgentTurn(thread:AgentThread,turnId:string,text:string,signal:AbortSignal,progress:(phase:string)=>void){return cache(await agentProgressTurn<AgentThread>({conversationId:thread.conversation.id,expectedVersion:thread.conversation.version,turnId,text},signal,progress));}
export async function cancelAgentTurn(conversationId:string,turnId:string){await agentCall('/chat/cancel',{conversationId,turnId});}
export async function prepareAgentAction(thread:AgentThread,action:unknown){await agentCall('/chat/prepare',{conversationId:thread.conversation.id,expectedVersion:thread.conversation.version,action});return readAgentThread(thread.conversation.id);}
export async function decideAgentAction(action:AgentPendingAction,decision:'ACCEPTED'|'REJECTED'){await agentCall('/chat/confirm',{actionId:action.id,previewHash:action.previewHash,decision});}
export async function deleteAgentThread(thread:AgentThread){await agentCall('/chat/delete',{conversationId:thread.conversation.id,expectedVersion:thread.conversation.version});kv.removeItemSync(key(thread.conversation.context));}
export async function agentConversations(){return (await agentCall<{conversations:AgentConversation[]}>('/chat/list',{})).conversations;}
export function agentDraft(context:ConversationContext,value?:string){const k=`agent.draft.${JSON.stringify(conversationContextSchema.parse(context))}`;if(value!==undefined){kv.setItemSync(k,value.slice(0,4000));const keys:string[]=JSON.parse(kv.getItemSync('agent.chat.draft-keys')??'[]'),next=[k,...keys.filter(x=>x!==k)];for(const old of next.slice(10))kv.removeItemSync(old);kv.setItemSync('agent.chat.draft-keys',JSON.stringify(next.slice(0,10)));}return kv.getItemSync(k)??'';}
