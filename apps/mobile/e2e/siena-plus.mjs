// Siena+ fase 2: el admin crea un código promocional; un miembro ve la pantalla Siena+ (beneficios,
// mensual/anual), canjea el código y pasa a Siena+; el admin ve el uso del código.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base, newDevice }) {
  const wait = (p, ms = 1200) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };
  const expectText = async (p, t, why) => { if (!(await text(p)).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text(p)).slice(0, 600)}`); };
  const start = async (p, account) => {
    await click(p, 'Continuar');
    await p.getByPlaceholder('Ej. Cuenta de Ahorros').fill(account);
    await p.getByLabel('Monto').first().fill('1000');
    await click(p, 'Empezar', { wait: 3000 });
  };
  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(page, 3000);
  await start(page, 'BBVA');

  // Admin: a code for 30 days, 5 uses, from Más → Administración → Códigos promocionales.
  await page.goto(`${base}/more`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await click(page, 'Administración', { wait: 2500 });
  await click(page, 'Códigos promocionales', { wait: 2000 });
  await click(page, 'Crear código');
  await click(page, '30 días', { exact: true, wait: 300 });
  await page.getByLabel('Usos máximos').fill('5');
  await page.getByLabel('Nota').fill('Amigos');
  await page.getByRole('button', { name: 'Crear código', exact: true }).last().click(); await wait(page, 1500);
  const code = /SIENA-[A-HJ-NP-Z2-9]{6}/.exec(await text(page))?.[0];
  if (!code) throw new Error('no apareció el código');
  await shot('sp1-code-created');

  // Ana joins and opens Siena+.
  await page.goto(`${base}/users`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await click(page, 'Invitar a alguien');
  await page.getByLabel('Correo').fill('ana@siena.test');
  await click(page, 'Crear invitación', { wait: 1500 });
  const invite = /https?:\/\/\S+#invite=sui_[A-Za-z0-9_-]{43}/.exec(await text(page))?.[0];
  const ana = await newDevice();
  await ana.goto(invite.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' }); await wait(ana);
  await ana.locator('#invite-name').fill('Ana');
  await ana.locator('#invite-password').fill('mi frase secreta de ana');
  await ana.locator('#invite-confirm').fill('mi frase secreta de ana');
  await ana.locator('#invite button[type="submit"]').click();
  await ana.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(ana, 2500);
  await start(ana, 'Santander');
  await ana.goto(`${base}/more`, { waitUntil: 'networkidle' }); await wait(ana, 2000);
  await click(ana, 'Siena+', { exact: true, wait: 2500 });
  await expectText(ana, '300 usos de IA al mes', 'beneficio de IA');
  await expectText(ana, '$399', 'precio anual');
  await expectText(ana, 'solo $33.25 al mes', 'equivalente mensual');
  await shot('sp2-plus-screen', ana);
  await ana.getByRole('tab', { name: 'Mensual' }).first().click().catch(async () => click(ana, 'Mensual', { exact: true }));
  await wait(ana, 500);
  await expectText(ana, '$49', 'precio mensual');

  // Redeems the code (typed in lower case).
  await click(ana, 'Tengo un código promocional');
  await ana.getByPlaceholder('SIENA-XXXXXX').fill(code.toLowerCase());
  await click(ana, 'Canjear', { exact: true, wait: 2500 });
  await expectText(ana, 'Tienes Siena+ hasta el', 'Siena+ activo');
  await shot('sp3-redeemed', ana);
  await ana.goto(`${base}/ai-usage`, { waitUntil: 'networkidle' }); await wait(ana, 2000);
  await expectText(ana, 'de 300 usos', 'uso de IA con Siena+');

  // The admin sees the use.
  await page.goto(`${base}/promo-codes`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await expectText(page, '1 de 5 usos', 'uso del código');
  console.log('siena-plus ok');
}
