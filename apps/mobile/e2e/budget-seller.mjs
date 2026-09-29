// Presupuesto recomendado sin nómina (vende ceviches): ventas que varían, gastos del negocio
// restados, «Mes más bajo» por defecto y presupuesto semanal sugerido.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base }) {
  const wait = (ms = 1500) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 700); };
  const expectText = async (t, why) => { if (!(await text()).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text()).slice(0, 900)}`); };
  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(3000);
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Efectivo');
  await page.getByLabel('Monto').first().fill('0');
  await click('Empezar', { wait: 3000 });

  const d = new Date();
  const month = (back) => {
    const m = new Date(d.getFullYear(), d.getMonth() - back, 1);
    return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
  };
  const income = async (amount, date) => {
    await page.goto(`${base}/income/new`, { waitUntil: 'networkidle' }); await wait(1200);
    await page.getByLabel('Monto').first().fill(amount);
    await click('Otra fecha', { exact: true, wait: 300 });
    await page.getByLabel('Fecha (AAAA-MM-DD)').fill(date);
    await click('Guardar', { exact: true, wait: 1500 });
  };
  // Started recording 4 months ago (that partial month is left out). Then sales: $20,000, $12,000 and $16,000.
  await income('300', `${month(4)}-25`);
  for (const [back, half] of [[3, '10000'], [2, '6000'], [1, '8000']]) {
    await income(half, `${month(back)}-05`);
    await income(half, `${month(back)}-20`);
    // Supplies (fish, lemons): $4,000 a month, as «Compras».
    await page.goto(`${base}/gasto-rapido?amount=4000&concept=Pescado&category=Compras&date=${month(back)}-06`, { waitUntil: 'networkidle' }); await wait(1500);
    await click('Listo', { wait: 800 });
  }

  await page.goto(`${base}/budget/recommend`, { waitUntil: 'networkidle' }); await wait(3000);
  await expectText('Tus ingresos no son fijos', 'sin nómina, muestra los meses');
  await expectText('Mes más bajo (recomendado)', 'ingreso variable: el mes más bajo');
  await expectText('$12,000', 'el mes más bajo sin gastos del negocio');
  await shot('bs1-seller');

  // Supplies are business costs: the lowest month becomes $12,000 − $4,000.
  await page.getByRole('button', { name: /Compras$/ }).first().click(); await wait(1500);
  await expectText('Ventas del mes', 'con negocio, separa ventas');
  await expectText('Gastos del negocio', 'con negocio, resta sus gastos');
  await expectText('$8,000', 'ganancia del mes más bajo');
  await expectText('Quincenal (sugerido)', 'dos ventas al mes: quincenal (con ventas casi diarias sería semanal)');
  await expectText('te sugerimos 15%', 'colchón para ingreso variable');
  await shot('bs2-business');

  // «Mes típico» uses the middle month: $16,000 − $4,000.
  await click('Mes típico', { exact: false, wait: 1200 });
  await expectText('$12,000', 'mes típico');
}
