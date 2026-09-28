// En segundo plano Siena suelta el almacenamiento (iOS suspende la página; si lo retenía,
// al volver quedaba en negro y al recargar no se podía abrir). Pestaña A pasa a segundo
// plano → otra página lo puede abrir; al volver, A lo retoma sola en la siguiente consulta.
export default async function ({ page, base }) {
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  const setHidden = (p, hidden) => p.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(page);
  await page.getByRole('button', { name: 'Continuar' }).click(); await wait(page, 500);
  await page.getByPlaceholder('Tu nombre').fill('Reynol'); await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('1000');
  await page.getByRole('button', { name: 'Empezar' }).click(); await wait(page, 2500);

  await setHidden(page, true); await wait(page, 1000);
  const other = await page.context().newPage();
  await other.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(other, 4000);
  const t = await other.locator('body').innerText();
  if (!t.includes('BBVA')) throw new Error(`con la otra en segundo plano, esta página debería abrir los datos: ${t.slice(0, 300)}`);
  await other.close(); await wait(page, 500);

  // Back to the first one: the next query takes the files back.
  await setHidden(page, false);
  await page.getByText('Movimientos', { exact: true }).last().click(); await wait(page, 2500);
  const back = await page.locator('body').innerText();
  if (back.includes('No pudimos abrir') || !back.includes('Movimientos')) throw new Error(`al volver debería seguir funcionando: ${back.slice(0, 300)}`);
  // And it still writes.
  await page.goto(`${base}/expense/new`, { waitUntil: 'networkidle' }); await wait(page, 2000);
  await page.getByLabel('Monto').first().fill('50');
  await page.getByRole('button', { name: 'Guardar', exact: true }).first().click(); await wait(page, 2000);
  await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  if (!(await page.locator('body').innerText()).includes('$950')) throw new Error('el gasto guardado después de volver no aparece');
}
