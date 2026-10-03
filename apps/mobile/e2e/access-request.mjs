// «Solicitar acceso»: alguien sin cuenta la pide desde el inicio de sesión, el administrador
// la aprueba en Mi cuenta → Usuarios (se crea la invitación) y la persona crea su cuenta.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base, newDevice }) {
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };

  // The friend, on his phone: no account, asks for one.
  const friend = await newDevice();
  await friend.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await friend.getByRole('link', { name: '¿No tienes cuenta? Solicitar acceso' }).click();
  await wait(friend, 500);
  await friend.locator('#request-name').fill('Diego');
  await friend.locator('#request-email').fill('diego@siena.test');
  await friend.locator('#request-message').fill('Soy Diego, amigo del admin');
  await shot('ar1-request', friend);
  await friend.locator('#request button[type="submit"]').click();
  await wait(friend);
  // A screen of its own says it went through (no doubt, no second request by mistake).
  if (!(await friend.locator('#request .sent').isVisible())) throw new Error('debería mostrarse «Acceso solicitado»');
  const sentText = await friend.locator('#request .sent').innerText();
  if (!sentText.includes('Acceso solicitado') || !sentText.includes('diego@siena.test')) throw new Error(`confirmación incompleta: ${sentText}`);
  if (await friend.locator('#request-name').isVisible()) throw new Error('el formulario debería ocultarse');
  await shot('ar1b-requested', friend);
  await friend.getByRole('button', { name: 'Solicitar de nuevo' }).click();
  if (!(await friend.locator('#request-name').isVisible()) || (await friend.locator('#request .sent').isVisible())) throw new Error('«Solicitar de nuevo» debería volver al formulario');

  // The admin approves it.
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
  await page.goto(`${base}/users`, { waitUntil: 'networkidle' });
  await wait(page, 2500);
  const t = await text(page);
  if (!t.includes('Solicitudes (1)') || !t.includes('diego@siena.test') || !t.includes('Soy Diego')) throw new Error(`debería ver la solicitud: ${t.slice(0, 400)}`);
  await shot('ar2-admin');
  await click(page, 'Aprobar', { exact: true, wait: 2000 });
  const invite = /https?:\/\/\S+#invite=sui_[A-Za-z0-9_-]{43}/.exec(await text(page))?.[0];
  if (!invite) throw new Error('aprobar debería mostrar el enlace de invitación');
  // Copying confirms on the button itself (a toast would hide behind the sheet).
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }).catch(() => undefined);
  await click(page, 'Copiar enlace', { exact: true, wait: 800 });
  if ((await page.getByRole('button', { name: 'Enlace copiado' }).count()) === 0) throw new Error('copiar debería confirmarse en el botón');
  await shot('ar2b-copied');

  // The friend opens the link and creates his account.
  await friend.goto(invite.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' });
  await wait(friend);
  if ((await friend.locator('#invite-email').inputValue()) !== 'diego@siena.test') throw new Error('la invitación debería traer su correo');
  await friend.locator('#invite-name').fill('Diego');
  await friend.locator('#invite-password').fill('cielo azul sobre el monte verde');
  await friend.locator('#invite-confirm').fill('cielo azul sobre el monte verde');
  await friend.locator('#invite button[type="submit"]').click();
  await friend.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(friend, 3000);
  if ((await text(friend)).includes('Inicia sesión')) throw new Error('debería entrar a Siena');
  await shot('ar3-friend-in', friend);

  // The admin manages him in the «Usuarios» tab: edit, inactivate, reactivate, remove.
  const tryLogin = async (email) => {
    const r = await friend.request.post(`${base}/api/auth/v1/login`, { headers: { 'content-type': 'application/json', 'x-siena-request': '1', origin: base, 'sec-fetch-site': 'same-origin' }, data: { email, password: 'cielo azul sobre el monte verde' } });
    return r.status();
  };
  await page.goto(`${base}/users`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  const users = await text(page);
  if (!users.includes('Usuarios (2)') || !users.includes('Activa')) throw new Error(`debería ver los 2 usuarios activos: ${users.slice(0, 400)}`);
  await page.getByRole('button', { name: /^Diego, Activa/ }).click(); await wait(page);
  await page.getByLabel('Nombre del usuario').fill('Diego Pérez');
  await page.getByLabel('Correo del usuario').fill('diego.perez@siena.test');
  await click(page, 'Guardar cambios', { exact: true, wait: 2500 });
  if (!(await text(page)).includes('diego.perez@siena.test')) throw new Error('los cambios no se guardaron');
  await shot('ar4-users');
  if ((await tryLogin('diego.perez@siena.test')) !== 200) throw new Error('debería entrar con su nuevo correo');

  await page.getByRole('button', { name: /^Diego Pérez, Activa/ }).click(); await wait(page);
  await click(page, 'Inactivar', { exact: true });
  await page.getByRole('button', { name: 'Inactivar', exact: true }).last().click(); await wait(page, 2500);
  await click(page, 'Inactivos (1)', { wait: 800 });
  await shot('ar5-inactive');
  if (!(await text(page)).includes('Inactiva')) throw new Error('debería aparecer inactiva');
  if ((await tryLogin('diego.perez@siena.test')) !== 401) throw new Error('inactivo no debería entrar');

  await page.getByRole('button', { name: /^Diego Pérez, Inactiva/ }).click(); await wait(page);
  await click(page, 'Reactivar', { exact: true, wait: 2500 });
  if ((await tryLogin('diego.perez@siena.test')) !== 200) throw new Error('reactivado debería entrar');

  await click(page, 'Todos (2)', { wait: 800 });
  await page.getByRole('button', { name: /^Diego Pérez, Activa/ }).click(); await wait(page);
  await click(page, 'Eliminar', { exact: true });
  await page.getByRole('button', { name: 'Eliminar', exact: true }).last().click(); await wait(page, 2500);
  if (!(await text(page)).includes('Usuarios (1)')) throw new Error('debería quedar un solo usuario');
  if ((await tryLogin('diego.perez@siena.test')) !== 401) throw new Error('eliminado no debería entrar');
  console.log('access-request ok');
}
