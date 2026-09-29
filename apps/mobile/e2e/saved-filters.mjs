// Saludo del administrador en color de acento; filtros guardados en Movimientos y Notificaciones.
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
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('5000');
  await click('Empezar', { wait: 3000 });

  // The admin's name in the accent color (not the regular text color).
  const name = page.getByText('Administrador', { exact: true }).first();
  const color = await name.evaluate((el) => getComputedStyle(el).color);
  const plain = await page.getByText('Balance disponible', { exact: false }).first().evaluate((el) => getComputedStyle(el).color);
  await shot('sf1-greeting');
  if (color === plain || color === 'rgb(0, 0, 0)') throw new Error(`el nombre del admin debería ir en color de acento: ${color}`);
  // Light: the accent green of amounts (#587300, like Seguro para gastar); dark: the accent lime (#AFFF2F).
  if (color !== 'rgb(88, 115, 0)') throw new Error(`en tema claro el nombre debería ser #587300: ${color}`);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload({ waitUntil: 'networkidle' }); await wait(3000);
  const dark = await page.getByText('Administrador', { exact: true }).first().evaluate((el) => getComputedStyle(el).color);
  await shot('sf1b-greeting-dark');
  if (dark !== 'rgb(175, 255, 47)') throw new Error(`en tema oscuro el nombre debería ser #AFFF2F: ${dark}`);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload({ waitUntil: 'networkidle' }); await wait(3000);

  // Two expenses: one this month, one in an earlier month.
  const d = new Date();
  const old = new Date(d.getFullYear(), d.getMonth() - 2, 10);
  const oldIso = `${old.getFullYear()}-${String(old.getMonth() + 1).padStart(2, '0')}-10`;
  await page.goto(`${base}/gasto-rapido?amount=120&concept=Starbucks`, { waitUntil: 'networkidle' }); await wait(2000);
  await click('Listo', { wait: 1000 });
  await page.goto(`${base}/gasto-rapido?amount=300&concept=Cinepolis&date=${oldIso}`, { waitUntil: 'networkidle' }); await wait(2000);
  await click('Listo', { wait: 1000 });

  await page.goto(`${base}/movements`, { waitUntil: 'networkidle' }); await wait(2500);
  if (!(await text()).includes('Cinepolis')) throw new Error('debería ver todos los movimientos');
  await click('Filtros', { wait: 800 });
  await click('Este mes', { exact: true, wait: 1000 });
  if ((await text()).includes('Cinepolis')) throw new Error('«Este mes» no debería mostrar el gasto de hace dos meses');
  await click('+ Guardar filtro', { exact: true, wait: 800 });
  await page.getByLabel('Nombre del filtro').fill('Mes actual');
  await click('Guardar', { exact: true, wait: 1200 });
  await shot('sf2-saved');

  // After reloading, the saved filter applies with one tap.
  await page.reload({ waitUntil: 'networkidle' }); await wait(3000);
  if (!(await text()).includes('Cinepolis')) throw new Error('al recargar empieza sin filtro');
  await click('Aplicar filtro Mes actual', { exact: true, wait: 1200 });
  if ((await text()).includes('Cinepolis') || !(await text()).includes('Starbucks')) throw new Error('el filtro guardado no se aplicó');
  await shot('sf3-applied');
  // Tapping it again clears it.
  await click('Aplicar filtro Mes actual', { exact: true, wait: 1200 });
  if (!(await text()).includes('Cinepolis')) throw new Error('tocarlo otra vez debería quitar el filtro');
  await click('Borrar filtro Mes actual', { exact: true, wait: 1000 });
  if ((await page.getByRole('button', { name: 'Aplicar filtro Mes actual' }).count()) > 0) throw new Error('el filtro no se borró');

  // Notifications: filter by kind and save it.
  await page.goto(`${base}/notifications`, { waitUntil: 'networkidle' }); await wait(2000);
  await click('Seguridad', { exact: true, wait: 800 });
  await click('+ Guardar filtro', { exact: true, wait: 800 });
  await page.getByLabel('Nombre del filtro').fill('Alertas');
  await click('Guardar', { exact: true, wait: 1200 });
  await page.reload({ waitUntil: 'networkidle' }); await wait(2500);
  if ((await page.getByRole('button', { name: 'Aplicar filtro Alertas' }).count()) === 0) throw new Error('el filtro de notificaciones no se guardó');
  await shot('sf4-notifications');
}
