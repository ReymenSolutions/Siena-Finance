// Home tab: scroll to top first, then refresh with only the spinner (no toast, no text); footer stays in Inversiones; Excel export.
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(500); };
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByLabel('Monto').first().fill('30500');
  await page.getByLabel('Monto').nth(1).fill('2100');
  await click('Empezar');
  await page.waitForTimeout(1500);

  // Footer is visible in sections that used to hide it.
  for (const path of ['/investments', '/accounts', '/debts']) {
    await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    for (const tab of ['Inicio', 'Movimientos', 'Presupuesto', 'Más']) {
      if ((await page.getByRole('button', { name: tab, exact: true }).count()) + (await page.getByRole('tab', { name: tab, exact: true }).count()) === 0) throw new Error(`Falta «${tab}» en ${path}`);
    }
  }
  await shot('01-footer-inversiones');

  // Home: tap while scrolled → goes to top; tap again → spinner only.
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const scroller = await page.evaluateHandle(() => [...document.querySelectorAll('*')].find((e) => e.scrollHeight > e.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(e).overflowY)));
  await scroller.evaluate((e) => e.scrollTo(0, 600));
  await page.waitForTimeout(400);
  const home = page.getByRole('button', { name: 'Inicio', exact: true }).or(page.getByRole('tab', { name: 'Inicio', exact: true })).first();
  await home.click();
  await page.waitForTimeout(900);
  const top = await scroller.evaluate((e) => e.scrollTop);
  if (top > 4) throw new Error(`El primer toque no subió al inicio (scrollTop ${top})`);
  await home.click();
  await page.waitForTimeout(150);
  await shot('02-refresh-spinner');
  if ((await page.getByText('Actualizando', { exact: false }).count()) > 0 && (await page.getByText('Actualizando…').count()) > 0) throw new Error('Aparece el texto «Actualizando…»');

  // Excel export downloads an .xlsx.
  await page.goto(`${base}/export`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar a Excel' }).click()]);
  if (!/\.xlsx$/.test(download.suggestedFilename())) throw new Error(`Archivo inesperado: ${download.suggestedFilename()}`);
  await shot('03-export');
}
