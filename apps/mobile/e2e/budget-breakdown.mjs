// Presupuesto: «¿En qué se va?» con barras por categoría y, con varios presupuestos, filtro.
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
  await page.getByLabel('Monto').first().fill('20000');
  await click(page, 'Empezar', { wait: 2500 });

  const budget = async (scope, name, amount, category) => {
    await page.goto(`${base}/budget/new`, { waitUntil: 'networkidle' }); await wait(page, 1500);
    await page.getByText(scope, { exact: true }).first().click(); await wait(page, 500);
    if (category) await click(page, category);
    await page.getByLabel('Monto').first().fill(amount);
    await click(page, 'Quincenal', { exact: true });
    await page.getByPlaceholder('Restaurantes').fill(name);
    await click(page, 'Guardar', { exact: true, wait: 2000 });
  };
  await budget('Global', 'Quincena', '8000');
  await budget('Por categorías', 'Comida', '3000', 'Comida');

  const expense = async (amount, parent, category) => {
    await page.goto(`${base}/expense/new`, { waitUntil: 'networkidle' }); await wait(page, 1500);
    await page.getByLabel('Monto').first().fill(amount);
    await click(page, parent);
    await click(page, category);
    await click(page, 'Guardar', { exact: true, wait: 1500 });
  };
  await expense('1200', 'Comida', 'Restaurantes');
  await expense('2000', 'Transporte', 'Gasolina');

  await page.goto(`${base}/budget`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  let t = await text(page);
  if (!t.includes('¿En qué se va?') || !t.slice(t.indexOf('¿En qué se va?')).includes('Transporte') || !t.includes('$2,000')) throw new Error(`faltan las barras del presupuesto global: ${t.slice(0, 600)}`);
  await shot('bb1-global');
  // Filter: only the «Comida» budget.
  await page.getByRole('button', { name: 'Comida', exact: true }).last().click(); await wait(page, 800);
  t = await text(page);
  const section = t.slice(t.indexOf('¿En qué se va?'));
  if (section.includes('Transporte') || !section.includes('Restaurantes') || !section.includes('$1,200')) throw new Error(`el filtro «Comida» solo debería mostrar comida: ${section.slice(0, 400)}`);
  await shot('bb2-filtered');
  console.log('budget-breakdown ok');
}
