// Crédito automotriz con tasa: 80,020.68 al 15.49% + IVA, 3,830.05 por quincena
// descontados de la nómina. Del 1 de mayo al 27 de septiembre de 2026 Siena
// registra sola 9 quincenas con sus intereses y el saldo queda en ~$50,157.
export default async function ({ page, shot, base }) {
  await page.clock.install({ time: new Date('2026-05-01T10:00:00') });
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500); };
  const body = () => page.locator('body').innerText();
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Nómina');
  await page.getByLabel('Monto').first().fill('100000');
  await click('Empezar', { wait: 1500 });

  await go('/debts?tab=owe');
  await click('Agregar deuda o crédito', { wait: 1000 });
  await page.getByLabel('Nombre de la deuda').fill('Crédito automotriz');
  await page.getByLabel('Monto').first().fill('80020.68');
  await page.getByLabel('Pago mensual').fill('3830.05');
  await page.getByLabel('Tasa de interés anual').fill('15.49');
  await page.getByLabel('Monto original').fill('199000');
  await shot('li1-new-loan');
  await click('Guardar', { exact: true, wait: 1500 });
  let t = await body();
  if (!t.includes('15.49% anual + IVA')) throw new Error(`falta la tasa en el detalle: ${t.slice(0, 500)}`);

  await click('Agregar pago automático', { wait: 1200 });
  await click('Guardar', { exact: true, wait: 2000 });

  // Today (Sep 27th): 9 quincenas were deducted, each with its interest.
  await page.clock.setSystemTime(new Date('2026-09-27T12:00:00'));
  await go('/debts?tab=owe');
  await page.getByText('Crédito automotriz').first().click();
  await page.waitForTimeout(1500);
  t = await body();
  if (!/\$50,157\.4\d/.test(t)) throw new Error(`el saldo debería ser ~$50,157.45: ${t.slice(0, 700)}`);
  if (!t.includes('Intereses 15.49% + IVA')) throw new Error('faltan los intereses en el historial');
  await shot('li2-today');

  // The bank's app says otherwise: match it.
  await click('Igualar al saldo de mi banco', { wait: 800 });
  await page.getByLabel('Monto').last().fill('67392.19');
  await click('Igualar saldo', { exact: true, wait: 1500 });
  t = await body();
  if (!t.includes('$67,392.19')) throw new Error(`el saldo debería quedar igual al del banco: ${t.slice(0, 500)}`);
  await shot('li3-bank');
}
