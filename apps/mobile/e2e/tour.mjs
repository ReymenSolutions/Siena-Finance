// «Conoce Siena»: tras crear la cuenta aparece el recorrido guiado de Inicio (Siguiente / Omitir),
// no vuelve a salir al recargar, y se puede repetir desde Más.
export const tour = true;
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
  await page.getByLabel('Monto').first().fill('12000');
  await click('Empezar', { wait: 4000 });

  const titles = ['Tu balance disponible', 'Seguro para gastar', 'Registra tus movimientos', 'Notificaciones', 'Modo privado', 'Movimientos', 'Presupuesto', 'Más'];
  for (const [i, title] of titles.entries()) {
    const body = await text();
    if (!body.includes(title)) throw new Error(`paso ${i + 1}: falta «${title}»\n${body.slice(0, 300)}`);
    if (i === 0 || i === 2 || i === 7) await shot(`tour${i + 1}`);
    const last = i === titles.length - 1;
    if (!last && (await page.getByRole('button', { name: 'Omitir', exact: true }).count()) === 0) throw new Error('falta «Omitir»');
    await click(last ? '¡Listo!' : 'Siguiente', { exact: true, wait: 700 });
  }
  if ((await page.getByRole('button', { name: 'Siguiente', exact: true }).count()) > 0) throw new Error('el recorrido debería cerrarse');

  // Seen: it does not come back.
  await page.reload({ waitUntil: 'networkidle' }); await wait(3500);
  if ((await page.getByRole('button', { name: 'Siguiente', exact: true }).count()) > 0) throw new Error('el recorrido no debería repetirse');

  // Más → «Conoce Siena» shows it again; «Omitir» closes it.
  await page.goto(`${base}/more`, { waitUntil: 'networkidle' }); await wait(2000);
  await click('Conoce Siena', { wait: 3000 });
  if (!(await text()).includes('Tu balance disponible')) throw new Error('«Conoce Siena» debería repetir el recorrido');
  await click('Omitir', { exact: true, wait: 800 });
  if ((await page.getByRole('button', { name: 'Siguiente', exact: true }).count()) > 0) throw new Error('«Omitir» debería cerrarlo');
  console.log('tour ok');
}
