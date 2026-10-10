// Phase 3 local/degraded workflow: actual SQLite/IndexedDB, no mocked visible market data or AI.
export default async function ({ page, shot, base }) {
  const click = async (name, exact = false) => { await page.getByRole('button', { name, exact }).first().click(); await page.waitForTimeout(1400); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  let analyses = 0; page.on('request', (r) => { if (/\/api\/agent\/v1\/.*\/analyze/.test(r.url())) analyses++; });
  await go('/'); await click('Continuar'); await page.getByPlaceholder('Tu nombre').fill('Portfolio Test'); await click('Empezar');
  await go('/accounts/new?type=BROKERAGE'); await page.getByPlaceholder('Interactive Brokers').fill('Phase 3 Broker'); await page.getByLabel('Monto').first().fill('1000'); await click('Guardar', true);
  await go('/investment/buy?symbol=AAPL&quantity=1&price=100'); await click('Registrar compra');
  await go('/investment/intelligence'); await click('Mi portafolio', true);
  await page.getByText('Selecciona cuentas', { exact: true }).waitFor();
  await click('Phase 3 Broker'); await click('USD', true); await page.waitForTimeout(1000);
  let text = await page.locator('body').innerText();
  for (const required of ['ACCOUNTING_CASH', 'Subtotal conocido', '$1,000 USD', '$900 USD', 'DEFAULT_POLICY', 'SECTOR_HARD_RULE_UNKNOWN', 'NO_RECOMMENDATION', 'No es tamaño recomendado']) if (!text.includes(required)) throw new Error(`Missing ${required}`);
  if (analyses !== 0) throw new Error('Opening portfolio invoked AI');
  if (!(await page.getByRole('button', { name: 'Analizar portafolio con Siena', exact: true }).isDisabled())) throw new Error('Disconnected local preview must not invoke server analysis');
  await page.getByLabel('Máximo por posición (%)', { exact: true }).fill('12'); await click('Guardar política', true); await page.waitForTimeout(1000);
  text = await page.locator('body').innerText(); if (!text.includes('USER_CONFIGURED')) throw new Error('Policy not persisted');
  await shot('portfolio-local');
  await go('/investment/portfolio'); await click('Phase 3 Broker'); await click('USD', true);
  await page.getByText('Política de riesgo · USER_CONFIGURED', { exact: true }).waitFor();
  if ((await page.getByLabel('Máximo por posición (%)', { exact: true }).inputValue()) !== '12') throw new Error('Policy did not survive reload');
  if (analyses !== 0) throw new Error('Policy editing invoked AI');
  await shot('portfolio-policy-persisted');
  await click('Investigar una acción', true); await page.getByText('Análisis con Siena', { exact: true }).waitFor();
  if (analyses !== 0) throw new Error('Opening asset research invoked AI');
  console.log('Portfolio Intelligence degraded UI: accounting cash, explicit selection, policy persistence, zero AI calls');
}
