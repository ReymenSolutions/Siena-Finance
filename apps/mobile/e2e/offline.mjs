// Sin conexión: aviso en la app al perder la conexión (y «Conexión recuperada» al volver),
// deslizar para actualizar sin conexión no se queda colgado, y si el código de la app
// no se puede descargar, un mensaje con «Reintentar» en lugar de la pantalla en blanco.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base }) {
  const wait = (ms = 1500) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 700); };
  const expectText = async (t, why) => { if (!(await text()).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text()).slice(0, 600)}`); };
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

  // Wi‑Fi lost: the bar shows on the screen.
  await page.context().setOffline(true);
  await wait(800);
  await expectText('Sin conexión · Se muestran tus datos guardados', 'aviso sin conexión');
  await shot('of1-offline');

  // Pull to refresh offline: it ends right away with a message.
  await page.evaluate(async () => {
    const target = document.elementFromPoint(195, 400);
    const touch = (y) => new Touch({ identifier: 1, target, pageX: 195, pageY: y, clientX: 195, clientY: y });
    const fire = (type, y) => target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [touch(y)], changedTouches: [touch(y)] }));
    fire('touchstart', 250);
    for (let y = 250; y <= 520; y += 20) { fire('touchmove', y); await new Promise((r) => setTimeout(r, 16)); }
    fire('touchend', 520);
  });
  await wait(1500);
  await expectText('Sin conexión. Se muestran tus datos guardados.', 'deslizar sin conexión');
  if ((await text()).includes('Actualizando…')) throw new Error('deslizar sin conexión no debería quedarse actualizando');

  // Back online.
  await page.context().setOffline(false);
  await wait(600);
  await expectText('Conexión recuperada', 'al volver la conexión');
  await shot('of2-back');
  await wait(3500);
  if ((await text()).includes('Conexión recuperada')) throw new Error('«Conexión recuperada» debería desaparecer');

  // The app's code cannot be downloaded (connection lost during an update): a message, not a blank screen.
  await page.evaluate(async () => { for (const r of (await navigator.serviceWorker?.getRegistrations()) ?? []) await r.unregister(); });
  await page.route(/\/_expo\/static\/js\/web\/entry-.*\.js/, (route) => route.fulfill({ status: 404, body: '' }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await wait(2500);
  await expectText('No se pudo abrir Siena', 'código no descargado');
  if ((await page.getByRole('button', { name: 'Reintentar' }).count()) === 0) throw new Error('falta «Reintentar»');
  await shot('of3-boot');
  // Retry once it can load: the app opens and the message goes away.
  // «Reintentar» turns into a spinning wheel, still there after the reload until Siena opens.
  await page.unroute(/\/_expo\/static\/js\/web\/entry-.*\.js/);
  await page.route(/\/_expo\/static\/js\/web\/entry-.*\.js/, async (route) => { await new Promise((r) => setTimeout(r, 6000)); await route.continue(); });
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await wait(150);
  await expectText('Reintentando…', 'la ruedita en el botón');
  // After the reload, while the app's code is still downloading.
  let seen = false;
  for (let i = 0; i < 20 && !seen; i++) {
    await wait(100);
    seen = await page.evaluate(() => document.body.innerText.includes('Reintentando…')).catch(() => false);
  }
  if (!seen) throw new Error('la ruedita debería seguir después de recargar, mientras carga');
  await shot('of4-retrying');
  await page.unroute(/\/_expo\/static\/js\/web\/entry-.*\.js/);
  await wait(6000);
  if (/Reintentando|No se pudo abrir/.test(await text())) throw new Error('el mensaje debería desaparecer al abrir');
  await expectText('Últimos movimientos', 'la app abre al reintentar');
  console.log('offline ok');
}
