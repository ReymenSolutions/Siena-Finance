/** Loopback-only browser fixture bridge. Not imported by production main. */
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { parseBackup, rowsFromBackup, UnconfiguredAgentAIProvider } from '@siena/domain';
import { RelayStore } from '../src/store';
import { createRelay } from '../src/app';
import { sealSecret } from '../src/accounts';
import { hashSecret, newSecret } from '../src/security';
if(process.env.NODE_ENV!=='test'||process.env.SIENA_CHAT_BROWSER_TEST!=='1')throw new Error('Test-only server requires explicit test flags');
const store=new RelayStore(':memory:'),secretKey=randomBytes(32),at=new Date().toISOString(),deviceId=randomUUID(),deviceSecret=newSecret('sdk');
store.insertUser({id:'browser-test',email:'browser@example.com',name:'Browser test',passwordHash:'unused',role:'MEMBER',personalSpace:'browser-space',at});store.insertDevice({id:deviceId,name:'Browser fixture',secretHash:hashSecret(deviceSecret),userId:'browser-test',at});
const ai=new UnconfiguredAgentAIProvider(),domain={market:null,ai,model:null,dataOrigin:'LIVE_DATA' as const};
const relay=createRelay({store,secretKey,allowHttp:true,agentEnabled:true,research:domain,portfolio:domain,advanced:domain,thesis:domain,monitoring:domain,chat:{domain,fast:ai,reasoning:ai,turnsPerDay:20,reasoningPerDay:5,retentionDays:90}});
const root=resolve(process.cwd(),'apps/mobile/dist-web');let seeded=false;
const server=createServer((req,res)=>{void(async()=>{
 if(req.url==='/__test/seed'&&req.method==='POST'){let body='';for await(const chunk of req){body+=String(chunk);if(body.length>8*1024*1024)throw new Error('Fixture too large');}const backup=parseBackup(body),rows=rowsFromBackup(backup,null);store.accountRowsPut('browser-test',rows.map(r=>({tbl:r.table,rowId:r.id,updatedAt:r.updatedAt,deleted:r.deleted,body:sealSecret(JSON.stringify(r.row),secretKey)})));seeded=true;res.writeHead(200,{'content-type':'application/json'});res.end('{"seeded":true}');return;}
 if(req.url==='/api/auth/v1/check'){res.writeHead(seeded?204:404);res.end();return;}
 // Preserve the local-only onboarding identity; Agent requests use an isolated test device.
 if(req.url?.startsWith('/api/auth/')){res.writeHead(404);res.end();return;}
 if(req.url?.startsWith('/api/')){if(req.url.startsWith('/api/agent/'))req.headers.authorization=`Device ${deviceId}.${deviceSecret}`;await relay(req,res);return;}
 const pathname=new URL(req.url??'/', 'http://localhost').pathname;let file=resolve(root,`.${decodeURIComponent(pathname)}`);if(!file.startsWith(root+'/')&&file!==root){res.writeHead(404);res.end();return;}try{if(!statSync(file).isFile())file=resolve(root,'index.html');}catch{file=resolve(root,'index.html');}const mime:Record<string,string>={'.html':'text/html','.js':'application/javascript','.json':'application/json','.wasm':'application/wasm','.png':'image/png','.css':'text/css'};res.writeHead(200,{'content-type':mime[extname(file)]??'application/octet-stream','cache-control':'no-store'});res.end(readFileSync(file));
 })().catch(()=>{if(!res.headersSent)res.writeHead(500);res.end('Test fixture failure');});});
server.listen(Number(process.env.SIENA_CHAT_BROWSER_PORT??8089),'127.0.0.1');
process.on('SIGTERM',()=>{server.close();store.close();});
