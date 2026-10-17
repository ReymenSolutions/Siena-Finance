// Presupuesto: nuevo parte de hoy, se finaliza y queda en «Finalizados».
export default async function ({ page, shot, base }) {
  const wait = (ms = 900) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 700); };
  const expectText = async (t, why) => { if (!(await text()).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text()).slice(0, 700)}`); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await wait(1200); };
  await go('/');
  await click('Continuar');
  await page.getByLabel('Monto').first().fill('5000');
  await click('Empezar', { wait: 1500 });
  await go('/budget/new');
  await page.getByLabel('Monto').first().fill('8000');
  await page.getByText('Global', { exact: true }).first().click(); await wait(700);
  await expectText('Desde hoy', 'opción de inicio');
  await expectText('Convertir en recurrente', 'el interruptor de recurrente');
  await shot('bl1-form');
  await click('Guardar', { exact: true, wait: 2500 });
  await expectText('Presupuesto creado', 'se guardó');
  await go('/budget'); await wait(2500);
  await expectText('Del ', 'rango visible en la tarjeta');
  await shot('bl2-activo');
  await page.getByLabel('Ver el desglose de Global').first().click(); await wait(800);
  await expectText('Desglose · Global', 'el desglose del presupuesto');
  await shot('bl2b-desglose');
  await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'Cerrar' }).first().click().catch(() => undefined); await wait(500);
  await page.getByLabel('Presupuesto Global').first().click();
  await wait(1200);
  await click('Finalizar presupuesto');
  await expectText('¿Finalizar este presupuesto?', 'confirmación');
  await shot('bl3-confirmar');
  await click('Finalizar', { exact: true, wait: 3000 });
  await go('/budget'); await wait(2500);
  await expectText('Finalizados', 'sección de historial');
  await expectText('Finalizado', 'tarjeta marcada');
  await shot('bl4-historial');
  console.log('budget-lifecycle ok');
}
