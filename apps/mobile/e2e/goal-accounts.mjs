// Metas: «Cuentas que suman». Encender Nu en el fondo de emergencia suma su saldo al avance sin
// mover dinero; apagarlo lo quita. Las tarjetas de crédito no aparecen.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base }) {
  const wait = (ms = 900) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await wait(1800); };
  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(3000);
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('20000');
  await click('Empezar', { wait: 3000 });

  // Nu (savings, $25,000) and a credit card.
  for (const [type, name, amount, placeholder] of [['Ahorro', 'Nu', '25000', 'BBVA Débito'], ['Tarjeta de crédito', 'Banorte Oro', '0', 'American Express']]) {
    await go('/accounts/new');
    await click(type, { exact: true });
    await page.getByPlaceholder(placeholder).fill(name);
    await page.getByLabel('Monto').first().fill(amount);
    await click('Guardar', { exact: true, wait: 2000 });
  }

  await go('/goals/new');
  await page.getByLabel('Nombre de la meta').fill('Fondo de emergencia');
  await page.getByLabel('Monto objetivo').fill('60000');
  await click('Crear meta', { wait: 2500 });
  await go('/goals');
  await page.getByText('Fondo de emergencia').first().click(); await wait(2000);
  let t = await text();
  if (!t.includes('Cuentas que suman')) throw new Error(`falta «Cuentas que suman»:\n${t.slice(0, 600)}`);
  if (t.includes('Banorte Oro')) throw new Error('una tarjeta de crédito no debería poder contar para la meta');

  await page.getByLabel('Contar Nu para Fondo de emergencia').click(); await wait(2000);
  t = await text();
  if (!t.includes('$25,000') || !t.includes('42%')) throw new Error(`con Nu encendida la meta debería llevar $25,000 (42%):\n${t.slice(0, 600)}`);
  await page.getByText('Cuentas que suman').scrollIntoViewIfNeeded();
  await shot('goal1-nu-on');

  await page.getByLabel('Contar Nu para Fondo de emergencia').click(); await wait(2000);
  if ((await text()).includes('42%')) throw new Error('al apagar Nu ya no debería sumar');
  console.log('goal accounts ok');
}
