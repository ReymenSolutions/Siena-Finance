// Home layout with realistic data (screenshot for review) and its simple structure.
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByLabel('Monto').first().fill('5000');
  await page.getByLabel('Monto').nth(1).fill('4250');
  await click('Empezar', { wait: 1500 });
  for (const text of ['Recibí 25 mil de nómina', 'Gasté 3200 en súper', 'Gasté 185 de tacos', 'Gasté 900 de gasolina', 'Gasté 5700 de renta']) {
    await go('/quick');
    await page.getByLabel('Escribe tu movimiento').fill(text);
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /^Registrar/ }).first().click();
    await page.waitForTimeout(800);
  }
  await go('/budget/new');
  await page.getByLabel('Monto').first().fill('3000');
  await click('Comida');
  await click('Guardar', { exact: true, wait: 900 });
  await go('/recurring/new');
  await page.getByPlaceholder('Netflix, renta, internet…').fill('Netflix');
  await page.getByLabel('Monto').first().fill('299');
  await click('Guardar', { exact: true, wait: 900 });

  await go('/');
  await page.waitForTimeout(1500);
  const alert = page.getByRole('alert');
  if (await alert.count()) await page.getByRole('button', { name: 'Cerrar alerta' }).first().click().catch(() => undefined);
  await page.waitForTimeout(500);
  await shot('home-top');
  await page.mouse.move(195, 500);
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(700);
  await shot('home-bottom');
  const text = await page.locator('body').innerText();
  for (const t of ['BALANCE DISPONIBLE', 'SEGURO PARA GASTAR', 'Últimos movimientos', 'Tu dinero', 'Patrimonio neto', 'Presupuestos', 'Próximos pagos']) {
    if (!text.includes(t)) throw new Error(`falta «${t}» en el inicio`);
  }
  if (text.includes('Gasto rápido\n') && text.includes('Acción')) throw new Error('la fila de accesos rápidos debería haberse ido');
  console.log('home layout ok');
}
