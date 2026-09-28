// Siena abierta en dos pestañas del mismo navegador: las dos funcionan, se turnan el
// almacenamiento (cada una lo suelta al quedar inactiva) y cada una ve lo que guardó la otra.
// Antes, la segunda se quedaba sin poder abrir los datos o congelada.
export default async function ({ page, base }) {
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  const expense = async (p, amount) => {
    await p.goto(`${base}/expense/new`, { waitUntil: 'networkidle' }); await wait(p, 2500);
    await p.getByLabel('Monto').first().fill(amount);
    await p.getByRole('button', { name: 'Guardar', exact: true }).first().click(); await wait(p, 2000);
  };
  const balance = async (p) => {
    await p.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(p, 3000);
    return p.locator('body').innerText();
  };
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(page);
  await page.getByRole('button', { name: 'Continuar' }).click(); await wait(page, 500);
  await page.getByPlaceholder('Tu nombre').fill('Reynol'); await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('1000');
  await page.getByRole('button', { name: 'Empezar' }).click(); await wait(page, 2500);

  // A second tab while the first one stays open (and visible).
  const second = await page.context().newPage();
  const t = await balance(second);
  if (!t.includes('$1,000') || t.includes('No pudimos abrir')) throw new Error(`la segunda pestaña debería abrir los datos: ${t.slice(0, 300)}`);

  // Each tab saves, one after the other, and sees the other's changes.
  await expense(page, '100');
  await expense(second, '50');
  const a = await balance(page);
  const b = await balance(second);
  for (const [name, text] of [['primera', a], ['segunda', b]]) {
    if (!text.includes('$850')) throw new Error(`la ${name} pestaña debería ver $850 (1,000 − 100 − 50): ${text.slice(0, 300)}`);
  }
}
