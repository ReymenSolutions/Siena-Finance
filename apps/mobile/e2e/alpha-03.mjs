// Alpha 0.3: Me deben / Debo, Metas and Calendario, end to end.
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  const body = () => page.locator('body').innerText();
  const sheetAmount = (v) => page.getByLabel('Monto').last().fill(v);
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('20000');
  await click('Empezar', { wait: 1500 });

  // Me deben: lend 1,500 to Juan from BBVA.
  await go('/debts');
  await click('Registrar a alguien que me debe', { wait: 1000 });
  await page.getByLabel('Nombre de la persona').fill('Juan Pérez');
  await page.getByLabel('Monto').first().fill('1500');
  await click('En una semana', { wait: 300 });
  await page.getByPlaceholder('Ej. Boletos del concierto').fill('Boletos del concierto');
  await shot('d1-new-receivable');
  await click('Guardar', { exact: true, wait: 1500 });
  let t = await body();
  if (!t.includes('Te debe') || !t.includes('$1,500')) throw new Error(`detalle sin «Te debe $1,500»: ${t.slice(0, 300)}`);
  // They owe more for dinner (no money moved), then pay back 800.
  await click('Me debe más', { wait: 600 });
  await sheetAmount('500');
  await click('Agregar a lo que me debe', { wait: 1200 });
  await click('Me pagó', { exact: true, wait: 600 });
  await sheetAmount('800');
  await click('Registrar pago recibido', { wait: 1200 });
  t = await body();
  if (!t.includes('$1,200')) throw new Error('debería deber $1,200 (1,500 + 500 − 800)');
  await shot('d2-receivable-detail');

  // Debo: a car loan already owed.
  await go('/debts?tab=owe');
  await click('Agregar deuda o crédito', { wait: 1000 });
  await page.getByLabel('Nombre de la deuda').fill('Crédito auto');
  await page.getByLabel('Acreedor').fill('BBVA');
  await page.getByLabel('Monto').first().fill('12000');
  await page.getByLabel('Pago mensual').fill('1000');
  await page.getByLabel('Día de pago').fill('5');
  await click('Guardar', { exact: true, wait: 1500 });
  await click('Registrar pago', { exact: true, wait: 600 });
  await page.getByRole('button', { name: 'Registrar pago', exact: true }).last().click(); // sheet button (default: the installment)
  await page.waitForTimeout(1200);
  t = await body();
  if (!t.includes('$11,000') || !t.includes('11 pagos restantes')) throw new Error(`la deuda debería quedar en $11,000 con 11 pagos: ${t.slice(0, 400)}`);
  await shot('d3-loan-detail');

  await go('/debts');
  await shot('d4-debts-owed');
  await go('/debts?tab=owe');
  await shot('d5-debts-owe');

  // Metas: a trip with a first contribution.
  await go('/goals/new');
  await page.getByLabel('Nombre de la meta').fill('Viaje a Cancún');
  await page.getByLabel('Monto objetivo').fill('30000');
  await click('En 6 meses', { wait: 300 });
  await page.getByLabel('Primera aportación').fill('3000');
  await click('Crear meta', { wait: 1500 });
  t = await body();
  if (!t.includes('10%') || !t.includes('Aparta')) throw new Error('la meta debería ir en 10% con monto mensual sugerido');
  await shot('g1-goal-detail');
  await go('/goals');
  await shot('g2-goals');

  // Net worth: BBVA 20,000 − 1,500 + 800 − 1,000 − 3,000 = 15,300; Juan 1,200; goal 3,000; loan −11,000 → 8,500.
  await go('/accounts');
  t = await body();
  if (!t.includes('Me deben') || !t.includes('$8,500')) throw new Error(`patrimonio esperado $8,500 con «Me deben»: ${t.slice(0, 500)}`);

  // Calendario and home.
  await go('/calendar');
  await shot('c1-calendar');
  await click('Mes siguiente', { wait: 1200 });
  t = await body();
  if (!t.includes('Pago Crédito auto')) throw new Error('el calendario no muestra el pago de la deuda');
  await shot('c2-calendar-next');
  await go('/');
  await page.mouse.move(195, 500);
  await page.mouse.wheel(0, 2500);
  await page.waitForTimeout(600);
  t = await body();
  for (const s of ['Me deben', 'Debo', 'Metas', 'Calendario']) if (!t.includes(s)) throw new Error(`el inicio no muestra «${s}»`);
  await shot('h1-home-money');
  console.log('alpha 0.3 ok');
}
