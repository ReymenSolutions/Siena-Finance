// Notificaciones que llevan a donde se actúa (solicitud de acceso → Usuarios) y el switch
// «Incluir en Balance disponible» por cuenta.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base }) {
  const wait = (ms = 1500) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 700); };
  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(3000);
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Efectivo diario');
  await page.getByLabel('Monto').first().fill('1000');
  await click('Empezar', { wait: 3000 });

  // A second liquid account: Nu with $8,000.
  await page.goto(`${base}/accounts/new`, { waitUntil: 'networkidle' }); await wait();
  await page.getByLabel(/^Tipo de cuenta:/).first().click(); await page.waitForTimeout(400);
  await page.getByText('Débito', { exact: true }).last().click(); await page.waitForTimeout(500);
  await page.getByPlaceholder('BBVA Débito').fill('Nu');
  await page.getByLabel('Monto').first().fill('8000');
  await click('Guardar', { exact: true, wait: 2000 });

  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(3000);
  if (!(await text()).includes('$9,000')) throw new Error('el Balance disponible debería sumar $9,000 con las dos cuentas');

  // Nu out of the Balance disponible, from the account itself.
  await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(2000);
  await page.getByText('Nu', { exact: true }).first().click(); await wait(1500);
  await page.getByLabel('Incluir Nu en Balance disponible').click(); await wait(1500);
  await shot('nl1-account-toggle');
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(3000);
  if (!(await text()).includes('$1,000')) throw new Error('sin Nu, el Balance disponible debería ser $1,000');
  // And back on, from «¿Cómo se calculó?».
  await page.getByLabel('Balance disponible. Ver cómo se calculó').click(); await wait(1000);
  await shot('nl2-explain');
  await page.getByLabel('Incluir Nu en Balance disponible').click(); await wait(2000);
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(3000);
  if (!(await text()).includes('$9,000')) throw new Error('al volver a incluir Nu debería ser $9,000');

  // Someone asks for access: the admin's alert leads to Usuarios.
  const r = await page.request.post(`${base}/api/auth/v1/access-requests`, {
    headers: { 'content-type': 'application/json', 'x-siena-request': '1', origin: base, 'sec-fetch-site': 'same-origin' },
    data: { name: 'Diego', email: 'diego@example.com', message: 'Soy tu hermano' },
  });
  if (r.status() !== 200) throw new Error(`solicitud: ${r.status()} ${await r.text()}`);
  await page.reload({ waitUntil: 'networkidle' }); await wait(5000);
  const bell = page.getByRole('button', { name: /^Notificaciones/ }).first();
  if (!/1 sin leer/.test((await bell.getAttribute('aria-label')) ?? '')) throw new Error(`se esperaba 1 sin leer: ${await bell.getAttribute('aria-label')}`);
  await bell.click(); await wait(1200);
  await shot('nl3-bell');
  if (!/^Notificaciones$/.test((await bell.getAttribute('aria-label')) ?? '')) throw new Error('abrir la campana debería dejarla en 0');
  await page.getByRole('button', { name: /Alguien pidió acceso/ }).first().click(); await wait(2500);
  await shot('nl4-users');
  if (!page.url().includes('/users') || !(await text()).includes('diego@example.com')) throw new Error(`la alerta debería llevar a Usuarios con la solicitud: ${page.url()}`);
}
