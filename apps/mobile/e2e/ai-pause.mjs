// El administrador pausa la IA para todos desde Mi cuenta: las funciones con IA se ven atenuadas
// con candado, el servidor las rechaza y no cuenta usos; al reanudarla todo vuelve.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base }) {
  const wait = (ms = 1200) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 700); };
  const expectText = async (t, why) => { if (!(await text()).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text()).slice(0, 500)}`); };
  const parse = () => page.request.post(`${base}/api/ai/v1/parse`, {
    headers: { 'content-type': 'application/json', 'x-siena-request': '1', origin: base, 'sec-fetch-site': 'same-origin' },
    data: { text: 'súper 250', today: '2026-09-30', baseCurrency: 'MXN', categories: [], assets: [] },
  });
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
  // «Escanear recibo» in the + menu (not there by default).
  await page.goto(`${base}/add-menu-settings`, { waitUntil: 'networkidle' }); await wait(1500);
  await page.getByLabel('Mostrar Escanear recibo').first().click(); await wait(800);

  // Pause from Administración.
  await page.goto(`${base}/admin`, { waitUntil: 'networkidle' }); await wait(2500);
  // «Probar la IA» checks key, balance and model end to end.
  await click('Probar la IA', { wait: 2000 });
  await expectText('La IA responde bien', 'resultado de Probar la IA');
  await page.getByLabel('Pausar IA para todos').click(); await wait(1500);
  await expectText('IA en pausa para todos', 'confirmación de pausa');
  await shot('ap1-account-paused');
  if ((await parse()).status() !== 503) throw new Error('con la IA en pausa el servidor debería rechazarla');

  // + menu: AI tiles dimmed with a lock; tapping one explains instead of opening it.
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(2500);
  await click('Registrar movimiento', { exact: true, wait: 1200 });
  if ((await page.getByRole('button', { name: 'Escanear recibo, en pausa' }).count()) === 0) throw new Error('«Escanear recibo» debería verse en pausa');
  await shot('ap2-menu-locked');
  await page.getByRole('button', { name: 'Escanear recibo, en pausa' }).first().click(); await wait(800);
  if (page.url().includes('/receipt')) throw new Error('una función en pausa no debería abrirse');
  await expectText('La IA está en pausa temporalmente', 'aviso al tocar');

  // Más: the assistant too; its screen says it is paused.
  await page.goto(`${base}/more`, { waitUntil: 'networkidle' }); await wait(2000);
  await expectText('En pausa temporalmente', 'asistente en pausa en Más');
  await page.goto(`${base}/assistant`, { waitUntil: 'networkidle' }); await wait(2000);
  await expectText('La IA está en pausa', 'pantalla del asistente en pausa');
  await page.goto(`${base}/ai-usage`, { waitUntil: 'networkidle' }); await wait(2000);
  await expectText('La IA está en pausa temporalmente por quien administra el servidor', 'aviso en Uso de IA');

  // Resume.
  await page.goto(`${base}/admin`, { waitUntil: 'networkidle' }); await wait(2500);
  await page.getByLabel('Pausar IA para todos').click(); await wait(1500);
  await expectText('IA reanudada', 'confirmación de reanudar');
  if ((await parse()).status() !== 200) throw new Error('al reanudar la IA debería funcionar');
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(2500);
  await click('Registrar movimiento', { exact: true, wait: 1200 });
  if ((await page.getByRole('button', { name: 'Escanear recibo', exact: true }).count()) === 0) throw new Error('«Escanear recibo» debería volver a estar disponible');
  console.log('ai-pause ok');
}
