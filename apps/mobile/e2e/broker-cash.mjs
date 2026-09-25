// Broker cash: buy and sell leave cash in the broker; «Retirar» moves it out consistently.
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  const body = () => page.locator('body').innerText();
  await go('/');
  await click('Continuar');
  await page.getByLabel('Monto').first().fill('9250');
  await click('Empezar', { wait: 1500 });
  await go('/settings');
  await page.getByPlaceholder('18.25').fill('18.50').catch(() => undefined);

  await go('/accounts/new?type=BROKERAGE');
  await page.getByPlaceholder('Interactive Brokers').fill('GBM');
  await page.getByLabel('Monto').first().fill('500');
  await click('Guardar', { exact: true });
  await go('/investment/buy?symbol=NBIS&quantity=1.3&price=249');
  await page.getByLabel('Comisión').fill('0.50');
  await click('Registrar compra');
  await go('/investment/sell?symbol=NBIS&quantity=1.3&price=230');
  await page.getByLabel('Comisión').fill('1');
  await click('Registrar venta');

  await go('/investments');
  await shot('b1-portfolio');
  const before = await body();
  if (!before.includes('$473.80 USD')) throw new Error('el efectivo del broker debería ser $473.80 USD');
  if (!before.includes('en efectivo dentro del broker')) throw new Error('falta la aclaración del efectivo');

  // Withdraw everything to the MXN account.
  await click('Retirar', { exact: true, wait: 1200 });
  await shot('b2-withdraw-form');
  await page.getByLabel('Monto').first().fill('473.80');
  await page.getByRole('button', { name: /Cuenta principal/ }).last().click(); // destination picker
  await page.waitForTimeout(400);
  await page.getByLabel('Monto recibido').fill('8765.30');
  await click('Guardar', { exact: true, wait: 1200 });

  await go('/investments');
  const after = await body();
  await shot('b3-after-withdraw');
  if (after.includes('$473.80 USD')) throw new Error('el retiro no redujo el efectivo del broker');
  await go('/accounts');
  const accounts = await body();
  if (!accounts.includes('$18,015.30')) throw new Error(`la cuenta principal debería tener $18,015.30 (9,250 + 8,765.30)`);
  console.log('broker cash ok');
}
