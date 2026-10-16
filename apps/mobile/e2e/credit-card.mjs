// Tarjetas de crédito: statement cut-off, «pago para no generar intereses»,
// reminder before the deadline, and paying it from the card screen.
export default async function ({ page, shot, base }) {
  await page.clock.install({ time: new Date('2026-09-12T10:00:00') });
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500); };
  const body = () => page.locator('body').innerText();
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('20000');
  await click('Empezar', { wait: 1500 });

  // A card that owed 5,000 at its cut-off on the 5th, due on the 25th.
  await go('/accounts/new');
  await page.getByLabel(/^Tipo de cuenta:/).first().click(); await page.waitForTimeout(400);
  await page.getByText('Tarjeta de crédito', { exact: true }).last().click(); await page.waitForTimeout(500);
  await page.getByPlaceholder('American Express').fill('Oro');
  await page.getByLabel('Monto').first().fill('5000');
  await page.getByLabel('Día de corte').fill('5');
  await page.getByLabel('Día límite de pago').fill('25');
  await click('Guardar', { exact: true, wait: 1500 });
  await go('/accounts');
  await page.getByText('Oro', { exact: true }).first().click();
  await page.waitForTimeout(1500);
  let t = await body();
  if (!t.includes('Pago para no generar intereses') || !t.includes('25 de septiembre')) throw new Error(`falta el pago para no generar intereses: ${t.slice(0, 600)}`);
  if (!t.includes('$5,000')) throw new Error('el pago para no generar intereses debería ser $5,000');
  if (!t.includes('Pagos automáticos')) throw new Error('la tarjeta debería ofrecer pagos automáticos');
  await shot('cc1-statement');

  // Two days before the deadline: a reminder.
  await page.clock.setSystemTime(new Date('2026-09-23T09:00:00'));
  await go('/notifications');
  t = await body();
  if (!t.includes('Oro: paga en 2 días')) throw new Error(`falta el aviso de pago: ${t.slice(0, 600)}`);

  // Pay it: the amount comes filled in.
  await go('/accounts');
  await page.getByText('Oro', { exact: true }).first().click();
  await page.waitForTimeout(1500);
  await click('Pagar tarjeta', { wait: 1200 });
  // The sheet offers the statement's options and starts on «Pago para no generar intereses» ($5,000).
  const payButton = page.getByRole('button', { name: /Registrar pago de 5000/  });
  await page.waitForTimeout(1500);
  await shot('cc1a-before');
  await payButton.waitFor({ timeout: 8000 });
  await shot('cc1b-pay-sheet');
  await payButton.click();
  await page.waitForTimeout(1800);
  await go('/accounts');
  await page.getByText('Oro', { exact: true }).first().click();
  await page.waitForTimeout(1500);
  t = await body();
  if (!t.includes('Ya cubriste tu corte')) throw new Error(`debería decir que ya cubriste el corte: ${t.slice(0, 600)}`);
  await shot('cc2-paid');
}
