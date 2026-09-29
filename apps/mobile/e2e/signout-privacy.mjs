// Cerrar sesión y luego abrir Siena con señal débil o el servidor sin responder: la copia
// guardada de la app abre, pero NO muestra los datos de quien cerró sesión.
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
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Cuenta Secreta');
  await page.getByLabel('Monto').first().fill('4321');
  await click('Empezar', { wait: 3000 });
  // The service worker keeps the app for offline opens.
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(3000);
  if (!(await text()).includes('$4,321')) throw new Error('los datos deberían verse con sesión');

  // The app's page, as the service worker keeps it for opening offline or with a slow server.
  const saved = {};
  for (const path of ['/', '/boot.js', '/sqljs/sql-wasm-browser.js', '/sqljs/sql-wasm-browser.wasm']) {
    const r = await page.request.get(`${base}${path}`);
    saved[path] = { body: await r.body(), contentType: r.headers()['content-type'] };
  }

  // Sign out.
  await page.goto(`${base}/account`, { waitUntil: 'networkidle' }); await wait(2000);
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).first().click(); await wait(600);
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).last().click();
  await page.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 });

  // The saved app opens (weak signal) and the server does not answer who is signed in (restarting after an update: no request is answered).
  // (Here the test plays the service worker's part, so the real one steps aside.)
  await page.evaluate(async () => { for (const r of (await navigator.serviceWorker?.getRegistrations()) ?? []) await r.unregister(); });
  await page.route((u) => u.pathname in saved, (route) => route.fulfill({ status: 200, ...saved[new URL(route.request().url()).pathname] }));
  await page.route('**/api/**', () => undefined); // never answers
  await page.goto(`${base}/`);
  await wait(9000); // the app gives up asking after 6 s
  const after = await text();
  await shot('sp1-after-signout');
  if (after.includes('4,321') || after.includes('Cuenta Secreta')) throw new Error(`sin sesión no debe mostrar los datos:\n${after.slice(0, 400)}`);
  if (!after.includes('Inicia sesión para ver tus datos')) throw new Error(`debería pedir iniciar sesión:\n${after.slice(0, 400)}`);
  console.log('signout-privacy ok');
}
