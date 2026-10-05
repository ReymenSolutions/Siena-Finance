// Tablero de ventas del administrador, con Stripe y Mercado Pago simulados y «de por vida» a $1,499:
// Ana se suscribe con tarjeta (mensual), Beto paga una vez de por vida con tarjeta, Caro paga un mes
// con Mercado Pago. El administrador abre Ventas desde Administración y ve los ingresos, el recurrente,
// cuántas personas pagan y los últimos pagos.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base, newDevice }) {
  const wait = (p, ms = 1200) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };
  const tab = async (p, name) => { await p.getByRole('tab', { name, exact: true }).click(); await wait(p, 500); };
  const expectText = async (p, t, why) => { if (!(await text(p)).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text(p)).slice(0, 700)}`); };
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

  // Three people join.
  const join = async (email, name, account) => {
    await page.goto(`${base}/users`, { waitUntil: 'networkidle' }); await wait(page, 2000);
    await click(page, 'Invitar a alguien');
    await page.getByLabel('Correo').fill(email);
    await click(page, 'Crear invitación', { wait: 1500 });
    const invite = /https?:\/\/\S+#invite=sui_[A-Za-z0-9_-]{43}/.exec(await text(page))?.[0];
    const d = await newDevice();
    await d.goto(invite.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' }); await wait(d);
    await d.locator('#invite-name').fill(name);
    // Without the name or the email in it: Siena rejects those.
    await d.locator('#invite-password').fill('cielo azul sobre el monte verde');
    await d.locator('#invite-confirm').fill('cielo azul sobre el monte verde');
    await d.locator('#invite button[type="submit"]').click();
    await d.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
    await wait(d, 2500);
    await start(d, account);
    return d;
  };
  const ana = await join('ana@siena.test', 'Ana', 'Santander');
  const beto = await join('beto@siena.test', 'Beto', 'Nu');
  const caro = await join('caro@siena.test', 'Caro', 'HSBC');

  // Ana: a subscription by card, monthly.
  await ana.goto(`${base}/siena-plus`, { waitUntil: 'networkidle' }); await wait(ana, 2500);
  await expectText(ana, 'Suscripción', 'las tres opciones de compra');
  await expectText(ana, 'Pago mensual', 'las tres opciones de compra');
  await expectText(ana, 'Pago único', 'las tres opciones de compra');
  await tab(ana, 'Mensual');
  await click(ana, 'Suscribirme con tarjeta', { exact: true, wait: 2500 });
  await ana.getByRole('button', { name: 'Pagar' }).click();
  await ana.waitForURL((u) => u.pathname.startsWith('/siena-plus'), { timeout: 15000 });
  await wait(ana, 4000);
  await expectText(ana, 'Tu suscripción está activa', 'Ana tiene su suscripción');

  // Beto: pays once, for life, by card.
  await beto.goto(`${base}/siena-plus`, { waitUntil: 'networkidle' }); await wait(beto, 2500);
  await tab(beto, 'Pago único');
  await tab(beto, 'De por vida');
  await expectText(beto, '$1,499', 'el precio de por vida que fijó el servidor');
  await expectText(beto, 'nunca vuelves a pagar', 'qué compra el pago único');
  await shot('sales0-once', beto);
  await click(beto, 'Pagar con tarjeta', { exact: true, wait: 2500 });
  await expectText(beto, 'Pago único · Siena+ de por vida · $1499.00 MXN', 'el pago único llegó a Stripe');
  await beto.getByRole('button', { name: 'Pagar' }).click();
  await beto.waitForURL((u) => u.pathname.startsWith('/siena-plus'), { timeout: 15000 });
  await wait(beto, 4000);
  await expectText(beto, 'Tu Siena+ es de por vida', 'Beto ya no tiene nada más que pagar');

  // Caro: one month with Mercado Pago.
  await caro.goto(`${base}/siena-plus`, { waitUntil: 'networkidle' }); await wait(caro, 2500);
  await tab(caro, 'Pago mensual');
  await click(caro, 'Pagar con Mercado Pago', { wait: 2500 });
  await caro.getByRole('button', { name: 'Pagar con tarjeta' }).click();
  await caro.waitForURL((u) => u.pathname.startsWith('/siena-plus'), { timeout: 15000 });
  await wait(caro, 4000);
  await expectText(caro, 'Tienes Siena+ hasta el', 'Caro tiene un mes');

  // The administrator: Más → Administración → Ventas.
  await page.goto(`${base}/admin`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  await click(page, 'Ventas', { wait: 3000 });
  await expectText(page, 'Ingresos', 'tarjeta de ingresos');
  await expectText(page, '$1,597', 'ingresos: 49 + 1,499 + 49');
  await expectText(page, '3 pagos', 'número de pagos');
  await expectText(page, '$49', 'recurrente al mes (solo la suscripción de Ana)');
  await expectText(page, 'de por vida', 'Siena+ de por vida contado');
  await expectText(page, 'Suscripción mensual', 'qué se vende');
  await expectText(page, 'Pago único (de por vida)', 'qué se vende');
  await expectText(page, 'Pago mensual', 'qué se vende');
  await expectText(page, 'Mercado Pago', 'por dónde se paga');
  await expectText(page, 'Tarjeta (Stripe)', 'por dónde se paga');
  for (const n of ['Ana', 'Beto', 'Caro']) await expectText(page, n, `último pago de ${n}`);
  await shot('sales1-top', page);
  await page.getByText('Cuentas nuevas por día', { exact: true }).scrollIntoViewIfNeeded();
  await wait(page, 600);
  await shot('sales2-charts', page);
  await page.getByText('Últimos pagos', { exact: true }).scrollIntoViewIfNeeded();
  await shot('sales3-recent', page);
  // The range changes what is counted.
  await tab(page, '7 días');
  await wait(page, 1500);
  await expectText(page, '$1,597', 'siguen siendo los mismos pagos en 7 días');
  console.log('sales ok');
}
