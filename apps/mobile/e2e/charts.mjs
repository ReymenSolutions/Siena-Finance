// Statistics charts: Balance futuro, Tendencia de gastos, Ingresos vs gastos, Gastos por categoría.
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByLabel('Monto').first().fill('5000');
  await click('Empezar', { wait: 1500 });
  // Two earlier months through the full forms (with a date), this month through quick entry.
  const now = new Date();
  const iso = (monthsBack, day) => {
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - monthsBack, day));
    return d.toISOString().slice(0, 10);
  };
  const record = async (kind, amount, date, category) => {
    await go(`/${kind}/new`);
    await page.getByLabel('Monto').first().fill(amount);
    if (category) await click(category, { exact: true, wait: 300 });
    await click('Otra fecha', { wait: 300 });
    await page.getByLabel('Fecha (AAAA-MM-DD)').fill(date);
    await click('Guardar', { exact: true, wait: 900 });
  };
  for (const [m, income, rent, food, gas] of [[2, '22000', '6000', '2800', '900'], [1, '24000', '5700', '3100', '1200']]) {
    await record('income', income, iso(m, 1));
    await record('expense', rent, iso(m, 3), 'Vivienda');
    await record('expense', food, iso(m, 9), 'Comida');
    await record('expense', gas, iso(m, 16), 'Transporte');
  }
  for (const text of ['Recibí 25 mil de nómina', 'Gasté 3200 en súper', 'Gasté 185 de tacos', 'Gasté 900 de gasolina', 'Gasté 5700 de renta', 'Gasté 450 en farmacia', 'Gasté 320 de uber']) {
    await go('/quick');
    await page.getByLabel('Escribe tu movimiento').fill(text);
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /^Registrar/ }).first().click();
    await page.waitForTimeout(700);
  }
  await go('/recurring/new');
  await page.getByPlaceholder('Netflix, renta, internet…').fill('Netflix');
  await page.getByLabel('Monto').first().fill('299');
  await click('Guardar', { exact: true, wait: 900 });

  await go('/stats');
  await page.waitForTimeout(1500);
  const text = await page.locator('body').innerText();
  for (const t of ['Balance futuro', 'Tendencia de gastos', 'Ingresos vs gastos', 'Gastos por categoría', 'Proyección', 'Periodo anterior']) {
    if (!text.includes(t)) throw new Error(`falta «${t}» en estadísticas`);
  }
  await shot('charts-1');
  // Touch the balance chart: the readout follows the finger.
  const chart = page.getByLabel(/Gráfica de balance futuro/);
  const box = await chart.boundingBox();
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.waitForTimeout(400);
  await page.mouse.move(195, 500);
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(600);
  await shot('charts-2');
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(600);
  await shot('charts-3');
  await page.getByRole('button', { name: 'Ver datos de Ingresos vs gastos' }).click();
  await page.waitForTimeout(500);
  if (!(await page.locator('body').innerText()).includes('$25,000')) throw new Error('la tabla no muestra los ingresos');
  console.log('charts ok');
}
