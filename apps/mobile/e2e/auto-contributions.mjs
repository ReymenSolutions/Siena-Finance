// Aportaciones automáticas: a car loan paid by payroll deduction every quincena
// (3,800 from BBVA) is recorded by itself on each date and lowers the debt.
export default async function ({ page, shot, base }) {
  // Quincena day: the 15th. Time keeps flowing from there.
  await page.clock.install({ time: new Date('2026-10-15T10:00:00') });
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500); };
  const body = () => page.locator('body').innerText();
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('20000');
  await click('Empezar', { wait: 1500 });

  await go('/debts?tab=owe');
  await click('Agregar deuda o crédito', { wait: 1000 });
  await page.getByLabel('Nombre de la deuda').fill('Crédito auto');
  await page.getByLabel('Monto').first().fill('150000');
  await click('Guardar', { exact: true, wait: 1500 });
  let t = await body();
  if (!t.includes('Pagos automáticos')) throw new Error(`la deuda no muestra «Pagos automáticos»: ${t.slice(0, 400)}`);

  await click('Agregar pago automático', { wait: 1200 });
  t = await body();
  if (!t.includes('Cada quincena') && !t.includes('Quincenal')) throw new Error(`el recurrente debería venir quincenal: ${t.slice(0, 500)}`);
  if (!(await page.getByLabel('Registrar automáticamente').isChecked())) throw new Error('«Registrar automáticamente» debería venir activado');
  await page.getByLabel('Monto').first().fill('3800');
  await shot('ac1-form');
  await click('Guardar', { exact: true, wait: 2500 });

  // Today is the 15th: the first deduction is already recorded.
  await go('/debts?tab=owe');
  await page.getByText('Crédito auto').first().click();
  await page.waitForTimeout(1500);
  t = await body();
  if (!t.includes('$146,200')) throw new Error(`la deuda debería bajar a $146,200: ${t.slice(0, 600)}`);
  if (!t.includes('se registra solo')) throw new Error('el pago automático debería decir «se registra solo»');
  await shot('ac2-loan');

  // End of the month: opening Siena records the second quincena by itself.
  await page.clock.setSystemTime(new Date('2026-10-31T09:00:00'));
  await go('/accounts');
  t = await body();
  if (!t.includes('$12,400')) throw new Error(`BBVA debería quedar en $12,400 (20,000 − 2 × 3,800): ${t.slice(0, 600)}`);
  await go('/debts?tab=owe');
  t = await body();
  if (!t.includes('$142,400')) throw new Error(`la deuda debería quedar en $142,400: ${t.slice(0, 600)}`);
  await shot('ac3-debts');

  // Opening again the same day never records it twice.
  await go('/debts?tab=owe');
  t = await body();
  if (!t.includes('$142,400')) throw new Error('se registró dos veces');

  await go('/notifications');
  t = await body();
  if (!t.includes('registrado automáticamente')) throw new Error('falta el aviso «registrado automáticamente»');
}
