// Más: Términos, Privacidad y «Connect with the Dev» (Instagram @reynol_1).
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
  await page.getByLabel('Monto').first().fill('1000');
  await click('Empezar', { wait: 2500 });

  await page.goto(`${base}/more`, { waitUntil: 'networkidle' }); await wait(2000);
  await page.mouse.wheel(0, 3000); await wait(800);
  await shot('ld1-more');
  for (const t of ['Términos de servicio', 'Política de privacidad', 'Connect with the Dev', '@reynol_1']) if (!(await text()).includes(t)) throw new Error(`falta «${t}» en Más`);
  // No internet here: answer Instagram locally and check where it went.
  await page.context().route('https://www.instagram.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
  const [popup] = await Promise.all([page.waitForEvent('popup', { timeout: 10000 }), page.getByText('Connect with the Dev', { exact: true }).click()]);
  if (!popup.url().startsWith('https://www.instagram.com/reynol_1')) throw new Error(`abrió ${popup.url()}`);
  await popup.close();

  await page.getByText('Términos de servicio', { exact: true }).click(); await wait(1500);
  await shot('ld2-terms');
  if (!(await text()).includes('No es asesoría financiera')) throw new Error('términos incompletos');
  await page.goto(`${base}/legal/privacy`, { waitUntil: 'networkidle' }); await wait(1500);
  await shot('ld3-privacy');
  if (!(await text()).includes('Con quién se comparten')) throw new Error('privacidad incompleta');
}
