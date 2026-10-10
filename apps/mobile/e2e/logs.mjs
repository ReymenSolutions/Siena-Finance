// Administración → Registros: un error de la app llega al servidor ya redactado, se ve filtrado, y la limpieza se
// puede simular. Necesita el stack con SIENA_E2E_ADMIN_PASSWORD.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base }) {
  const wait = (ms = 1200) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 900); };
  const expectText = async (t, why) => { if (!(await text()).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text()).slice(0, 700)}`); };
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

  // The app reports an error (a synthetic event: the browser does not count it as an uncaught page error).
  await page.evaluate(() => window.dispatchEvent(new ErrorEvent('error', { message: 'x', error: new Error('Prueba de registro con sst_abcdefghijklmnopqrstuvwxyz0123456789 y ana@correo.com') })));
  await wait(1500);

  await page.goto(`${base}/logs`, { waitUntil: 'networkidle' });
  await wait(2500);
  await expectText('Registros', 'pantalla de registros');
  await expectText('Prueba de registro', 'el error de la app llegó al servidor');
  const body = await text();
  if (body.includes('sst_abcdef') || body.includes('ana@correo.com')) throw new Error('el registro debería estar redactado');
  await shot('lg1-registros');

  await page.getByText('Prueba de registro', { exact: false }).first().click();
  await wait(900);
  await expectText('Request ID', 'detalle con Request ID');
  await click('Copiar este registro', { wait: 400 });
  await expectText('Copiado al portapapeles', 'confirmación visible al copiar un registro');
  await shot('lg2-detalle');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Cerrar' }).first().click().catch(() => undefined);
  await wait(500);

  // Search by one word: finds the test error, and a word that matches nothing says so.
  await page.getByLabel('Buscar en los registros').fill('Prueba de registro');
  await wait(1500);
  await expectText('Prueba de registro', 'búsqueda por una palabra');
  await shot('lg3-busqueda');
  await page.getByLabel('Buscar en los registros').fill('palabra-que-no-existe-xyz');
  await wait(1500);
  await expectText('Sin resultados para', 'búsqueda sin coincidencias');
  await page.getByLabel('Buscar en los registros').fill('');
  await wait(1200);

  await click('Simular limpieza', { wait: 1500 });
  await expectText('Se eliminarían', 'resultado de la simulación');
  await click('Copiar errores recientes', { wait: 600 });
  await expectText('Copiado al portapapeles', 'confirmación visible al copiar errores');
  console.log('logs ok');
}
