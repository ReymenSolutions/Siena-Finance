// Cuentas por usuario (stack con SIENA_E2E_ADMIN_PASSWORD): página de inicio de sesión
// (mostrar/ocultar contraseña, mensaje genérico), invitación, datos separados por cuenta
// en el mismo navegador, «¿Olvidaste tu contraseña?» con el enlace del correo.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base, newDevice }) {
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };
  const text = (p) => p.locator('body').innerText();
  const signIn = async (p, email, password) => {
    await p.goto(`${base}/login/`, { waitUntil: 'networkidle' });
    await p.locator('#login-email').fill(email);
    await p.locator('#login-password').fill(password);
    await p.locator('#login button[type="submit"]').click();
    await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
    await wait(p, 2500);
  };
  const onboard = async (p, name, account, amount) => {
    await click(p, 'Continuar');
    await p.getByPlaceholder('Tu nombre').fill(name);
    await p.getByPlaceholder('Ej. Cuenta de Ahorros').fill(account);
    await p.getByLabel('Monto').first().fill(amount);
    await click(p, 'Empezar', { wait: 2000 });
  };
  const signOut = async (p) => {
    await p.goto(`${base}/account`, { waitUntil: 'networkidle' });
    await wait(p, 2000);
    await click(p, 'Cerrar sesión', { exact: true, wait: 600 });
    await p.getByRole('button', { name: 'Cerrar sesión', exact: true }).last().click();
    await p.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 });
  };

  // 1. Without a session the app is not served: the login page is.
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  if (!page.url().includes('/login/')) throw new Error(`sin sesión debería mostrar el inicio de sesión: ${page.url()}`);
  // Show / hide the password.
  await page.locator('#login-password').fill('secreta-de-prueba');
  if ((await page.locator('#login-password').getAttribute('type')) !== 'password') throw new Error('la contraseña debería estar oculta');
  await page.getByRole('button', { name: 'Mostrar contraseña' }).first().click();
  if ((await page.locator('#login-password').getAttribute('type')) !== 'text') throw new Error('«Mostrar contraseña» no la mostró');
  await shot('ac1-login-visible');
  await page.getByRole('button', { name: 'Ocultar contraseña' }).first().click();
  if ((await page.locator('#login-password').getAttribute('type')) !== 'password') throw new Error('«Ocultar contraseña» no la ocultó');
  // Unknown email and wrong password: the same message.
  await page.locator('#login-email').fill('nadie@siena.test');
  await page.locator('#login button[type="submit"]').click();
  await wait(page);
  const m1 = await page.locator('#login .message').innerText();
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill('otra-equivocada-larga');
  await page.locator('#login button[type="submit"]').click();
  await wait(page);
  const m2 = await page.locator('#login .message').innerText();
  if (!m1 || m1 !== m2) throw new Error(`mensajes distintos: «${m1}» vs «${m2}»`);

  // 2. The admin signs in and sets up their finances.
  await signIn(page, ADMIN.email, ADMIN.password);
  await onboard(page, 'Reynol', 'BBVA', '20000');
  if (!(await text(page)).includes('Reynol')) throw new Error('el administrador no entró a su inicio');

  // 3. Invites Ana.
  await page.goto(`${base}/users`, { waitUntil: 'networkidle' });
  await wait(page, 2000);
  await click(page, 'Invitar a alguien');
  await page.getByLabel('Correo').fill('ana@siena.test');
  await click(page, 'Crear invitación', { wait: 1500 });
  const invite = /https?:\/\/\S+#invite=sui_[A-Za-z0-9_-]{43}/.exec(await text(page))?.[0];
  if (!invite) throw new Error('no apareció el enlace de invitación');
  await shot('ac2-invite');

  // 4. Ana, on another computer, accepts: her account starts empty (her own data).
  const ana = await newDevice();
  await ana.goto(invite.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' });
  await wait(ana);
  if ((await ana.locator('#invite-email').inputValue()) !== 'ana@siena.test') throw new Error('la invitación no mostró su correo');
  if (ana.url().includes('#invite=')) throw new Error('el token debería salir de la barra de direcciones');
  await ana.locator('#invite-name').fill('Ana');
  await ana.locator('#invite-password').fill('123456789012');
  await ana.locator('#invite-confirm').fill('123456789012');
  await ana.locator('#invite button[type="submit"]').click();
  await wait(ana);
  if (!(await ana.locator('#invite .message').innerText()).includes('común')) throw new Error('debería rechazar una contraseña común');
  await ana.locator('#invite-password').fill('mi frase secreta de ana');
  await ana.locator('#invite-confirm').fill('mi frase secreta de ana');
  await ana.locator('#invite button[type="submit"]').click();
  await ana.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(ana, 2500);
  const anaStart = await text(ana);
  if (anaStart.includes('BBVA') || anaStart.includes('Reynol')) throw new Error('Ana ve datos del administrador');
  await click(ana, 'Continuar');
  if ((await ana.getByPlaceholder('Tu nombre').inputValue()) !== 'Ana') throw new Error('el nombre debería venir de la cuenta');
  await ana.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Santander');
  await ana.getByLabel('Monto').first().fill('5000');
  await click(ana, 'Empezar', { wait: 2000 });
  await shot('ac3-ana-home', ana);


  // 5. Same browser, another account: the admin signs in on Ana's computer, gets his own
  //    data from the server (docs/adr/0003) and never sees hers.
  await signOut(ana);
  await signIn(ana, ADMIN.email, ADMIN.password);
  await ana.goto(`${base}/accounts`, { waitUntil: 'networkidle' });
  await wait(ana, 2500);
  const adminThere = await text(ana);
  if (adminThere.includes('Santander') || !adminThere.includes('BBVA')) throw new Error(`otra cuenta en el mismo navegador debería ver solo sus datos: ${adminThere.slice(0, 300)}`);
  await shot('ac5-other-account', ana);
  await signOut(ana);

  // 6. Ana forgot her password: the emailed link sets a new one; the old one stops working.
  await ana.goto(`${base}/login/#forgot`, { waitUntil: 'networkidle' });
  await ana.locator('#forgot-email').fill('ana@siena.test');
  await ana.locator('#forgot button[type="submit"]').click();
  await wait(ana);
  if (!(await ana.locator('#forgot .message').innerText()).includes('Si hay una cuenta')) throw new Error('respuesta de «olvidé» inesperada');
  const mails = await (await fetch(`${base}/__e2e/mails`)).json();
  const reset = /https?:\/\/\S+#reset=spr_[A-Za-z0-9_-]{43}/.exec(mails.findLast((m) => m.to === 'ana@siena.test' && /restablece/.test(m.subject))?.text ?? '')?.[0];
  if (!reset) throw new Error('no llegó el correo de restablecimiento');
  await ana.goto(reset.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' });
  await wait(ana);
  if (!(await ana.locator('#reset-lead').innerText()).includes('a***@siena.test')) throw new Error('el enlace de restablecimiento no se validó');
  await ana.locator('#reset-password').fill('la nueva frase de ana 2026');
  await ana.locator('#reset-confirm').fill('la nueva frase de ana 2026');
  await shot('ac4-reset', ana);
  await ana.locator('#reset button[type="submit"]').click();
  await wait(ana);
  if (!(await ana.locator('#login .message').innerText()).includes('nueva contraseña')) throw new Error('no confirmó el cambio de contraseña');
  await ana.locator('#login-email').fill('ana@siena.test');
  await ana.locator('#login-password').fill('mi frase secreta de ana');
  await ana.locator('#login button[type="submit"]').click();
  await wait(ana);
  if (!ana.url().includes('/login/')) throw new Error('la contraseña anterior no debería funcionar');
  await signIn(ana, 'ana@siena.test', 'la nueva frase de ana 2026');
  await ana.goto(`${base}/accounts`, { waitUntil: 'networkidle' });
  await wait(ana, 2500);
  const back = await text(ana);
  if (!back.includes('Santander')) throw new Error(`Ana debería recuperar sus datos al volver a entrar: ${ana.url()} ${back.slice(0, 300)}`);

  // 7. The admin's own data is untouched.
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await wait(page, 2500);
  const adminHome = await text(page);
  if (!adminHome.includes('Reynol') || adminHome.includes('Santander')) throw new Error('los datos del administrador cambiaron');
  console.log('accounts ok');
}
