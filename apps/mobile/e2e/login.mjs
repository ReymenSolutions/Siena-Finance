// Web login against the real deploy (nginx + relay in Docker): the app is only served
// with a session; the session lives in an HttpOnly cookie; logout ends it.
// SIENA_URL=http://localhost:8099 SIENA_WEB_EMAIL=… (SIENA_ADMIN_EMAIL, «admin» por defecto) SIENA_WEB_PASSWORD=… SIENA_E2E_HEADERS='{"X-Forwarded-Proto":"https","X-Real-IP":"203.0.113.9"}'
export default async function ({ page, shot, base }) {
  const password = process.env.SIENA_WEB_PASSWORD;
  if (!password) throw new Error('Falta SIENA_WEB_PASSWORD');
  const body = () => page.locator('body').innerText();
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  if (!page.url().endsWith('/login/')) throw new Error(`sin sesión debería ir al login: ${page.url()}`);
  const email = process.env.SIENA_WEB_EMAIL ?? 'admin';
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill('equivocada');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByText('Correo o contraseña incorrectos.').waitFor({ timeout: 10_000 });
  await shot('l1-login-error');
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.waitForURL(`${base}/**`, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Continuar' }).first().waitFor({ timeout: 20_000 });
  // The session cookie is invisible to JavaScript.
  const visible = await page.evaluate(() => document.cookie);
  if (visible.includes('siena_session')) throw new Error('la cookie de sesión es visible para JavaScript');
  const cookies = await page.context().cookies();
  const session = cookies.find((c) => c.name.endsWith('siena_session'));
  if (!session || !session.httpOnly || session.sameSite !== 'Strict') throw new Error(`cookie de sesión insegura: ${JSON.stringify(session && { ...session, value: '…' })}`);
  await page.getByRole('button', { name: 'Continuar' }).first().click();
  await page.waitForTimeout(700);
  await page.getByLabel('Monto').first().fill('1000');
  await page.getByRole('button', { name: 'Empezar' }).first().click();
  await page.waitForTimeout(1500);
  // Paired automatically through the session: sessions are listed, this one marked.
  await page.goto(`${base}/sessions`, { waitUntil: 'networkidle' });
  await page.getByText('(este)').first().waitFor({ timeout: 15_000 });
  await shot('l2-sessions');
  await page.getByRole('button', { name: 'Cerrar sesión en este navegador' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Cerrar', exact: true }).last().click();
  await page.waitForURL(`${base}/login/`, { timeout: 15_000 });
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  if (!page.url().endsWith('/login/')) throw new Error('tras cerrar sesión la app sigue accesible');
  if (!(await body()).includes('Contraseña')) throw new Error('no volvió al login');
  console.log('login ok');
}
