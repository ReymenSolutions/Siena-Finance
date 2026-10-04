// Si al abrir Siena el servidor no contesta bien la verificación de sesión (p. ej. reiniciándose
// durante una actualización), la app no debe quedarse «desconectada» hasta cerrarla: en cuanto el
// servidor vuelve, Administración y Mi cuenta funcionan sin cerrar sesión ni recargar.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base }) {
  const wait = (ms = 900) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 700); };
  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(3000);
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('1000');
  await click('Empezar', { wait: 3000 });

  // Open Siena while the session check gets a non-answer (a proxy page instead of the server).
  let blips = 0;
  await page.route('**/api/auth/v1/check', async (route) => {
    if (blips++ < 2) return route.fulfill({ status: 200, contentType: 'text/html', body: '<html>actualizando</html>' });
    return route.continue();
  });
  await page.goto(`${base}/more`, { waitUntil: 'networkidle' });
  await wait(3000);
  if (blips === 0) throw new Error('la prueba no simuló la falla');
  // The server is back: without reloading, Administración works.
  await click('Administración', { wait: 3000 });
  const t = await text();
  if (!t.includes('Cuentas activas')) throw new Error(`Administración debería cargar al volver el servidor:\n${t.slice(0, 400)}`);
  await shot('blip1-admin');
  await page.goBack(); await wait(1500);
  await page.goto(`${base}/account`, { waitUntil: 'networkidle' }); await wait(2500);
  if ((await text()).includes('Sin cuenta en este dispositivo')) throw new Error('Mi cuenta no debería decir «Sin cuenta»');
  console.log('session blip ok');
}
