/** Translate scope metadata at the transport boundary, preserving IDs, text and inputs. */
export function mapWorkspaceMetadata<T>(value:T,mapping:Readonly<Record<string,string>>):T {
 if(Array.isArray(value))return value.map((v)=>mapWorkspaceMetadata(v,mapping)) as T;
 if(value===null||typeof value!=='object')return value;
 return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,key==='workspaceId'&&typeof item==='string'&&Object.hasOwn(mapping,item)?mapping[item]:mapWorkspaceMetadata(item,mapping)])) as T;
}
