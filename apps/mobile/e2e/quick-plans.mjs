// Cuentas en el Inicio, gasto rápido con cuenta elegible, ingreso rápido (apagado por defecto, se enciende en
// Personalizar) y la pantalla del plan de imprevistos.
export default async function ({ page, shot, base }) {
  const wait = (ms = 700) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const expectText = async (t, why) => { if (!(await text()).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text()).slice(0, 600)}`); };
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 600); };
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Efectivo');
  await page.getByLabel('Monto').first().fill('1000');
  await click('Empezar', { wait: 2500 });

  // A second account: a card.
  await page.goto(`${base}/accounts/new?type=CREDIT_CARD`, { waitUntil: 'networkidle' });
  await wait(1000);
  await page.getByPlaceholder('Interactive Brokers').fill('Crédito BBVA').catch(() => undefined);
  await shot('qp0-new-card');

  // «Mis cuentas» on Inicio.
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await wait(2000);
  await expectText('Mis cuentas', 'sección Mis cuentas en Inicio');
  await shot('qp1-home-accounts');

  // Quick expense: the account can be chosen.
  await page.goto(`${base}/gasto-rapido`, { waitUntil: 'networkidle' });
  await wait(1200);
  await expectText('¿Con qué cuenta?', 'selector de cuenta en gasto rápido');
  await shot('qp2-quick-expense-account');

  // Quick income exists and is off in the + menu until turned on.
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await wait(1500);
  await click('Registrar movimiento', { exact: true, wait: 1000 });
  if ((await page.getByRole('button', { name: 'Ingreso rápido' }).count()) !== 0) throw new Error('«Ingreso rápido» debería estar apagado por defecto');
  await page.keyboard.press('Escape');
  await page.goto(`${base}/ingreso-rapido`, { waitUntil: 'networkidle' });
  await wait(1200);
  await expectText('¿Cuánto recibiste?', 'pantalla de ingreso rápido');
  await page.getByLabel('¿Cuánto recibiste?').fill('2500');
  await click('Continuar');
  await page.getByLabel('¿De dónde viene?').fill('Nómina');
  await click('Guardar ingreso', { wait: 1500 });
  await expectText('Ingreso registrado correctamente', 'confirmación de ingreso rápido');
  await shot('qp3-quick-income');

  // Plan de imprevistos opens and asks for budgets first.
  await page.goto(`${base}/imprevistos`, { waitUntil: 'networkidle' });
  await wait(1200);
  await expectText('Plan de imprevistos', 'pantalla del plan');
  await page.getByLabel('Monto del imprevisto').fill('12000');
  await wait(1200);
  await expectText('Primero crea al menos un presupuesto', 'sin presupuestos no hay plan');
  await shot('qp4-imprevistos');
  console.log('quick-plans ok');
}
