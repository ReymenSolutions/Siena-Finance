// Inicio por quincena + tarjeta de crédito: compra a meses (mensualidades programadas) y registro automático de Apple Pay.
export default async function ({ page, shot, base }) {
  await page.clock.install({ time: new Date('2026-09-12T10:00:00') });
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500); };
  const body = () => page.locator('body').innerText();
  const need = async (text, why) => { const t = await body(); if (!t.includes(text)) throw new Error(`${why}: falta «${text}»\n${t.slice(0, 800)}`); };
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('20000');
  await click('Empezar', { wait: 1500 });

  // Home by fortnight.
  await need('SEPTIEMBRE 2026', 'el mes por omisión');
  await page.getByText('Quincena', { exact: true }).first().click();
  await page.waitForTimeout(1500);
  await need('1–15 SEPTIEMBRE 2026', 'la primera quincena');
  await shot('ci1-quincena');
  await click('Quincena siguiente', { wait: 1200 });
  await need('16–30 SEPTIEMBRE 2026', 'la segunda quincena');
  // From a chosen day (payday), up to today.
  await page.getByText('Desde fecha', { exact: true }).first().click();
  await page.waitForTimeout(800);
  await need('¿Desde qué día?', 'el selector de fecha');
  await shot('ci1b-desde-fecha');
  await click('Listo', { wait: 1200 });
  await need('HASTA HOY', 'el periodo desde una fecha');
  await page.getByText('Mes', { exact: true }).first().click();
  await page.waitForTimeout(1200);
  await need('SEPTIEMBRE 2026', 'de vuelta al mes');

  // A card that owed 5,000 at its cut-off on the 5th, due on the 25th.
  await go('/accounts/new');
  await click('Tarjeta de crédito', { exact: true, wait: 300 });
  await page.getByPlaceholder('American Express').fill('Oro');
  await page.getByLabel('Monto').first().fill('5000');
  await page.getByLabel('Día de corte').fill('5');
  await page.getByLabel('Día límite de pago').fill('25');
  await click('Guardar', { exact: true, wait: 1500 });

  // A purchase a meses on the card.
  await go('/expense/new');
  await page.getByLabel('Monto').first().fill('12000');
  await page.getByText('Oro', { exact: true }).first().click();
  await page.waitForTimeout(500);
  await need('Pagar a meses', 'la opción de pagar a meses en una tarjeta');
  await page.getByText('12 meses', { exact: true }).first().click();
  await page.waitForTimeout(500);
  await need('12 pagos de 1000.00', 'la mensualidad');
  await need('25 de octubre', 'el primer pago, cuando vence el corte que la cobra');
  await shot('ci2-form');
  await click('Guardar', { exact: true, wait: 1800 });

  await go('/accounts');
  await page.getByText('Oro', { exact: true }).first().click();
  await page.waitForTimeout(1500);
  await need('Compras a meses', 'el resumen de compras a meses');
  await need('Pago 1 de 12', 'el avance del plan');
  // Bought after the cut: this statement still asks for the 5,000 it had.
  await need('$5,000', 'el pago del corte no cambia');
  await shot('ci3-card');

  // Apple Pay: «Registro automático» switch.
  await go('/integrations/ios-shortcuts');
  const t = await body();
  if (t.includes('Registro automático')) await shot('ci4-apple-pay');
  console.log('card-installments ok');
}
