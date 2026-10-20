import thesisFlow from './investment-thesis.mjs';
export default async function(context){
 const {page,shot,base}=context;await thesisFlow(context);
 let calls=0;page.on('request',r=>{if(/\/opportunities\/analyze/.test(r.url()))calls++;});
 const click=async name=>{await page.getByRole('button',{name,exact:true}).first().click();await page.waitForTimeout(1400);};
 const pickMulti=async(label,option)=>{await page.getByLabel(new RegExp(`^${label}:`)).first().click();await page.waitForTimeout(500);await page.getByRole('checkbox',{name:option,exact:true}).first().click();await page.waitForTimeout(500);await click('Listo');};
 await page.goto(`${base}/investment/opportunities`,{waitUntil:'networkidle'});await page.waitForTimeout(1400);
 await pickMulti('Cuentas','Thesis Broker · USD');await pickMulti('Activos','AAPL · Sin listing · USD');await click('Añadir filtro');
 await click('Ejecutar screening sin AI');let text=await page.locator('body').innerText();
 if(!text.includes('Sin dato')||!text.includes('Lugar')||!text.includes('NO_RECOMMENDATION')||!text.includes('UNVERIFIED'))throw new Error('Missing conservative Scout states');
 if(await page.getByRole('button',{name:'Analizar con Siena',exact:true}).isEnabled())throw new Error('AI enabled without relay/evidence');
 await click('Vigilando');await shot('scout-watching');await click('Descartada');await click('Mostrar descartadas/excluidas');await click('Pospuesta');await click('Guardada');await shot('scout-restored');
 await page.waitForTimeout(1800);await page.reload({waitUntil:'networkidle'});await page.waitForTimeout(1800);text=await page.locator('body').innerText();if(!text.includes('Temática')||!text.includes('Guardada')||!text.includes('Sin dato'))throw new Error('Scout report/saved state lost');if(calls!==0)throw new Error('Automatic Scout AI request');await shot('scout-persisted');
 console.log('Configured Scout unknown filters null ranking thematic provenance reversible save persistence and zero AI passed');
}
