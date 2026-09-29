// «Recomendar presupuesto»: ingreso − compromisos − ahorro (10% por defecto, editable),
// compromisos que se pueden apagar, «Solo ingresos», y crear el presupuesto quincenal.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base }) {
  const wait = (ms = 1500) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 700); };
  const expectText = async (t, why) => { if (!(await text()).includes(t)) throw new Error(`${why}: falta «${t}»`); };
  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(3000);
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Nómina');
  await page.getByLabel('Monto').first().fill('10000');
  await click('Empezar', { wait: 3000 });

  // Payroll every quincena ($15,000) and a $399 subscription.
  await page.goto(`${base}/recurring/new`, { waitUntil: 'networkidle' }); await wait();
  await page.getByText('Ingreso', { exact: true }).first().click(); await wait(500);
  await page.getByPlaceholder('Nómina').fill('Nómina');
  await page.getByLabel('Monto').first().fill('15000');
  await click('Quincenal (15 y último día)', { exact: true });
  await click('Guardar', { exact: true, wait: 2000 });
  await page.goto(`${base}/recurring/new`, { waitUntil: 'networkidle' }); await wait();
  await page.getByPlaceholder('Netflix, renta, internet…').fill('Claude Pro');
  await page.getByLabel('Monto').first().fill('399');
  await click('Guardar', { exact: true, wait: 2000 });

  await page.goto(`${base}/budget`, { waitUntil: 'networkidle' }); await wait(2000);
  await click('Recomendar presupuesto', { exact: true, wait: 2500 });
  await shot('br1-recommend');
  await expectText('$30,000', 'ingreso al mes (2 quincenas)');
  await expectText('Ahorro (10%)', 'ahorro por defecto');
  await expectText('$26,601', 'libre = 30,000 − 399 − 3,000');

  // The subscription left out.
  await page.getByLabel('Restar Claude Pro').click(); await wait(1000);
  await expectText('$27,000', 'sin la suscripción');
  // Savings 15%, then «Solo ingresos».
  await click('15%', { exact: true, wait: 800 });
  await expectText('Ahorro (15%)', 'ahorro editable');
  await expectText('$25,500', 'libre con 15%');
  await page.getByText('Solo ingresos', { exact: true }).first().click(); await wait(800);
  await page.getByLabel('Restar Claude Pro').click().catch(() => undefined); // disabled: nothing changes
  await expectText('$25,500', 'solo ingresos');
  await shot('br2-options');

  // Saved with the account: reopening keeps 15% and «Solo ingresos».
  await page.reload({ waitUntil: 'networkidle' }); await wait(3000);
  await expectText('Ahorro (15%)', 'el ahorro elegido se guarda');
  await expectText('Solo reparte tu ingreso', 'el modo elegido se guarda');

  // Create the quincenal budget.
  // Payroll every quincena: quincenal comes suggested.
  await click('Quincenal (sugerido)', { exact: true, wait: 500 });
  await expectText('Quincenal: $12,750', 'monto quincenal');
  await click('Crear presupuesto', { exact: true, wait: 3000 });
  if (!new URL(page.url()).pathname.startsWith('/budget')) throw new Error(`debería volver a Presupuesto: ${page.url()}`);
  await expectText('Gasto quincenal', 'el presupuesto creado');
  await shot('br3-created');
}
