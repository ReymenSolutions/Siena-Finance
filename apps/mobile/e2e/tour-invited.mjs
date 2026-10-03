// «Conoce Siena» para una persona invitada: acepta la invitación, termina la bienvenida y el
// recorrido aparece de inmediato. Si no lo ve ahí y entra desde otro dispositivo (p. ej. la app
// instalada), le sale ahí; una vez visto u omitido, no vuelve en ninguno.
export const tour = true;
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base, newDevice }) {
  const wait = (p, ms = 900) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };

  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(page, 3000);
  await click(page, 'Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('12000');
  await click(page, 'Empezar', { wait: 4000 });
  await click(page, 'Omitir', { exact: true });

  await page.goto(`${base}/users`, { waitUntil: 'networkidle' });
  await wait(page, 2000);
  await click(page, 'Invitar a alguien');
  await page.getByLabel('Correo').fill('ana@siena.test');
  await click(page, 'Crear invitación', { wait: 1500 });
  const invite = /https?:\/\/\S+#invite=sui_[A-Za-z0-9_-]{43}/.exec(await text(page))?.[0];
  if (!invite) throw new Error('no apareció el enlace de invitación');

  const ana = await newDevice();
  await ana.goto(invite.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' });
  await ana.locator('#invite-name').fill('Ana');
  await ana.locator('#invite-password').fill('mi frase secreta de ana');
  await ana.locator('#invite-confirm').fill('mi frase secreta de ana');
  await ana.locator('#invite button[type="submit"]').click();
  await ana.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(ana, 2500);
  await click(ana, 'Continuar');
  await ana.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Santander');
  await ana.getByLabel('Monto').first().fill('5000');
  await click(ana, 'Empezar', { wait: 4000 });
  await shot('tour-invited', ana);
  if (!(await text(ana)).includes('Tu balance disponible')) throw new Error(`el recorrido no apareció de inmediato:\n${(await text(ana)).slice(0, 400)}`);

  // Another device (the installed app): her data comes from the server, and the tour too.
  const app = await newDevice();
  await app.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await app.locator('#login-email').fill('ana@siena.test');
  await app.locator('#login-password').fill('mi frase secreta de ana');
  await app.locator('#login button[type="submit"]').click();
  await app.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(app, 6000);
  const there = await text(app);
  if (!there.includes('$5,000')) throw new Error(`no bajaron sus datos:\n${there.slice(0, 300)}`);
  if (!there.includes('Tu balance disponible')) throw new Error(`el recorrido no apareció en el otro dispositivo:\n${there.slice(0, 300)}`);
  await click(app, 'Omitir', { exact: true });

  // Skipped there: the first device does not show it again.
  await ana.reload({ waitUntil: 'networkidle' });
  await wait(ana, 4000);
  if ((await ana.getByRole('button', { name: 'Siguiente', exact: true }).count()) > 0) throw new Error('el recorrido ya se omitió en otro dispositivo');
  console.log('tour invited ok');
}
