// Siena+ fase 1: el administrador ajusta los límites de IA; un miembro ve su «Uso de IA», se le
// acaba y el servidor lo frena con un mensaje claro; el admin le da Siena+ y vuelve a tener usos.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base, newDevice }) {
  const wait = (p, ms = 1200) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };
  const expectText = async (p, t, why) => { if (!(await text(p)).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text(p)).slice(0, 500)}`); };
  const signIn = async (p, email, password) => {
    await p.goto(`${base}/login/`, { waitUntil: 'networkidle' });
    await p.locator('#login-email').fill(email);
    await p.locator('#login-password').fill(password);
    await p.locator('#login button[type="submit"]').click();
    await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
    await wait(p, 3000);
  };
  const start = async (p, account) => {
    await click(p, 'Continuar');
    await p.getByPlaceholder('Ej. Cuenta de Ahorros').fill(account);
    await p.getByLabel('Monto').first().fill('1000');
    await click(p, 'Empezar', { wait: 3000 });
  };

  await signIn(page, ADMIN.email, ADMIN.password);
  await start(page, 'BBVA');
  // The admin runs the server: no limit.
  await page.goto(`${base}/ai-usage`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await expectText(page, 'Sin límite', 'el administrador no tiene límite');

  // Limits: free 2, Siena+ 6.
  await page.goto(`${base}/users`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await expectText(page, 'Gratis: 25 usos al mes · Siena+: 300', 'límites por defecto');
  await click(page, 'Límites de IA');
  await page.getByLabel('Usos al mes del plan gratis').fill('2');
  await page.getByLabel('Usos al mes de Siena+').fill('6');
  await click(page, 'Guardar', { exact: true, wait: 1500 });
  await expectText(page, 'Gratis: 2 usos al mes · Siena+: 6', 'límites guardados');

  // Ana joins.
  await click(page, 'Invitar a alguien');
  await page.getByLabel('Correo').fill('ana@siena.test');
  await click(page, 'Crear invitación', { wait: 1500 });
  const invite = /https?:\/\/\S+#invite=sui_[A-Za-z0-9_-]{43}/.exec(await text(page))?.[0];
  if (!invite) throw new Error('no apareció el enlace de invitación');
  const ana = await newDevice();
  await ana.goto(invite.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' }); await wait(ana);
  await ana.locator('#invite-name').fill('Ana');
  await ana.locator('#invite-password').fill('mi frase secreta de ana');
  await ana.locator('#invite-confirm').fill('mi frase secreta de ana');
  await ana.locator('#invite button[type="submit"]').click();
  await ana.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(ana, 2500);
  await start(ana, 'Santander');

  await ana.goto(`${base}/ai-usage`, { waitUntil: 'networkidle' }); await wait(ana, 2000);
  await expectText(ana, 'de 2 usos', 'plan gratis de Ana');
  await expectText(ana, 'Plan gratis', 'insignia del plan');
  // Two phrases use it up; the third is refused by the server.
  const parse = () => ana.request.post(`${base}/api/ai/v1/parse`, {
    headers: { 'content-type': 'application/json', 'x-siena-request': '1', origin: base, 'sec-fetch-site': 'same-origin' },
    data: { text: 'súper 250', today: '2026-09-30', baseCurrency: 'MXN', categories: [], assets: [] },
  });
  for (const expected of [200, 200, 402]) {
    const r = await parse();
    if (r.status() !== expected) throw new Error(`IA: se esperaba ${expected} y fue ${r.status()} ${await r.text()}`);
    if (expected === 402 && !(await r.text()).includes('Usaste tus 2 usos de IA de este mes')) throw new Error(`mensaje de límite: ${await r.text()}`);
  }
  await ana.reload({ waitUntil: 'networkidle' }); await wait(ana, 2000);
  await expectText(ana, 'Ya usaste todos los de este mes.', 'límite alcanzado');
  await shot('ai1-member-limit', ana);

  // The admin gives Ana Siena+.
  await page.reload({ waitUntil: 'networkidle' }); await wait(page, 2000);
  await expectText(page, 'IA 2/2', 'uso de Ana en la lista');
  await page.getByRole('button', { name: /^Ana, Activa/ }).first().click(); await wait(page, 800);
  await click(page, 'Siena+', { exact: true, wait: 400 });
  await click(page, 'Guardar cambios', { exact: true, wait: 1500 });
  await expectText(page, 'Siena+', 'plan en la lista');
  await shot('ai2-admin-plus');

  await ana.reload({ waitUntil: 'networkidle' }); await wait(ana, 2000);
  await expectText(ana, 'de 6 usos', 'Siena+ de Ana');
  if ((await parse()).status() !== 200) throw new Error('con Siena+ debería volver a poder usar la IA');
  await shot('ai3-member-plus', ana);
  console.log('ai-usage ok');
}
