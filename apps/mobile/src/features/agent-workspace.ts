import { mapWorkspaceMetadata } from '@siena/domain';
import { kv } from '../data/kv';
const KEY='siena.agent.workspace-aliases';
function aliases():Record<string,string>{try{return JSON.parse(kv.getItemSync(KEY)??'{}');}catch{return {};}}
/** Learn only from authenticated, validated account rows. Never infer another owner's scope. */
export function rememberAgentWorkspace(local:string,canonical:string){kv.setItemSync(KEY,JSON.stringify({...aliases(),[local]:canonical}));}
export function agentWorkspaceFor(local:string):string|null{return aliases()[local]??null;}
export function agentWorkspaceBody<T>(value:T):T{return mapWorkspaceMetadata(value,aliases());}
export function localAgentWorkspaceResponse<T>(value:T):T{return mapWorkspaceMetadata(value,Object.fromEntries(Object.entries(aliases()).map(([local,canonical])=>[canonical,local])));}
