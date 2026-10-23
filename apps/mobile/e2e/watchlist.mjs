// «Acciones a monitorear»: add a stock with targets, see it in the list, edit, remove. Footer stays visible.
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(500); };
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByLabel('Monto').first().fill('30500');
  await page.getByLabel('Monto').nth(1).fill('2100');
  await click('Empezar');
  await page.waitForTimeout(1500);

  await page.goto(`${base}/watchlist`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  if ((await page.getByText('Tu lista está vacía').count()) === 0) throw new Error('La lista debería empezar vacía');
  await shot('01-vacia');

  await page.goto(`${base}/stock/VST`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.getByLabel('Precio de compra').fill('120');
  await page.getByLabel('Precio de venta').fill('180');
  await page.getByLabel('Nota').fill('Esperar corrección');
  await click('Agregar a monitorear');
  await page.waitForTimeout(800);

  await page.goto(`${base}/stock/VST`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.getByLabel('País', { exact: true }).fill('EE. UU.');
  await page.getByLabel(/^Capitalización:/).first().click(); await page.waitForTimeout(500);
  await page.getByRole('radio', { name: /Mediana/ }).first().click(); await page.waitForTimeout(700);
  await click('Guardar estudio');
  await page.waitForTimeout(800);
  await shot('02b-estudio');

  await page.goto(`${base}/watchlist`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  if ((await page.getByText('Estudio: 2 de 6').count()) === 0) throw new Error('Falta el avance del estudio');
  if ((await page.getByText('EE. UU. (1)').count()) === 0) throw new Error('Falta el resumen por país');
  if ((await page.getByText('VST').count()) === 0) throw new Error('VST no aparece en la lista');
  if ((await page.getByText('Compra: 120.00').count()) === 0) throw new Error('Falta el precio de compra');
  await shot('02-con-vst');

  await page.getByText('VST').first().click();
  await page.waitForTimeout(800);
  await shot('03-detalle');
  await click('Quitar de mi lista');
  await page.waitForTimeout(1200);
  await shot('04-quitada');
  await page.goto(`${base}/watchlist`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  if ((await page.getByText('Tu lista está vacía').count()) === 0) throw new Error('VST no se quitó');
}
