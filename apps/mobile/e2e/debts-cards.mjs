// Lo que debes incluye tus tarjetas de crédito: aparecen en «Debo» y en la dona «A quién le
// debes», y al pagar la tarjeta (con «Pagar tarjeta») baja ahí mismo.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base }) {
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };

  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(page, 3000);
  await click(page, 'Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('50000');
  await click(page, 'Empezar', { wait: 2500 });

  // A card with $16,192 used.
  await page.goto(`${base}/accounts/new`, { waitUntil: 'networkidle' }); await wait(page, 1500);
  await page.getByLabel(/^Tipo de cuenta:/).first().click(); await wait(page, 400);
  await page.getByText('Tarjeta de crédito', { exact: true }).last().click(); await wait(page, 500);
  await page.getByPlaceholder('American Express').fill('Tarjeta Banorte');
  await page.getByLabel('Monto').first().fill('16192');
  await click(page, 'Guardar', { exact: true, wait: 2000 });

  await page.goto(`${base}/debts?tab=summary`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  let t = await text(page);
  if (!t.includes('A quién le debes') || !t.includes('Tarjeta Banorte') || !t.includes('$16,192')) throw new Error(`la tarjeta debería estar en lo que debes: ${t.slice(0, 500)}`);
  await shot('dc1-summary');
  await page.goto(`${base}/debts?tab=owe`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  const owe = await text(page);
  if (!owe.includes('Tarjetas de crédito') || !owe.includes('Tarjeta Banorte')) throw new Error('la tarjeta debería aparecer en Debo');
  // The button goes last, after the cards.
  if (owe.indexOf('Agregar deuda o crédito') < owe.indexOf('Tarjeta Banorte')) throw new Error('el botón debería ir hasta abajo');
  await shot('dc0-owe');

  // Pay $5,000 of the card from BBVA: the debt goes down to $11,192.
  await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await page.getByText('Tarjeta Banorte', { exact: true }).first().click(); await wait(page, 2000);
  await click(page, 'Pagar tarjeta', { exact: true, wait: 2000 });
  // «Otra cantidad» (the sheet starts on the statement's options), then register it.
  await page.getByText('Otra cantidad', { exact: true }).first().click(); await wait(page, 500);
  await page.locator('input[aria-label="Otra cantidad"]').first().fill('5000');
  await click(page, 'Registrar pago de', { wait: 2500 });
  await page.goto(`${base}/debts?tab=summary`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  t = await text(page);
  if (!t.includes('$11,192') || t.includes('$16,192')) throw new Error(`después del pago debería deber $11,192: ${t.slice(0, 500)}`);
  await shot('dc2-after-payment');
  console.log('debts-cards ok');
}
