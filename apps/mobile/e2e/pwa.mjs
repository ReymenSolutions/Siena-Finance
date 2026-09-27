// Installable PWA: once opened, Siena loads and keeps working with no connection.
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('12000');
  await click('Empezar', { wait: 1500 });
  // Service worker installed and controlling the page.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'networkidle' });
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) throw new Error('el service worker no controla la página');

  await page.context().setOffline(true);
  await page.goto(`${base}/accounts`, { waitUntil: 'load' });
  await page.getByText('$12,000').first().waitFor({ timeout: 20_000 });
  // Recording works offline too (local database).
  await page.goto(`${base}/expense/new?amount=250&merchant=Oxxo`, { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Guardar', exact: true }).first().waitFor({ timeout: 20_000 });
  await click('Guardar', { exact: true, wait: 1500 });
  await page.goto(`${base}/accounts`, { waitUntil: 'load' });
  await page.getByText('$11,750').first().waitFor({ timeout: 20_000 });
  await shot('pwa-offline');
  await page.context().setOffline(false);
  await page.goto(`${base}/settings`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  if (!(await page.locator('body').innerText()).includes('Instala Siena')) throw new Error('sin indicaciones para instalar');
  console.log('pwa ok');
}
