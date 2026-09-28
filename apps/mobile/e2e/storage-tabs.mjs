// Dos pestañas (o la app de inicio y Safari) con Siena: el almacenamiento solo lo puede tener
// abierto una. La segunda no se congela ni se queda en «Invalid VFS state»: explica qué hacer,
// y «Reintentar» abre los datos en cuanto la otra se cierra. Recargar también los abre.
export default async function ({ page, shot, base }) {
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(page);
  await page.getByRole('button', { name: 'Continuar' }).click(); await wait(page, 500);
  await page.getByPlaceholder('Tu nombre').fill('Reynol'); await page.getByLabel('Monto').first().fill('1000');
  await page.getByRole('button', { name: 'Empezar' }).click(); await wait(page, 2500);
  // Second tab of the same browser while the first one is open.
  const second = await page.context().newPage();
  await second.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(second, 12000);
  const text = await second.locator('body').innerText();
  if (!text.includes('Cierra las otras pestañas o ventanas de Siena') || !text.includes('Reintentar')) throw new Error(`la segunda pestaña debería explicar qué hacer: ${text.slice(0, 300)}`);
  await shot('tab2', second);
  // Close the first tab and retry in the second.
  await page.close(); await wait(second, 1000);
  await second.getByRole('button', { name: 'Reintentar' }).click(); await wait(second, 5000);
  if (!(await second.locator('body').innerText()).includes('Reynol')) throw new Error('«Reintentar» debería abrir los datos al cerrar la otra pestaña');
  // Reload of the same tab (the case of a page that froze): must open again.
  await second.reload({ waitUntil: 'networkidle' }); await wait(second, 5000);
  if (!(await second.locator('body').innerText()).includes('Reynol')) throw new Error('al recargar debería abrir los datos');
}
