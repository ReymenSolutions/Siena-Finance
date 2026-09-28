// Una sola pantalla de inicio de sesión (stack con SIENA_E2E_ADMIN_PASSWORD): contraseña y
// Face ID (llave de acceso, verificada por el servidor) en la misma página. Con el
// autenticador virtual de Chrome: registrar la llave en Mi cuenta (pide contraseña), cerrar
// sesión, entrar con Face ID sin escribir el correo; si se cancela, lo escrito sigue ahí y
// la contraseña funciona; ya no hay un segundo candado después de entrar.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base }) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  const wait = (ms = 1500) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 700); };

  // Password sign-in, first time (no passkey registered yet).
  await page.goto(`${base}/login/#login`, { waitUntil: 'networkidle' });
  if (!(await page.locator('#passkey-login').isVisible())) throw new Error('la opción de Face ID debería estar en la misma pantalla');
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }); await wait(3500);
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('4321');
  await click('Empezar', { wait: 2500 });

  // Register this device's passkey (asks for the password).
  await page.goto(`${base}/account`, { waitUntil: 'networkidle' }); await wait(2500);
  await click('Agregar este dispositivo');
  await page.getByLabel('Contraseña', { exact: true }).last().fill('no es la contraseña');
  await click('Continuar', { exact: true, wait: 2000 });
  if (!(await text()).includes('no es correcta')) throw new Error('registrar una llave debería pedir la contraseña correcta');
  await page.getByLabel('Contraseña', { exact: true }).last().fill(ADMIN.password);
  await click('Continuar', { exact: true, wait: 3000 });
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
  if (credentials.length !== 1) throw new Error('no se registró la llave en el autenticador');
  if (!(await text()).includes('Usada') && !(await text()).includes('Aún sin usar')) throw new Error(`la llave debería aparecer en Mi cuenta: ${(await text()).slice(0, 400)}`);
  await shot('pk1-account');

  // Chrome's virtual authenticator would accept the keyboard/autofill passkey suggestion of the
  // sign-in page on its own (a person has to pick it): presence is only simulated for the button.
  const presence = (enabled) => cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled });
  await presence(false);
  // Sign out.
  await click('Cerrar sesión', { exact: true, wait: 600 });
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).last().click();
  await page.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 }); await wait();

  // Face ID fails (not verified): generic message, and what was typed is still there; the password works.
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await presence(true);
  await page.locator('#passkey-login').click(); await wait(3000);
  await presence(false);
  const msg = await page.locator('#login .message').innerText();
  if (!msg) throw new Error('un Face ID fallido debería explicar qué hacer');
  if ((await page.locator('#login-email').inputValue()) !== ADMIN.email || (await page.locator('#login-password').inputValue()) !== ADMIN.password) throw new Error('cambiar de método no debería borrar lo escrito');
  if (!page.url().includes('/login')) throw new Error('un Face ID fallido no debería entrar');
  await shot('pk2-failed');

  // Face ID verified: in, without typing anything, and no second lock screen.
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
  await page.locator('#login-email').fill('');
  await page.locator('#login-password').fill('');
  await presence(true);
  await page.locator('#passkey-login').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }); await wait(4000);
  const home = await text();
  if (!home.includes('$4,321')) throw new Error(`con Face ID debería entrar a sus datos: ${home.slice(0, 300)}`);
  if (home.includes('Inicia sesión')) throw new Error('no debería haber un segundo candado después de entrar');
  await shot('pk3-in');

  await presence(false);
  // The password still works on the same screen.
  await page.goto(`${base}/account`, { waitUntil: 'networkidle' }); await wait(2000);
  await click('Cerrar sesión', { exact: true, wait: 600 });
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).last().click();
  await page.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 }); await wait();
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }); await wait(3000);
  if (!(await text()).includes('$4,321')) throw new Error('con contraseña también debería entrar');
  console.log('passkeys ok');
}
