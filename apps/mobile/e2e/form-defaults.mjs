// Defaults derived from loaded data: suggested category, default accounts,
// saved reserve. Guards the derived-state refactor done for ESLint.
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(500); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  const selected = (name) => page.locator('[aria-selected="true"]').filter({ hasText: name });
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByLabel('Monto').first().fill('30500');
  await page.getByLabel('Monto').nth(1).fill('2100');
  await click('Empezar');
  await page.waitForTimeout(1500);

  // Category suggested from the merchant; a manual pick wins.
  await go('/expense/new?amount=850');
  await page.getByPlaceholder('Costco, Uber, Starbucks…').fill('Costco');
  await page.waitForTimeout(500);
  if ((await selected('Supermercado').count()) === 0) throw new Error('no sugirió Supermercado para Costco');
  if ((await selected('Cuenta principal').count()) === 0) throw new Error('sin cuenta por defecto en gasto');
  await page.getByRole('button', { name: /Comida/ }).first().click();
  await page.getByPlaceholder('Costco, Uber, Starbucks…').fill('Costco Monterrey');
  await page.waitForTimeout(500);
  if ((await selected('Comida').count()) === 0) throw new Error('la sugerencia pisó la elección manual');
  await shot('f1-expense');

  // Transfer: liquid account preselected as origin.
  await go('/transfer/new');
  if ((await page.locator('[aria-selected="true"]').count()) === 0) throw new Error('transferencia sin cuenta origen');
  await shot('f2-transfer');

  // Settings: reserve shows the saved value and can be edited.
  await go('/settings');
  const reserve = page.getByLabel('Monto').first();
  if (!(await reserve.inputValue())) throw new Error('reserva vacía');
  await reserve.fill('1500');
  await click('Guardar reserva');
  await go('/settings');
  if (!(await page.getByLabel('Monto').first().inputValue()).startsWith('1,500')) throw new Error(`reserva no guardada: ${await page.getByLabel('Monto').first().inputValue()}`);
  await shot('f3-settings');
  console.log('form defaults ok');
}
