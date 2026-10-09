import thesisFlow from './investment-thesis.mjs';
export default async function(context){
 const {page,shot,base}=context;await thesisFlow(context);
 let calls=0;page.on('request',r=>{if(/\/opportunities\/analyze/.test(r.url()))calls++;});
 const click=async name=>{await page.getByRole('button',{name,exact:true}).first().click();await page.waitForTimeout(1400);};
 await page.goto(`${base}/investment/opportunities`,{waitUntil:'networkidle'});await page.waitForTimeout(1400);
 await click('Thesis Broker · USD');await click('AAPL · Sin listing · USD');await click('Añadir filtro');
 await click('Ejecutar screening sin AI');let text=await page.locator('body').innerText();
 if(!text.includes('UNKNOWN')||!text.includes('rank')&&!text.includes('Rank')||!text.includes('NO_RECOMMENDATION')||!text.includes('UNVERIFIED'))throw new Error('Missing conservative Scout states');
 if(await page.getByRole('button',{name:'Analizar con Siena',exact:true}).isEnabled())throw new Error('AI enabled without relay/evidence');
 await click('WATCHING');await shot('scout-watching');await click('DISMISSED');await click('Mostrar descartadas/excluidas');await click('SNOOZED');await click('SAVED');await shot('scout-restored');
 await page.waitForTimeout(1800);await page.reload({waitUntil:'networkidle'});await page.waitForTimeout(1800);text=await page.locator('body').innerText();if(!text.includes('THEMATIC')||!text.includes('SAVED')||!text.includes('UNKNOWN'))throw new Error('Scout report/saved state lost');if(calls!==0)throw new Error('Automatic Scout AI request');await shot('scout-persisted');
 console.log('Configured Scout unknown filters null ranking thematic provenance reversible save persistence and zero AI passed');
}
