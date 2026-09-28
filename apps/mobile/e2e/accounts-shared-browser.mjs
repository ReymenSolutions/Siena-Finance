// Tres cuentas, una tras otra, en el mismo navegador (una computadora o un iPhone compartido):
// cada una empieza, guarda sus datos y se recuerda al volver a abrir. Antes, el almacenamiento
// web de SQLite (6 archivos por sitio) se llenaba y la tercera no podía guardar nada.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };
export default async function ({ page, shot, base }) {
  const wait = (ms = 1500) => page.waitForTimeout(ms);
  const signIn = async (email, password) => {
    await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
    await page.locator('#login-email').fill(email); await page.locator('#login-password').fill(password);
    await page.locator('#login button[type="submit"]').click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }); await wait(2500);
  };
  const onboard = async (name) => {
    await page.getByRole('button', { name: 'Continuar' }).first().click(); await wait(700);
    await page.getByPlaceholder('Tu nombre').fill(name); await page.getByLabel('Monto').first().fill('100');
    await page.getByRole('button', { name: 'Empezar' }).first().click(); await wait(3000);
    const home = await page.locator('body').innerText();
    if (!home.includes('BALANCE DISPONIBLE') || !home.includes(name)) throw new Error(`${name} no llegó a su inicio: ${home.slice(0, 300)}`);
  };
  await signIn(ADMIN.email, ADMIN.password);
  await onboard('Admin');
  // Invite Ana, then sign out and accept on the same browser.
  await page.goto(`${base}/users`, { waitUntil: 'networkidle' }); await wait(2000);
  await page.getByRole('button', { name: 'Invitar a alguien' }).first().click(); await wait(700);
  await page.getByLabel('Correo').fill('ana@siena.test');
  await page.getByRole('button', { name: 'Crear invitación' }).first().click(); await wait(1500);
  const invite = /https?:\/\/\S+#invite=sui_[A-Za-z0-9_-]{43}/.exec(await page.locator('body').innerText())[0];
  await page.goto(`${base}/users`, { waitUntil: 'networkidle' }); await wait(2000);
  await page.getByRole('button', { name: 'Invitar a alguien' }).first().click(); await wait(700);
  await page.getByLabel('Correo').fill('bob@siena.test');
  await page.getByRole('button', { name: 'Crear invitación' }).first().click(); await wait(1500);
  const inviteBob = /https?:\/\/\S+#invite=sui_[A-Za-z0-9_-]{43}/.exec(await page.locator('body').innerText())[0];
  await page.goto(`${base}/account`, { waitUntil: 'networkidle' }); await wait(2000);
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).first().click(); await wait(600);
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).last().click();
  await page.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 });
  await page.goto(invite.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' }); await wait();
  await page.locator('#invite-name').fill('Ana');
  await page.locator('#invite-password').fill('mi frase secreta de ana'); await page.locator('#invite-confirm').fill('mi frase secreta de ana');
  await page.locator('#invite button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }); await wait(2500);
  await onboard('Ana');
  await shot('two-ana');
  await page.goto(`${base}/account`, { waitUntil: 'networkidle' }); await wait(2000);
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).first().click(); await wait(600);
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).last().click();
  await page.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 });
  await page.goto(inviteBob.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' }); await wait();
  await page.locator('#invite-name').fill('Bob');
  await page.locator('#invite-password').fill('la frase secreta de bob'); await page.locator('#invite-confirm').fill('la frase secreta de bob');
  await page.locator('#invite button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }); await wait(2500);
  await onboard('Bob');

  // Reopen: does it remember?
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(3000);
  const again = await page.locator('body').innerText();
  if (!again.includes('Bob') || again.includes('Empecemos')) throw new Error(`al volver a abrir debería seguir la cuenta de Bob: ${again.slice(0, 300)}`);
}
