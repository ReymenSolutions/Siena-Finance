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
  await go('/debts/new?kind=LOAN');
  await page.getByLabel('Nombre de la deuda').fill('Tarjeta departamental');
  await page.getByLabel('Monto').first().fill('3150');
  await click('Guardar', { exact: true, wait: 1500 });

  await go('/debts?tab=summary');
  const t = await body();
  for (const want of ['Balance de deudas', '+$5,457.81', 'Quién te debe', 'Ricardo BB', 'Lo que has prestado', 'Lo que debes', 'Cuánto llevas pagado', '66% pagado', 'Desliza para ver a quién le debes']) {
    if (!t.includes(want)) throw new Error(`falta «${want}» en el resumen: ${t.slice(0, 800)}`);
  }
  await shot('ds1-summary');

  // Swipe the donut: «A quién le debes».
  const swiped = await page.evaluate(() => {
    const el = [...document.querySelectorAll('div')].find((d) => d.scrollWidth > d.clientWidth * 1.5 && /auto|scroll/.test(getComputedStyle(d).overflowX) && d.innerText.startsWith('Te deben'));
    if (!el) return false;
    el.scrollLeft = el.clientWidth;
    el.dispatchEvent(new Event('scroll'));
    return true;
  });
  if (!swiped) throw new Error('no se encontró el carrusel de gráficas');
  await page.waitForTimeout(800);
  const t2 = await body();
  if (!t2.includes('A quién le debes') || !t2.includes('Crédito automotriz')) throw new Error(`el deslizamiento no mostró a quién le debes: ${t2.slice(0, 600)}`);
  await shot('ds1b-summary-owe');
  // And back with the dots.
  await click('Ver quién te debe');
  if (!(await body()).includes('Desliza para ver a quién le debes')) throw new Error('los puntos no regresaron a quién te debe');

  // Drag «Transferencia» to the top of the + menu.
  await go('/add-menu-settings');
  const handle = page.getByLabel('Arrastrar Transferencia para reordenar');
  const box = await handle.boundingBox();
  const touchAction = await handle.evaluate((el) => getComputedStyle(el).touchAction);
  if (touchAction !== 'none') throw new Error(`≡ debería impedir que la página se desplace (touch-action: ${touchAction})`);
  const scrollBefore = await page.evaluate(() => [...document.querySelectorAll('*')].map((e) => e.scrollTop).reduce((a, b) => a + b, 0));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 12 * i);
  await shot('ds2a-menu-dragging');
  for (let i = 11; i <= 20; i++) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 12 * i);
  await page.mouse.up();
  const scrollAfter = await page.evaluate(() => [...document.querySelectorAll('*')].map((e) => e.scrollTop).reduce((a, b) => a + b, 0));
  if (scrollAfter !== scrollBefore) throw new Error(`la página se desplazó al arrastrar (${scrollBefore} → ${scrollAfter})`);
  await page.waitForTimeout(800);
  const order = await page.getByLabel(/^Arrastrar .* para reordenar$/).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  if (!order[0]?.includes('Transferencia')) throw new Error(`Transferencia debería quedar primero: ${order.join(' | ')}`);
  await shot('ds2-menu-drag');
}
