// HTTP failures are browser-test fixtures only. Recovery uses the actual loopback relay.
import advancedFlow from './advanced.mjs';

export const expectedAgentHttpFailures=[502,503];

export default async function(context) {
  const {page,shot,base}=context;
  await advancedFlow(context);
  await page.waitForTimeout(30000); // Existing Agent limiter, never disabled for this flow.
  const click=async name=>{await page.getByRole('button',{name,exact:true}).first().click();await page.waitForTimeout(900);};
  const text=()=>page.locator('body').innerText();
  let tokens=0;
  page.on('request',r=>{if(/\/(chat\/turn|research\/analyze|advanced\/explain)$/.test(r.url()))tokens++;});
  const pattern='**/api/agent/v1/**';
  const fail=async(status,code)=>page.route(pattern,route=>route.fulfill({status,contentType:code?'application/json':'text/html',body:code?JSON.stringify({error:code,message:'Technical diagnostics only'}):'<h1>404 Not Found</h1>'}));
  const recover=()=>page.unroute(pattern);
  await page.goto(base,{waitUntil:'networkidle'});await click('Abrir Siena Agent');await click('Thesis Broker');await click('Más opciones');
  await page.getByLabel('Mensaje para Siena').fill('¿Qué es RSI?');await click('Enviar a Siena');
  const beforeFailure=await text();if(!beforeFailure.includes('momentum'))throw new Error('Cached conversation fixture missing');
  await page.getByLabel('Mensaje para Siena').fill('Mi borrador pendiente');
  await fail(404);await page.reload({waitUntil:'networkidle'});await page.waitForTimeout(1200);
  if(!(await text()).includes('proxy')||(await text()).includes('Error 404'))throw new Error('Proxy 404 classification missing');
  if(!(await text()).includes('momentum'))throw new Error('Proxy 404 destroyed cached history');
  if(await page.getByLabel('Mensaje para Siena').inputValue()!=='Mi borrador pendiente')throw new Error('Proxy 404 lost draft');
  if(!await page.getByRole('button',{name:'Enviar a Siena',exact:true}).isDisabled())throw new Error('Unavailable Agent permits sending');
  await click('Más opciones'); // the fold closes on reload
  if(await page.getByRole('button',{name:'Ver portafolio local',exact:true}).isDisabled())throw new Error('Relay failure blocks local navigation');
  await shot('agent-proxy-404-local-preserved');
  await recover();await click('Reintentar conexión');
  if(await page.getByRole('button',{name:'Enviar a Siena',exact:true}).isDisabled()||(await text()).includes('proxy'))throw new Error('Agent retry did not recover');
  for(const [status,code,message] of [[401,'unauthorized','sesión expiró'],[503,'agent_module_disabled','deshabilitada'],[502,undefined,'temporalmente']]) {
    await fail(status,code);await click('Reintentar conexión');
    if(!(await text()).includes(message))throw new Error(`Wrong availability message for ${status}`);
    await recover();await click('Reintentar conexión');
  }
  const manualTurns=tokens;
  await fail(404);await page.goto(`${base}/investment/scenarios`,{waitUntil:'networkidle'});await click('Thesis Broker · USD');
  if(!(await text()).includes('proxy')||(await text()).includes('Error 404'))throw new Error('Scenarios route failure not explained');
  await shot('scenarios-proxy-404');await recover();await click('Reintentar snapshot');
  if(!(await text()).includes('Efectivo contable')||(await text()).includes('proxy'))throw new Error('Scenarios retry did not recover');
  await fail(503,'agent_module_disabled');await page.goto(`${base}/investment/research`,{waitUntil:'networkidle'});await page.getByLabel(/^Cuentas de inversión:/).last().click();await page.waitForTimeout(500);await page.getByRole('checkbox',{name:'Thesis Broker · USD',exact:true}).first().click();await page.waitForTimeout(500);await click('Listo');await page.getByRole('button',{name:/^Research AAPL/}).click();await page.waitForTimeout(1000);
  if(!(await text()).includes('deshabilitada')||!(await text()).includes('Asset ID:')||(await text()).includes('Technical diagnostics'))throw new Error('Research local identity/error separation missing');
  await shot('research-disabled-local-available');await recover();await click('Reintentar datos de investigación');
  if((await text()).includes('deshabilitada')||!(await text()).includes('Proveedor de datos de mercado no configurado'))throw new Error('Research retry did not recover into honest financial degraded mode');
  if(!(await text()).includes('Sin recomendación'))throw new Error('Research invented recommendation');
  if(tokens!==manualTurns)throw new Error('Opening/retrying availability dispatched AI');
  await shot('research-recovered-no-provider');
  console.log('Availability PASS: proxy 404, session 401, disabled 503, outage 502, cache/draft preservation, local navigation, recovery in Agent/Scenarios/Research, no automatic AI. Test-only HTTP failures; real local relay recovery.');
}
