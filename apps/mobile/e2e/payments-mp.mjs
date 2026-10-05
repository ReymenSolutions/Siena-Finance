// Siena+ pagado con Mercado Pago (simulado en el stack de pruebas): Ana elige 1 mes y «paga en OXXO» (queda
// pendiente: no hay Siena+); cuando Mercado Pago confirma, el servidor le da los días solos; luego paga 1 año
// con tarjeta y se suman después del primero.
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

  // Ana joins.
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

  // Siena+ with only Mercado Pago on: the server's prices and one button per period.
  await ana.goto(`${base}/siena-plus`, { waitUntil: 'networkidle' }); await wait(ana, 2500);
  await expectText(ana, 'Pago mensual', 'la opción de pago mensual');
  await expectText(ana, 'Pago único', 'la opción de pago único');
  if ((await text(ana)).includes('Suscripción')) throw new Error('sin Stripe no debería ofrecerse una suscripción que se renueva sola');
  await expectText(ana, '$49', 'precio del pago mensual');
  await expectText(ana, 'Pagar con Mercado Pago', 'botón de Mercado Pago');
  await expectText(ana, 'no se renueva', 'aviso de que no se renueva solo');
  await shot('mp1-plus', ana);
  await ana.getByRole('tab', { name: 'Pago único' }).click(); await wait(ana, 500);
  await expectText(ana, '$399', 'precio del pago único de un año');
  await ana.getByRole('tab', { name: 'Pago mensual' }).click(); await wait(ana, 500);

  // 1 month, paid at OXXO: pending, nothing is given yet.
  await click(ana, 'Pagar con Mercado Pago', { wait: 2500 });
  await expectText(ana, 'Mercado Pago Checkout Pro (simulado)', 'la página de pago');
  await expectText(ana, '$49 MXN', 'el monto del plan mensual llegó a Mercado Pago');
  await shot('mp2-checkout', ana);
  await ana.getByRole('button', { name: 'Pagar en OXXO' }).click();
  await ana.waitForURL((u) => u.pathname.startsWith('/siena-plus'), { timeout: 15000 });
  await wait(ana, 3500);
  await expectText(ana, 'Tu pago está pendiente', 'aviso de pago pendiente');
  if ((await text(ana)).includes('Tienes Siena+ hasta el')) throw new Error('un pago pendiente no debe dar Siena+');
  await shot('mp3-pending', ana);

  // Mercado Pago confirms the slip: Siena+ appears by itself.
  const payments = await (await fetch(`${base}/__e2e/mp/payments`)).json();
  const pendingId = payments.find((p) => p.status === 'pending')?.id;
  if (!pendingId) throw new Error('debería haber un pago pendiente');
  await fetch(`${base}/__e2e/mp/approve?p=${pendingId}`);
  await ana.goto(`${base}/siena-plus`, { waitUntil: 'networkidle' }); await wait(ana, 2500);
  await expectText(ana, 'Tienes Siena+ hasta el', 'el pago confirmado dio Siena+');
  const first = /Tienes Siena\+ hasta el ([^.]+)\./.exec(await text(ana))?.[1];
  const mails = await (await fetch(`${base}/__e2e/mails`)).json();
  if (!mails.some((m) => m.to === 'ana@siena.test' && m.subject === 'Siena+: recibimos tu pago')) throw new Error('debería llegar el correo del pago');
  await shot('mp4-active', ana);

  // 1 more month, by card: it starts after the first one (the short date has no year, so a month shows it).
  await click(ana, 'Pagar con Mercado Pago', { wait: 2500 });
  await ana.getByRole('button', { name: 'Pagar con tarjeta' }).click();
  await ana.waitForURL((u) => u.pathname.startsWith('/siena-plus'), { timeout: 15000 });
  await wait(ana, 5000);
  const second = /Tienes Siena\+ hasta el ([^.]+)\./.exec(await text(ana))?.[1];
  if (!second || second === first) throw new Error(`el segundo mes debería sumarse después del primero (antes: ${first}, ahora: ${second})`);
  await shot('mp5-extended', ana);

  // The admin sees Mercado Pago on.
  await page.goto(`${base}/admin`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  await expectText(page, 'Cobros de Siena+', 'estado de los cobros');
  await expectText(page, 'Mercado Pago', 'Mercado Pago activo');
  console.log('payments-mp ok');
}
