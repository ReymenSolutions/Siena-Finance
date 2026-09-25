// Fixes from device testing: transfer MXN→USD with a saved rate and «Disponible», correcting a sale,
// portfolio donut + positions, and Frecuentes add / edit / remove.
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  const body = () => page.locator('body').innerText();
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Cuenta De Ahorros');
  await page.getByLabel('Monto').first().fill('60000');
  await click('Empezar', { wait: 1500 });
  await go('/settings');
  await page.getByPlaceholder('18.20').fill('20');
  await click('Agregar tipo de cambio', { wait: 900 });
  await go('/accounts/new?type=BROKERAGE');
  await page.getByPlaceholder('Interactive Brokers').fill('GBM');
  await click('Guardar', { exact: true });

  // Transfer $50,000 MXN → GBM (USD): received is suggested from the rate; «Disponible» is shown.
  await go('/transfer/new');
  await page.getByLabel('Monto').first().fill('50000');
  await page.getByRole('button', { name: /GBM/ }).last().click();
  await page.waitForTimeout(500);
  await shot('t1-transfer');
  const t = await body();
  if (!t.includes('Disponible') || !t.includes('$60,000')) throw new Error('falta «Disponible: $60,000»');
  if (!t.includes('Calculado con tu tipo de cambio')) throw new Error('no sugirió el monto recibido');
  await click('Guardar', { exact: true, wait: 1200 });
  if (page.url().includes('/transfer/new')) throw new Error(`la transferencia no se guardó: ${await body()}`);

  // Buy 2 META, then a wrong sale of 2, corrected to 1.
  await go('/investment/buy?symbol=META&quantity=2&price=750');
  await page.getByLabel('Comisión').fill('1');
  await click('Registrar compra', { wait: 1200 });
  await go('/investment/buy?symbol=MSFT&quantity=1.30425&price=516');
  await click('Registrar compra', { wait: 1200 });
  await go('/investment/sell?symbol=META&quantity=2&price=950');
  await click('Registrar venta', { wait: 1200 });
  await go('/investments');
  await page.getByText('Venta · META').first().click();
  await page.waitForTimeout(600);
  await shot('i1-operation-sheet');
  await click('Corregir operación', { wait: 1200 });
  if (!(await body()).includes('Corregir venta')) throw new Error('no abrió «Corregir venta»');
  await page.getByLabel('Cantidad').fill('1');
  await click('Guardar corrección', { wait: 1500 });
  await go('/investments');
  await page.waitForTimeout(800);
  const inv = await body();
  if (!inv.includes('Mis posiciones') || !/META[\s\S]*1 •/.test(inv)) throw new Error('META debería quedar con 1 acción');
  if ((inv.match(/Venta · META/g) ?? []).length !== 1) throw new Error('la venta corregida no reemplazó a la original');
  if (!inv.includes('Distribución') || !inv.includes('Efectivo')) throw new Error('falta la gráfica de distribución');
  await shot('i2-portfolio');
  await page.mouse.move(195, 500);
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(500);
  await shot('i3-positions');

  // Frecuentes: add by hand, edit, remove.
  await go('/frequent');
  await click('Agregar frecuente', { wait: 1000 });
  await page.getByLabel('Nombre del frecuente').fill('Café');
  await page.getByLabel('Monto').first().fill('55');
  await click('Guardar frecuente', { wait: 1200 });
  if (!(await body()).includes('agregado por ti')) throw new Error('el frecuente manual no aparece');
  await shot('f1-frequent-added');
  await click('Opciones de Café', { wait: 600 });
  await shot('f2-frequent-menu');
  await click('Editar frecuente', { wait: 1000 });
  await page.getByLabel('Monto').first().fill('60');
  await click('Guardar frecuente', { wait: 1200 });
  if (!(await body()).includes('-$60')) throw new Error('la edición no cambió el monto');
  await click('Opciones de Café', { wait: 600 });
  await click('Quitar de frecuentes', { wait: 900 });
  if ((await body()).includes('agregado por ti')) throw new Error('no se quitó el frecuente');
  console.log('portfolio fixes ok');
}
