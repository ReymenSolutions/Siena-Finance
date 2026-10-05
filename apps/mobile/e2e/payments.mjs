// Siena+ pagado con tarjeta (con un Stripe simulado en el stack de pruebas): Ana abre Siena+, ve los
// precios que da el servidor, toca Suscribirse, «paga» en la página de Stripe, regresa a Siena y su
// plan cambia solo cuando el servidor recibe la confirmación firmada. Luego administra y cancela.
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

  // Siena+ with the card on: the server's prices, an active «Suscribirse».
  await ana.goto(`${base}/siena-plus`, { waitUntil: 'networkidle' }); await wait(ana, 2500);
  await expectText(ana, '$399', 'precio anual del servidor');
  await expectText(ana, 'Siena no ve ni guarda los datos de tu tarjeta', 'aviso de Stripe');
  await expectText(ana, 'Suscripción', 'la opción de suscripción');
  await expectText(ana, 'Pago único', 'la opción de pago único');
  if (await ana.getByRole('button', { name: 'Suscribirme con tarjeta', exact: true }).isDisabled()) throw new Error('Suscribirme con tarjeta debería estar activo');
  await shot('pay1-plus', ana);

  // Subscribes (monthly): Stripe's page, «pays», and comes back.
  await ana.getByRole('tab', { name: 'Mensual', exact: true }).click();
  await wait(ana, 500);
  await click(ana, 'Suscribirme con tarjeta', { exact: true, wait: 2500 });
  await expectText(ana, 'Stripe Checkout (simulado)', 'la página de pago de Stripe');
  await expectText(ana, 'Suscripción · Siena+ mensual · $49.00 MXN', 'el plan elegido llegó a Stripe');
  await shot('pay2-stripe', ana);
  await ana.getByRole('button', { name: 'Pagar' }).click();
  await ana.waitForURL((u) => u.pathname.startsWith('/siena-plus'), { timeout: 15000 });
  await wait(ana, 4000);
  await expectText(ana, 'Siena+ ya está activo en tu cuenta', 'agradecimiento al volver');
  await expectText(ana, 'Tienes Siena+ hasta el', 'el plan cambió por el webhook');
  await expectText(ana, 'Tu suscripción está activa', 'estado de la suscripción');
  await shot('pay3-paid', ana);
  await ana.goto(`${base}/ai-usage`, { waitUntil: 'networkidle' }); await wait(ana, 2000);
  await expectText(ana, 'de 300 usos', 'la IA de Siena+');

  // The thank-you email reached her.
  const mails = await (await fetch(`${base}/__e2e/mails`)).json();
  if (!mails.some((m) => m.to === 'ana@siena.test' && m.subject === 'Siena+: tu suscripción está activa')) throw new Error('debería llegar el correo de agradecimiento');

  // Manages it (Stripe's portal), cancels there, and Siena+ ends.
  await ana.goto(`${base}/siena-plus`, { waitUntil: 'networkidle' }); await wait(ana, 2500);
  await click(ana, 'Administrar suscripción', { wait: 2500 });
  await expectText(ana, 'Portal de facturación (simulado)', 'el portal de Stripe');
  await ana.getByRole('button', { name: 'Cancelar suscripción' }).click();
  await ana.waitForURL((u) => u.pathname.startsWith('/siena-plus'), { timeout: 15000 });
  await wait(ana, 3500);
  if ((await text(ana)).includes('Tienes Siena+ hasta el')) throw new Error('al cancelar, Siena+ debería terminar');
  await expectText(ana, 'Ver mis pagos y facturas', 'sigue pudiendo ver sus pagos');
  await shot('pay4-canceled', ana);

  // The admin sees payments on in the server status.
  await page.goto(`${base}/admin`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  await expectText(page, 'Cobros de Siena+', 'estado de los pagos en Administración');
  console.log('payments ok');
}
