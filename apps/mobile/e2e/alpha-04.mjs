// Alpha 0.4: automatic prices and exchange rates through the Siena server.
// Needs the e2e stack (apps/relay/test/e2e-stack.ts) at SIENA_URL with SIENA_RELAY_PAIRING_CODE.
export default async function ({ page, shot, base }) {
  const pairing = process.env.SIENA_RELAY_PAIRING_CODE;
  if (!pairing) throw new Error('Falta SIENA_RELAY_PAIRING_CODE');
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  const body = () => page.locator('body').innerText();
  await go('/');
  await click('Continuar');
  await page.getByLabel('Monto').first().fill('20000');
  await click('Empezar', { wait: 1500 });
  await go('/accounts/new?type=BROKERAGE');
  await page.getByPlaceholder('Interactive Brokers').fill('GBM');
  await page.getByLabel('Monto').first().fill('2000');
  await click('Guardar', { exact: true, wait: 3000 }); // the local copy is saved a moment after; do not reload before

  // Not connected yet: Inversiones invites to connect.
  await go('/server');
  await page.getByRole('button', { name: 'Usar código de emparejamiento' }).click();
  await page.getByLabel('Código de emparejamiento').fill(pairing);
  await click('Conectar con código', { exact: true, wait: 2500 });
  let t = await body();
  if (!t.includes('Conectado') || !t.includes('Última actualización')) throw new Error(`no se conectó: ${t.slice(0, 300)}`);
  await shot('m1-server');

  // Buy form: search by name, use the market price.
  await go('/investment/buy');
  await page.getByLabel('Ticker', { exact: true }).fill('meta');
  await page.waitForTimeout(1500);
  // The list shows by itself while typing, says how many it found, and says when nothing matched.
  if (!(await body()).includes('Toca una para elegirla')) throw new Error(`no mostró las coincidencias debajo del ticker: ${(await body()).slice(0, 500)}`);
  await shot('m2-search');
  await page.getByLabel('Ticker', { exact: true }).fill('zzzq');
  await page.waitForTimeout(1500);
  if (!(await body()).includes('Sin resultados para «ZZZQ»')) throw new Error('no avisó que no hubo resultados');
  await page.getByLabel('Ticker', { exact: true }).fill('meta');
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /Elegir META, Meta Platforms/ }).first().click();
  await page.waitForTimeout(1500);
  if (!(await body()).includes('Precio de mercado: $777.29 USD')) throw new Error('no mostró el precio de mercado');
  await click('Usar', { exact: true, wait: 400 });
  await page.getByLabel('Cantidad').fill('2');
  await shot('m3-buy');
  await click('Registrar compra', { wait: 1500 });

  // Refresh now: rates + prices.
  await go('/server');
  await click('Actualizar ahora', { wait: 2500 });
  await go('/investments');
  t = await body();
  if (!t.includes('Precios de mercado') || !t.includes('Meta Platforms Inc')) throw new Error(`inversiones sin precios de mercado: ${t.slice(0, 400)}`);
  await shot('m4-investments');
  await go('/asset/META');
  if (!(await body()).includes('· mercado')) throw new Error('el activo no indica que el precio viene del mercado');
  await go('/settings');
  t = await body();
  if (!t.includes('1 USD = 18.4213 MXN') || !t.includes('Automático')) throw new Error('no guardó el tipo de cambio automático');
  await go('/accounts');
  t = await body();
  // 20,000 MXN + (2,000 − 1,554.58 cash + 1,554.58 in META) USD × 18.4213 = 20,000 + 36,842.60
  if (!t.includes('$56,842.60')) throw new Error(`patrimonio esperado $56,842.60: ${t.slice(0, 300)}`);
  console.log('alpha 0.4 ok');
}
