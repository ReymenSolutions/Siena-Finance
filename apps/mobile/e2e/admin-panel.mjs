// «Administración»: desde Más, un panel con lo que importa al admin (cuentas, solicitudes, IA,
// Siena+). Desde ahí da Siena+ a una persona (queda en su historial) y le bloquea la IA: el servidor
// la rechaza y su app la muestra con candado.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base, newDevice }) {
  const wait = (p, ms = 900) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };
  const expectText = async (p, t, why) => { if (!(await text(p)).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text(p)).slice(0, 600)}`); };
  const signIn = async (p, email, password) => {
    await p.goto(`${base}/login/`, { waitUntil: 'networkidle' });
    await p.locator('#login-email').fill(email);
    await p.locator('#login-password').fill(password);
    await p.locator('#login button[type="submit"]').click();
    await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
    await wait(p, 3000);
  };
  const onboard = async (p, account) => {
    await click(p, 'Continuar');
    await p.getByPlaceholder('Ej. Cuenta de Ahorros').fill(account);
    await p.getByLabel('Monto').first().fill('1000');
    await click(p, 'Empezar', { wait: 3000 });
  };
  await signIn(page, ADMIN.email, ADMIN.password);
  await onboard(page, 'BBVA');

  // Ana asks for access from the sign-in page.
  const ana = await newDevice();
  await ana.goto(`${base}/login/#request`, { waitUntil: 'networkidle' });
  await ana.locator('#request-name').fill('Ana');
  await ana.locator('#request-email').fill('ana@siena.test');
  await ana.locator('#request button[type="submit"]').click();
  await wait(ana, 1200);

  // Más → Administración: the request is the first thing the admin sees.
  await page.goto(`${base}/more`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await click(page, 'Administración', { wait: 2500 });
  await expectText(page, '1 persona pidió acceso', 'aviso de solicitud');
  await expectText(page, 'Cuentas activas', 'resumen');
  await expectText(page, 'Pausar IA para todos', 'control de IA en el panel');
  await shot('adm1-panel');
  await page.getByText('Estado del servidor', { exact: true }).scrollIntoViewIfNeeded();
  await expectText(page, 'Espacio en disco', 'estado del servidor');
  await expectText(page, 'Correos de las últimas 24 horas', 'conteo de correos');
  await shot('adm1b-status');
  await click(page, '1 persona pidió acceso', { wait: 2000 });
  await click(page, 'Aprobar', { exact: true, wait: 2000 });
  const invite = /https?:\/\/\S+#invite=sui_[A-Za-z0-9_-]{43}/.exec(await text(page))?.[0];
  if (!invite) throw new Error('aprobar debería dar el enlace de invitación');
  await ana.goto(invite.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' });
  await ana.locator('#invite-name').fill('Ana');
  await ana.locator('#invite-password').fill('mi frase secreta de ana');
  await ana.locator('#invite-confirm').fill('mi frase secreta de ana');
  await ana.locator('#invite button[type="submit"]').click();
  await ana.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(ana, 3000);
  await onboard(ana, 'Santander');

  // Siena+ until a date, and her AI blocked.
  await page.goto(`${base}/users`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await page.getByRole('button', { name: /^Ana, Activa/ }).click(); await wait(page, 1200);
  await click(page, 'Siena+', { exact: true, wait: 300 });
  await page.getByLabel('Siena+ hasta').fill('2030-12-31');
  await page.getByLabel('Puede usar la IA').click(); await wait(page, 300);
  await shot('adm2-user');
  await click(page, 'Guardar cambios', { exact: true, wait: 2000 });
  await expectText(page, 'IA bloqueada', 'la lista marca la IA bloqueada');
  await page.getByRole('button', { name: /^Ana, Activa/ }).click(); await wait(page, 1500);
  await expectText(page, 'Historial de Siena+', 'historial de Siena+');
  await expectText(page, 'Dado por un admin', 'origen del Siena+');
  await shot('adm3-history');

  // On Ana's side: the server refuses her AI and her app shows it locked.
  const usage = await (await ana.request.get(`${base}/api/ai/v1/usage`, { headers: { 'x-siena-request': '1' } })).json();
  if (!usage.blocked || usage.plan !== 'PLUS') throw new Error(`Ana debería tener Siena+ y la IA bloqueada: ${JSON.stringify(usage)}`);
  await ana.goto(`${base}/assistant`, { waitUntil: 'networkidle' }); await wait(ana, 2500);
  await expectText(ana, 'IA desactivada para tu cuenta', 'candado en el asistente');
  await shot('adm4-ana-blocked', ana);
  console.log('admin panel ok');
}
