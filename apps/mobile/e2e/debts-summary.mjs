// «Resumen» de Deudas (totales y gráficas) y reordenar el menú + arrastrando ≡.
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1300); };
  const body = () => page.locator('body').innerText();
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('100000');
  await click('Empezar', { wait: 1500 });

  const receivable = async (name, amount) => {
    await go('/debts/new?kind=RECEIVABLE');
    await page.getByLabel('Nombre de la persona').fill(name);
    await page.getByLabel('Monto').first().fill(amount);
    await click('Guardar', { exact: true, wait: 1500 });
  };
  await receivable('Ricardo BB', '66000');
  await receivable('Nikol', '10000');
  await go('/debts/new?kind=LOAN');
  await page.getByLabel('Nombre de la deuda').fill('Crédito automotriz');
  await page.getByLabel('Monto').first().fill('67392.19');
  await page.getByLabel('Monto original').fill('199000');
  await click('Guardar', { exact: true, wait: 1500 });

  await go('/debts?tab=summary');
  const t = await body();
  for (const want of ['Balance de deudas', '+$8,607.81', 'Quién te debe', 'Ricardo BB', 'Lo que has prestado', 'Lo que debes', '66% pagado']) {
    if (!t.includes(want)) throw new Error(`falta «${want}» en el resumen: ${t.slice(0, 800)}`);
  }
  await shot('ds1-summary');

  // Drag «Transferencia» to the top of the + menu.
  await go('/add-menu-settings');
  const handle = page.getByLabel('Arrastrar Transferencia para reordenar');
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 12 * i);
  await page.mouse.up();
  await page.waitForTimeout(800);
  const order = await page.getByLabel(/^Arrastrar .* para reordenar$/).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  if (!order[0]?.includes('Transferencia')) throw new Error(`Transferencia debería quedar primero: ${order.join(' | ')}`);
  await shot('ds2-menu-drag');
}
