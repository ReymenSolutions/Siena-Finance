import chatFlow from './agent-chat.mjs';

export default async function(context){
 const {page,shot,base}=context;await chatFlow(context);
 // Respect the shared 30/min Agent limit after the preceding integration flow.
 await page.waitForTimeout(30000);
 let reasoningRequests=0;page.on('request',r=>{if(/\/(advanced\/explain|chat\/turn|research\/analyze|portfolio\/analyze)/.test(r.url()))reasoningRequests++;});
 const click=async name=>{await page.getByRole('button',{name,exact:true}).first().click();await page.waitForTimeout(1000);};
 await page.goto(`${base}/investment/intelligence`,{waitUntil:'networkidle'});await click('Análisis avanzado');await click('Thesis Broker · USD');await page.waitForTimeout(1000);
 let text=await page.locator('body').innerText();if(!text.includes('0 tokens de IA')||!text.includes('Efectivo contable'))throw new Error('Advanced dashboard missing deterministic baseline');
 await click('Calcular correlación');text=await page.locator('body').innerText();if(!text.includes('INSUFFICIENT_DATA')&&!text.includes('no disponible'))throw new Error('Missing-history correlation invented');await shot('advanced-correlation-degraded');
 await click('Mapa de riesgos');await shot('advanced-risk-map');
 await click('Escenarios');await click('Ejecutar escenario');text=await page.locator('body').innerText();if(!text.includes('HIPOTÉTICO')||!text.includes('Impacto total'))throw new Error('Scenario hypothetical output missing');await shot('advanced-scenario');
 await click('Capturar NAV ahora');text=await page.locator('body').innerText();if(!text.includes('Capturas de NAV: 1'))throw new Error('NAV capture missing');
 await page.reload({waitUntil:'networkidle'});await click('Thesis Broker · USD');text=await page.locator('body').innerText();if(!text.includes('Capturas de NAV: 1'))throw new Error('NAV history did not persist');
 await click('Asignación');await click('AAPL');await click('Calcular asignación');text=await page.locator('body').innerText();if(!text.includes('No crea propuestas'))throw new Error('Optimization actionable boundary missing');await shot('advanced-optimization');
 await click('Atribución');await click('Calcular atribución');text=await page.locator('body').innerText();if(!text.includes('INSUFFICIENT_DATA'))throw new Error('Single NAV invented attribution');await shot('advanced-attribution-unavailable');
 await click('Historial de recomendaciones');await click('Comparar modelos y prompts');text=await page.locator('body').innerText();if(!text.includes('Comparación descriptiva'))throw new Error('Model descriptive boundary missing');await click('Ver evidencia y outcome');text=await page.locator('body').innerText();if(!text.includes('Conocido al momento de la decisión')||!text.includes('OBSERVADO DESPUÉS'))throw new Error('History temporal split missing');await shot('advanced-history');
 if(reasoningRequests!==0)throw new Error('Opening/calculations/history dispatched AI');
 await click('Explicar con Siena');text=await page.locator('body').innerText();if(!text.includes('IA no disponible'))throw new Error('Unconfigured AI not honest');if(reasoningRequests!==1)throw new Error('Explanation not a single explicit action');await shot('advanced-explicit-ai-unavailable');
 await click('USD');text=await page.locator('body').innerText();if(text.includes('Conocido al momento de la decisión')||text.includes('IA no disponible: las métricas'))throw new Error('Previous selection evidence leaked into new currency scope');if(!text.includes('Capturas de NAV: 0'))throw new Error('NAV selection/base scope mixed');await click('MXN');text=await page.locator('body').innerText();if(!text.includes('Capturas de NAV: 1'))throw new Error('Original scope NAV missing');if(reasoningRequests!==1)throw new Error('Changing selection dispatched AI');await shot('advanced-selection-isolation');
 console.log('Advanced real relay browser: six modules, immutable NAV/reload and selection isolation, scenario, optimization, conservative correlation/attribution, temporal history, descriptive model metrics, zero automatic AI and explicit unavailable explanation. No live providers.');
}
