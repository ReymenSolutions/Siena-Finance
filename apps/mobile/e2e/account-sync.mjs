// Datos por cuenta (stack con SIENA_E2E_ADMIN_PASSWORD): el servidor es la fuente de verdad.
// 1) Otro dispositivo de la misma cuenta descarga todo. 2) Los cambios viajan en ambos sentidos.
// 3) Sin conexión se guardan aquí y se envían al volver. 4) Cerrar sesión y volver a entrar no
// pierde nada. 5) Otra cuenta no ve datos ajenos. 6) Datos solo locales se guardan en la cuenta
// con confirmación, verificados, y repetirlo no duplica.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base, newDevice }) {
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };
  const signIn = async (p, email, password) => {
    await p.goto(`${base}/login/`, { waitUntil: 'networkidle' });
    await p.locator('#login-email').fill(email);
    await p.locator('#login-password').fill(password);
    await p.locator('#login button[type="submit"]').click();
    await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
    await wait(p, 3500);
  };
  const signOut = async (p) => {
    await p.goto(`${base}/account`, { waitUntil: 'networkidle' }); await wait(p, 2000);
    await click(p, 'Cerrar sesión', { exact: true, wait: 600 });
    await p.getByRole('button', { name: 'Cerrar sesión', exact: true }).last().click();
    await p.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 });
  };
  const expense = async (p, amount) => {
    await p.goto(`${base}/expense/new`, { waitUntil: 'networkidle' }); await wait(p, 2000);
    await p.getByLabel('Monto').first().fill(amount);
    await click(p, 'Guardar', { exact: true, wait: 1500 });
  };
  /** Balance of BBVA as the Cuentas screen shows it (after this device synced). */
  const accounts = async (p, { reload = true } = {}) => {
    if (reload) { await p.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(p, 4500); }
    return text(p);
  };
  const expectText = async (p, want, why) => {
    const t = await accounts(p);
    if (!t.includes(want)) throw new Error(`${why}: falta «${want}» en ${t.slice(0, 400)}`);
  };

  // Device A: the admin starts from scratch; the data goes to the account.
  await signIn(page, ADMIN.email, ADMIN.password);
  await click(page, 'Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('20000');
  await click(page, 'Empezar', { wait: 2500 });
  if ((await text(page)).includes('Guarda tus datos en tu cuenta')) throw new Error('empezar de cero con sesión no debería preguntar por migrar');
  await expense(page, '150');
  await wait(page, 4000);

  // 1) Device B, same account: downloads everything, no onboarding.
  const b = await newDevice();
  await signIn(b, ADMIN.email, ADMIN.password);
  if ((await text(b)).includes('Empecemos')) throw new Error('otro dispositivo de la misma cuenta no debería empezar de cero');
  await expectText(b, '$19,850', 'el otro dispositivo debería tener los datos de la cuenta');
  await shot('as1-device-b', b);

  // 2) B → A.
  await expense(b, '50');
  await wait(b, 4000);
  await expectText(page, '$19,800', 'el cambio de B debería llegar a A');

  // 3) Offline on A: saved here, sent when the connection returns.
  await page.context().setOffline(true);
  await expense(page, '25');
  await expectText(page, '$19,775', 'sin conexión el gasto debería verse aquí');
  await expectText(b, '$19,800', 'sin conexión todavía no debería llegar a B');
  await page.context().setOffline(false);
  await wait(page, 5000);
  await expectText(b, '$19,775', 'al volver la conexión el gasto debería llegar a B');

  // 4) Sign out and in again on A: nothing lost.
  await signOut(page);
  await signIn(page, ADMIN.email, ADMIN.password);
  await expectText(page, '$19,775', 'al volver a entrar deberían seguir los datos');

  // 5) Another account on the same browser (B): none of the admin's data.
  await page.goto(`${base}/users`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await click(page, 'Invitar a alguien');
  await page.getByLabel('Correo').fill('ana@siena.test');
  await click(page, 'Crear invitación', { wait: 1500 });
  const invite = /https?:\/\/\S+#invite=sui_[A-Za-z0-9_-]{43}/.exec(await text(page))?.[0];
  if (!invite) throw new Error('no apareció la invitación');
  await signOut(b);
  await b.goto(invite.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' }); await wait(b);
  await b.locator('#invite-name').fill('Ana');
  await b.locator('#invite-password').fill('mi frase secreta de ana');
  await b.locator('#invite-confirm').fill('mi frase secreta de ana');
  await b.locator('#invite button[type="submit"]').click();
  await b.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }); await wait(b, 3500);
  const anaStart = await text(b);
  if (anaStart.includes('BBVA') || anaStart.includes('19,775')) throw new Error('Ana no debería ver datos del administrador');
  await click(b, 'Continuar');
  await b.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Santander');
  await b.getByLabel('Monto').first().fill('5000');
  await click(b, 'Empezar', { wait: 2500 });
  await expectText(b, 'Santander', 'Ana debería ver su cuenta');
  if ((await accounts(b, { reload: false })).includes('BBVA')) throw new Error('Ana no debería ver BBVA');
  await expectText(page, 'BBVA', 'el administrador conserva lo suyo');
  if ((await accounts(page, { reload: false })).includes('Santander')) throw new Error('el administrador no debería ver Santander');

  // 6) Data only on this device (simulated: B «forgets» it was linked): asked, saved, verified; twice → no duplicates.
  const unlink = () => b.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.endsWith(':siena.account.linked')) localStorage.removeItem(k);
    }
  });
  // Ana's data is only on B (her account on the server is emptied through the app's «Borrar datos del servidor» would also work; here: a new one).
  for (let round = 1; round <= 2; round++) {
    await unlink();
    await b.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(b, 4000);
    if (!(await text(b)).includes('Guarda tus datos en tu cuenta')) throw new Error(`ronda ${round}: debería preguntar antes de guardar datos locales en la cuenta`);
    if (round === 1) await shot('as2-migrate-ask', b);
    await click(b, 'Guardar en mi cuenta', { wait: 4000 });
    if ((await text(b)).includes('Guarda tus datos en tu cuenta')) throw new Error(`ronda ${round}: la migración no terminó`);
  }
  const c = await newDevice();
  await signIn(c, 'ana@siena.test', 'mi frase secreta de ana');
  const onC = await accounts(c);
  const times = onC.split('Santander').length - 1;
  if (times !== 1) throw new Error(`Santander debería aparecer una vez en otro dispositivo de Ana, aparece ${times}: ${onC.slice(0, 300)}`);
  console.log('account-sync ok');
}
