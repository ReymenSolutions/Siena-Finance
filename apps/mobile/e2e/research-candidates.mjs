import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export default async function({page,shot,base}) {
  const go = async path => { await page.goto(`${base}${path}`, {waitUntil:'networkidle'}); await page.waitForTimeout(1000); };
  const click = async name => { await page.getByRole('button',{name,exact:true}).first().click(); await page.waitForTimeout(1400); };
  let externalCalls = 0;
  page.on('request', r => { if (/\/api\/agent\/v1\/|financialmodelingprep|anthropic/.test(r.url())) externalCalls++; });
  const backup = async () => {
    await go('/backup');
    const downloaded = page.waitForEvent('download');
    await click('Exportar backup');
    return JSON.parse(await readFile(await (await downloaded).path(),'utf8')).data;
  };
  await go('/'); await page.getByRole('button',{name:'Continuar',exact:false}).first().click();
  await page.getByPlaceholder('Tu nombre').fill('Candidate test'); await page.getByRole('button',{name:'Empezar',exact:false}).first().click();
  await page.waitForTimeout(1800);
  await go('/accounts/new?type=BROKERAGE'); await page.getByPlaceholder('Interactive Brokers').fill('Candidate Broker');
  await page.getByLabel('Monto').first().fill('1000'); await click('Guardar');
  await go('/investment/buy?symbol=AAPL&quantity=1&price=100');
  await page.getByRole('button',{name:'Registrar compra',exact:false}).first().click();
  await page.waitForTimeout(1400);
  const before = await backup();
  const fill = async (ticker,market,currency) => {
    await page.getByLabel('Ticker de candidata',{exact:true}).fill(ticker);
    await page.getByLabel('Bolsa original de candidata',{exact:true}).fill(market);
    await page.getByLabel('Moneda de candidata',{exact:true}).fill(currency);
  };
  await go('/investment/opportunities');
  assert.equal(await page.getByRole('button',{name:'Descubrir oportunidades en el mercado',exact:true}).isEnabled(),false);
  await click('Añadir candidata sin compra'); await fill('AAPL','NASDAQ','USD');
  await click('Confirmar registro de candidata');
  assert.match(await page.locator('body').innerText(),/ya está registrado/);
  await fill('MSFT','SIC','USD'); await click('Confirmar registro de candidata');
  assert.match(await page.locator('body').innerText(),/Indica la bolsa original/);
  await fill('msft','nasdaq','usd'); await page.getByLabel('Nombre de candidata',{exact:true}).fill('Microsoft candidate');
  await click('Confirmar registro de candidata');
  assert.equal(await page.getByRole('button',{name:'MSFT · NASDAQ · USD',exact:true}).getAttribute('aria-selected'),'true');
  await click('Añadir candidata sin compra'); await fill('CANCELLED','NASDAQ','USD'); await click('Cancelar registro');
  await click('Candidate Broker · USD'); await click('Ejecutar screening sin AI');
  assert.match(await page.locator('body').innerText(),/NO_RECOMMENDATION/);
  assert.equal(await page.getByRole('button',{name:'Analizar con Siena',exact:true}).isEnabled(),false);
  assert.match(await page.locator('body').innerText(),/El screening local está disponible/);
  await shot('candidate-without-purchase');
  await go('/investment/research');
  await click('Añadir candidata sin compra'); await fill('MSFT','BMV','MXN'); await click('Confirmar registro de candidata');
  await page.reload({waitUntil:'networkidle'}); await page.waitForTimeout(1200);
  await click('Candidate Broker · USD');
  assert.equal(await page.getByLabel('Research MSFT NASDAQ USD',{exact:true}).count(),1);
  assert.equal(await page.getByLabel('Research MSFT BMV MXN',{exact:true}).count(),1);
  await shot('candidate-listings');
  const after = await backup();
  for (const key of ['accounts','transactions','investmentTransactions','priceSnapshots','investmentStrategies','investmentTheses','investmentProposals']) assert.deepEqual(after[key],before[key],`Candidate registration changed ${key}`);
  assert.deepEqual(after.assets.find(a=>a.symbol==='AAPL'),before.assets.find(a=>a.symbol==='AAPL'));
  const candidates = after.assets.filter(a=>a.symbol==='MSFT');
  assert.equal(candidates.length,2); assert.notEqual(candidates[0].id,candidates[1].id);
  for (const a of candidates) { assert.deepEqual(a.identity.providerMappings,[]); assert.deepEqual(a.identity.holdings,[]); }
  assert.equal(after.assets.some(a=>a.symbol==='CANCELLED'),false);
  assert.equal(externalCalls,0,'Registration/opening/screening unexpectedly called Agent, market or AI');
  console.log('Candidate registration: no trades/quotes, listing isolation, legacy preservation, backup/reload, local screening, no AI/market and unavailable global discovery passed');
}
