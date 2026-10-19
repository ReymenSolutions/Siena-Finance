export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(500); };
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByLabel('Monto').first().fill('30500');
  await page.getByLabel('Monto').nth(1).fill('2100');
  await click('Empezar');
  await page.waitForTimeout(1500);

  // Expense via form
  await page.goto(`${base}/expense/new?amount=850&merchant=Costco`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await shot('03-expense-form');
  await click('Guardar', { exact: true });
  await page.waitForTimeout(800);

  // Quick entry
  await page.goto(`${base}/quick`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.getByLabel('Escribe tu movimiento').fill('Gasté 250 de Uber y 430 cenando');
  await page.waitForTimeout(600);
  await shot('04-quick');
  await click('Registrar 2 movimientos');
  await page.waitForTimeout(800);

  // Income
  await page.goto(`${base}/quick`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.getByLabel('Escribe tu movimiento').fill('Recibí 18 mil de nómina');
  await page.waitForTimeout(400);
  await click('Registrar');

  // Brokerage account
  await page.goto(`${base}/accounts/new?type=BROKERAGE`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.getByPlaceholder('Interactive Brokers').fill('Interactive Brokers');
  await page.getByLabel('Monto').first().fill('1000');
  await click('Guardar', { exact: true });
  await page.waitForTimeout(800);

  // Buy NBIS twice, set price, sell one (spec §129)
  for (const [q, p] of [['1', '195'], ['1', '210']]) {
    await page.goto(`${base}/investment/buy?symbol=NBIS&quantity=${q}&price=${p}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    await click('Registrar compra');
    await page.waitForTimeout(700);
  }
  await page.goto(`${base}/asset/NBIS`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.getByLabel('Precio actual').fill('239');
  await click('Guardar', { exact: true });
  await page.waitForTimeout(800);
  await shot('05-asset');
  await page.goto(`${base}/investment/sell?symbol=NBIS&quantity=1&price=247`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await shot('06-sell-preview');
  await click('Registrar venta');
  await page.waitForTimeout(800);

  // Budget + recurring
  await page.goto(`${base}/budget/new`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.getByLabel('Monto').first().fill('4000');
  // QAE-001: the categories are a list field now (open it, tick «Comida», close it), not chips.
  await page.getByLabel(/^Categorías:/).first().click();
  await page.waitForTimeout(500);
  await page.getByRole('checkbox', { name: 'Comida' }).first().click();
  await click('Listo', { exact: true });
  await click('Guardar', { exact: true });
  await page.waitForTimeout(800);
  await page.goto(`${base}/recurring/new`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.getByPlaceholder('Netflix, renta, internet…').fill('Netflix');
  await page.getByLabel('Monto').first().fill('299');
  await page.getByLabel('Es una suscripción').click();
  await page.getByRole('button', { name: 'Otra fecha' }).click();
  await page.getByLabel('Fecha (AAAA-MM-DD)').fill('2026-09-28');
  await click('Guardar', { exact: true });
  await page.waitForTimeout(800);

  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1800);
  await shot('07-home');
  await page.mouse.move(195, 400);
  await page.mouse.wheel(0, 900);
  await shot('08-home-scroll');
  await page.mouse.move(195, 400);
  await page.mouse.wheel(0, 900);
  await shot('09-home-scroll2');
  for (const [path, name] of [['/movements', '10-movements'], ['/budget', '11-budget'], ['/investments', '12-investments'], ['/safe-to-spend', '13-safe'], ['/stats', '14-stats'], ['/accounts', '15-accounts'], ['/recurring', '16-recurring'], ['/more', '17-more'], ['/settings', '18-settings']]) {
    await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1300);
    await shot(name);
  }
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Registrar movimiento' }).click();
  await shot('19-add-menu');
}
