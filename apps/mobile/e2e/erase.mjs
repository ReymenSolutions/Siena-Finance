// «Eliminar mis datos» on this device: every row and preference goes; onboarding starts over.
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Cuenta secreta');
  await page.getByLabel('Monto').first().fill('12345');
  await click('Empezar', { wait: 1500 });
  await go('/expense/new?amount=99&merchant=Farmacia');
  await click('Guardar', { exact: true, wait: 1000 });
  await go('/erase');
  const button = page.getByRole('button', { name: 'Eliminar definitivamente' });
  if (await button.isEnabled()) throw new Error('debe pedir escribir ELIMINAR');
  await page.getByLabel('Confirmación').fill('ELIMINAR');
  await shot('x1-erase');
  await button.click();
  await page.getByRole('button', { name: 'Continuar' }).first().waitFor({ timeout: 20_000 });
  await go('/');
  await page.getByRole('button', { name: 'Continuar' }).first().waitFor({ timeout: 20_000 });
  // Nothing of the old data remains, even after a reload.
  const leftovers = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('siena.')));
  if (leftovers.some((k) => k.includes('userId') || k.includes('workspaceId'))) throw new Error(`quedaron preferencias: ${leftovers.join(', ')}`);
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Nueva');
  await page.getByLabel('Monto').first().fill('1');
  await click('Empezar', { wait: 1500 });
  await go('/movements');
  const t = await page.locator('body').innerText();
  if (t.includes('Farmacia') || t.includes('Cuenta secreta')) throw new Error('quedaron datos anteriores');
  console.log('erase ok');
}
