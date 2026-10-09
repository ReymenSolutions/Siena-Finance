// Stock chart: price axis, time ticks, cursor while pressing and dragging, and show/hide of the chart section.
// Needs the e2e stack (apps/relay/test/e2e-stack.ts) at SIENA_URL with SIENA_RELAY_PAIRING_CODE.
export default async function ({ page, shot, base }) {
  const pairing = process.env.SIENA_RELAY_PAIRING_CODE;
  if (!pairing) throw new Error('Falta SIENA_RELAY_PAIRING_CODE');
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 600); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  await go('/');
  await click('Continuar');
  await page.getByLabel('Monto').first().fill('20000');
  await click('Empezar', { wait: 1500 });
  await go('/server');
  await page.getByRole('button', { name: 'Usar código de emparejamiento' }).click();
  await page.getByLabel('Código de emparejamiento').fill(pairing);
  await click('Conectar con código', { exact: true, wait: 2500 });

  await go('/stock/META');
  await page.waitForTimeout(1500);
  await shot('01-grafica');
  const chart = page.getByLabel(/Gráfica de precio/);
  const box = await chart.boundingBox();
  if (!box) throw new Error('No aparece la gráfica');
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 5 });
  await page.waitForTimeout(300);
  await shot('02-cursor');
  const text = await page.locator('body').innerText();
  if (!/\d{1,2} \w+\.?, \d{2}:\d{2}/.test(text)) throw new Error('El cursor no muestra fecha y hora');
  await page.mouse.up();
  await page.waitForTimeout(300);

  // A tap pins the cursor; tapping the same spot again lets it go.
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5);
  await page.waitForTimeout(300);
  await shot('02b-fijo');
  if (!/\d{1,2} \w+\.?, \d{2}:\d{2}/.test(await page.locator('body').innerText())) throw new Error('El toque no dejó el cursor fijo');
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5);
  await page.waitForTimeout(300);
  if (/\d{1,2} \w+\.?, \d{2}:\d{2}/.test(await page.locator('body').innerText())) throw new Error('El segundo toque no soltó el cursor');

  await click('Ocultar la gráfica y las estadísticas');
  if ((await page.getByLabel(/Gráfica de precio/).count()) !== 0 || (await page.getByText('Cierre anterior').count()) !== 0) throw new Error('La gráfica o las estadísticas siguen visibles');
  await shot('03-oculta');
  await click('Mostrar la gráfica y las estadísticas');
  await click('1S');
  await shot('04-semana');
}
