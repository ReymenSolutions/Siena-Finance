// Web: la copia local vive en memoria y se guarda en IndexedDB. Recargar conserva los datos
// y una segunda pestaña los abre sin bloquear a la primera (antes, con OPFS, solo una podía).
export default async function ({ page, base }) {
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(page);
  await page.getByRole('button', { name: 'Continuar' }).click(); await wait(page, 500);
  await page.getByPlaceholder('Tu nombre').fill('Reynol'); await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('1000');
  await page.getByRole('button', { name: 'Empezar' }).click(); await wait(page, 2500);
  await page.goto(`${base}/expense/new`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await page.getByLabel('Monto').first().fill('100');
  await page.getByRole('button', { name: 'Guardar', exact: true }).first().click(); await wait(page, 2500);

  await page.reload({ waitUntil: 'networkidle' }); await wait(page, 2500);
  await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  if (!(await text(page)).includes('$900')) throw new Error(`al recargar debería conservar el gasto: ${(await text(page)).slice(0, 300)}`);

  const second = await page.context().newPage();
  await second.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(second, 2500);
  const t = await text(second);
  if (!t.includes('$900') || t.includes('No pudimos abrir')) throw new Error(`la segunda pestaña debería abrir los datos: ${t.slice(0, 300)}`);
  // The first one keeps working.
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  if ((await text(page)).includes('No pudimos abrir')) throw new Error('la primera pestaña dejó de funcionar');
}
