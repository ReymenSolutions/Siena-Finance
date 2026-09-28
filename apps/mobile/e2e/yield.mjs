// SOFIPOs / rendimiento: tipo de cuenta, institución de la lista o propia, tasas por tramos
// editables y rendimiento estimado; la cuenta llega a otro dispositivo de la misma cuenta.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base, newDevice }) {
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };
  const signIn = async (p) => {
    await p.goto(`${base}/login/`, { waitUntil: 'networkidle' });
    await p.locator('#login-email').fill(ADMIN.email);
    await p.locator('#login-password').fill(ADMIN.password);
    await p.locator('#login button[type="submit"]').click();
    await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
    await wait(p, 3500);
  };
  const expectText = (t, want, why) => { if (!t.includes(want)) throw new Error(`${why}: falta «${want}» en ${t.slice(0, 500)}`); };

  await signIn(page);
  await click(page, 'Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('20000');
  await click(page, 'Empezar', { wait: 2500 });

  // New SOFIPO account: Nu, $40,000, 13% up to $25,000 and 6.8% on the rest.
  await page.goto(`${base}/accounts/new`, { waitUntil: 'networkidle' }); await wait(page, 1500);
  await click(page, 'SOFIPO / rendimiento', { exact: true });
  await page.getByPlaceholder('Nu Cajita').fill('Cajita');
  await page.getByLabel('Monto').first().fill('40000');
  await click(page, 'Nu', { exact: true });
  await page.getByLabel('Hasta, tramo 1').fill('25000');
  await page.getByLabel('Tasa anual, tramo 1').fill('13');
  await click(page, 'Agregar otro tramo');
  await page.getByLabel('Tasa anual, tramo 2').fill('6.8');
  await shot('y1-form');
  await click(page, 'Guardar', { exact: true, wait: 2000 });

  await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await page.getByText('Cajita', { exact: true }).first().click(); await wait(page, 2000);
  let t = await text(page);
  // 25,000 × 13% + 15,000 × 6.8% = 4,270 al año → 355.83 al mes; efectiva 10.68%.
  expectText(t, '$355.83', 'rendimiento mensual');
  expectText(t, '$4,270 al año', 'rendimiento anual');
  expectText(t, 'Hasta $25,000 al 13%', 'primer tramo');
  expectText(t, '10.68%', 'tasa efectiva');
  expectText(t, 'SOFIPO / rendimiento · Nu', 'tipo e institución');
  await shot('y2-detail');

  // Rates change: edit them.
  await click(page, 'Actualizar tasas', { wait: 1500 });
  await page.getByLabel('Tasa anual, tramo 1').fill('12');
  await click(page, 'Guardar', { exact: true, wait: 2000 });
  await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await page.getByText('Cajita', { exact: true }).first().click(); await wait(page, 2000);
  t = await text(page);
  // 25,000 × 12% + 15,000 × 6.8% = 4,020 → 335.00 al mes.
  expectText(t, '$4,020 al año', 'rendimiento tras cambiar la tasa');

  // An institution that is not on the list: typed once, offered next time.
  await page.goto(`${base}/accounts/new`, { waitUntil: 'networkidle' }); await wait(page, 1500);
  await click(page, 'SOFIPO / rendimiento', { exact: true });
  await page.getByPlaceholder('Nu Cajita').fill('Ahorro Finamo');
  await click(page, 'Otra…', { exact: true });
  await page.getByLabel('Nombre de la institución').fill('Finamo');
  await page.getByLabel('Tasa anual, tramo 1').fill('11');
  await click(page, 'Guardar', { exact: true, wait: 2000 });
  await page.goto(`${base}/accounts/new`, { waitUntil: 'networkidle' }); await wait(page, 1500);
  await click(page, 'SOFIPO / rendimiento', { exact: true });
  if ((await page.getByRole('button', { name: 'Finamo', exact: true }).count()) === 0) throw new Error('la institución propia debería aparecer en la lista');
  await shot('y3-own-institution');
  await wait(page, 4000);

  // Same account on another device: the SOFIPO account and its rates arrive.
  const b = await newDevice();
  await signIn(b);
  await b.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(b, 3000);
  await b.getByText('Cajita', { exact: true }).first().click(); await wait(b, 2000);
  expectText(await text(b), 'Hasta $25,000 al 12%', 'el otro dispositivo debería tener la cuenta con sus tasas');
  console.log('yield ok');
}
