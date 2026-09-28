// Siena abierta en dos pestañas del mismo navegador: la nueva pide los datos y la anterior
// los suelta y muestra «Siena se abrió en otra pestaña» con «Usar aquí», sin congelarse
// ninguna. «Usar aquí» los recupera; lo guardado en la otra pestaña se conserva.
export default async function ({ page, base }) {
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const expense = async (p, amount) => {
    await p.goto(`${base}/expense/new`, { waitUntil: 'networkidle' }); await wait(p, 2500);
    await p.getByLabel('Monto').first().fill(amount);
    await p.getByRole('button', { name: 'Guardar', exact: true }).first().click(); await wait(p, 2000);
  };
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(page);
  await page.getByRole('button', { name: 'Continuar' }).click(); await wait(page, 500);
  await page.getByPlaceholder('Tu nombre').fill('Reynol'); await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('1000');
  await page.getByRole('button', { name: 'Empezar' }).click(); await wait(page, 2500);
  await expense(page, '100');

  // A second tab: it opens the data, the first one steps aside.
  const second = await page.context().newPage();
  const t0 = Date.now();
  await second.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(second, 3000);
  const t = await text(second);
  if (!t.includes('$900') || t.includes('No pudimos abrir')) throw new Error(`la segunda pestaña debería abrir los datos: ${t.slice(0, 300)}`);
  if (Date.now() - t0 > 15000) throw new Error(`abrir en la segunda pestaña tardó ${Date.now() - t0} ms`);
  const first = await text(page);
  if (!first.includes('Siena se abrió en otra pestaña') || !first.includes('Usar aquí')) throw new Error(`la primera debería avisar que se abrió en otra: ${first.slice(0, 300)}`);
  await expense(second, '50');

  // «Usar aquí» in the first one: it takes the data back and sees what the second saved.
  await page.getByRole('button', { name: 'Usar aquí' }).click();
  await page.waitForLoadState('networkidle'); await wait(page, 4000);
  await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(page, 3000);
  const back = await text(page);
  if (!back.includes('$850')) throw new Error(`la primera debería ver $850 al volver: ${back.slice(0, 300)}`);
  if (!(await text(second)).includes('Siena se abrió en otra pestaña')) throw new Error('la segunda debería avisar ahora');
}
