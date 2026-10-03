// «IA en la nube» con cuenta: activada por defecto (sin ir a Servidor Siena); apagarla en
// Configuración la apaga en todos los dispositivos de la cuenta y el servidor la respeta.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base, newDevice }) {
  const wait = (p, ms = 900) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };
  const signIn = async (p) => {
    await p.goto(`${base}/login/`, { waitUntil: 'networkidle' });
    await p.locator('#login-email').fill(ADMIN.email);
    await p.locator('#login-password').fill(ADMIN.password);
    await p.locator('#login button[type="submit"]').click();
    await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
    await wait(p, 3000);
  };
  const parse = (p) => p.request.post(`${base}/api/ai/v1/parse`, {
    headers: { 'content-type': 'application/json', 'x-siena-request': '1', origin: base, 'sec-fetch-site': 'same-origin' },
    data: { text: 'súper 250', today: '2026-09-30', baseCurrency: 'MXN', categories: [], assets: [] },
  });
  await signIn(page);
  await click(page, 'Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('1000');
  await click(page, 'Empezar', { wait: 3000 });

  // On by default: the receipt scanner opens straight away.
  await page.goto(`${base}/receipt`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  if ((await text(page)).includes('Activa Siena IA')) throw new Error('con cuenta, la IA debería venir activada');

  // Off from Configuración.
  await page.goto(`${base}/settings`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  if (!(await text(page)).includes('Activada en todos tus dispositivos')) throw new Error(`debería decir que está activada:\n${(await text(page)).slice(0, 600)}`);
  await page.getByLabel('IA en la nube').click(); await wait(page, 1500);
  await page.getByLabel('IA en la nube').scrollIntoViewIfNeeded();
  await shot('cloud1-off');
  if ((await parse(page)).status() !== 403) throw new Error('apagada, el servidor debería rechazar la IA');

  // Another device of the same account: off there too.
  const other = await newDevice();
  await signIn(other);
  await other.goto(`${base}/receipt`, { waitUntil: 'networkidle' }); await wait(other, 2500);
  if (!(await text(other)).includes('Activa Siena IA')) throw new Error(`en otro dispositivo también debería estar apagada:\n${(await text(other)).slice(0, 400)}`);

  // On again from that device: both follow.
  await other.goto(`${base}/settings`, { waitUntil: 'networkidle' }); await wait(other, 2500);
  await other.getByLabel('IA en la nube').click(); await wait(other, 1500);
  if ((await parse(page)).status() !== 200) throw new Error('al activarla de nuevo, la IA debería funcionar');
  console.log('ai cloud ok');
}
