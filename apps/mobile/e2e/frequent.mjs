// Repeating an expense must be one clear tap, and repeats become «Frecuentes».
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 600); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  const expense = async (amount, merchant, again) => {
    await go('/expense/new');
    await page.getByLabel('Monto').first().fill(amount);
    await page.getByPlaceholder('Costco, Uber, Starbucks…').fill(merchant);
    await page.waitForTimeout(400);
    if (again) {
      const text = await page.locator('body').innerText();
      if (!text.includes('Ya registraste un movimiento igual hoy')) throw new Error('el aviso de duplicado no está visible junto al botón');
      await shot('f1-duplicate-prompt');
      await click('Registrar otro', { exact: true, wait: 900 });
    } else {
      await click('Guardar', { exact: true, wait: 900 });
    }
    if (page.url().includes('/expense/new')) throw new Error(`no se guardó ${merchant} $${amount}`);
  };
  await go('/');
  await click('Continuar');
  await page.getByLabel('Monto').first().fill('5000');
  await click('Empezar', { wait: 1500 });

  await expense('45', 'Café', false);
  await expense('45', 'Café', true); // two identical coffees today
  await expense('120', 'Farmacia', false);
  await expense('135', 'Farmacia', false); // same place, different price

  await go('/frequent');
  await shot('f2-frequent');
  const list = await page.locator('body').innerText();
  if (!/Café[\s\S]*2 veces/.test(list)) throw new Error('Café no aparece como frecuente');
  if (!/Farmacia[\s\S]*2 veces/.test(list) || !list.includes('-$135')) throw new Error('Farmacia (montos distintos) no aparece con su último monto');

  // One tap registers it today.
  await page.getByRole('button', { name: /Registrar Café/ }).first().click();
  await page.waitForTimeout(1200);
  if (!(await page.locator('body').innerText()).includes('3 veces')) throw new Error('tocar el frecuente no registró el gasto');
  console.log('frequent ok');
}
