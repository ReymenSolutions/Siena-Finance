// Menú +: accesos rápidos a Deudas e Inversiones (en lugar de «Me deben»).
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base }) {
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };
  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(page, 3000);
  await click(page, 'Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('1000');
  await click(page, 'Empezar', { wait: 2500 });

  await click(page, 'Registrar movimiento', { exact: true, wait: 1200 });
  for (const label of ['Cuentas', 'Deudas', 'Inversiones']) {
    if ((await page.getByRole('button', { name: label, exact: true }).count()) === 0) throw new Error(`falta «${label}» en el menú +`);
  }
  if ((await page.getByRole('button', { name: 'Me deben', exact: true }).count()) > 0) throw new Error('«Me deben» ya no debería estar en el menú por defecto');
  // Default order, three per row.
  const expected = ['Cuentas', 'Transferencia', 'Deudas', 'Registro por frase', 'Gasto rápido', 'Frecuente', 'Venta de acción', 'Compra de acción', 'Inversiones'];
  const labels = (await page.locator('[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).filter((l) => expected.includes(l));
  const tiles = labels.slice(-expected.length);
  if (tiles.join('|') !== expected.join('|')) throw new Error(`orden del menú +: ${tiles.join(', ')}`);
  await shot('am1-menu');
  await click(page, 'Deudas', { exact: true, wait: 2000 });
  if (!page.url().includes('/debts')) throw new Error(`Deudas debería abrir la pantalla de deudas: ${page.url()}`);
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  await click(page, 'Registrar movimiento', { exact: true, wait: 1200 });
  await click(page, 'Inversiones', { exact: true, wait: 2000 });
  if (!page.url().includes('/investments')) throw new Error(`Inversiones debería abrir inversiones: ${page.url()}`);
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  await click(page, 'Registrar movimiento', { exact: true, wait: 1200 });
  await click(page, 'Cuentas', { exact: true, wait: 2000 });
  if (!/\/accounts\/?$/.test(new URL(page.url()).pathname)) throw new Error(`Cuentas debería abrir tus cuentas: ${page.url()}`);
  // Hidden on purpose, it stays hidden (not added back).
  await page.goto(`${base}/add-menu-settings`, { waitUntil: 'networkidle' }); await wait(page, 1500);
  await page.getByLabel('Mostrar Cuentas').first().click(); await wait(page, 800);
  await page.reload({ waitUntil: 'networkidle' }); await wait(page, 2500);
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  await click(page, 'Registrar movimiento', { exact: true, wait: 1200 });
  if ((await page.getByRole('button', { name: 'Cuentas', exact: true }).count()) > 0) throw new Error('«Cuentas» oculta no debería volver al menú');
  console.log('add-menu-shortcuts ok');
}
