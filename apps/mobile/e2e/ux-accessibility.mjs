// UX-001: el nombre accesible de un campo es su etiqueta visible. UX-005: los selectores de Scout hablan español.
export default async function ({ page, shot, base }) {
  const wait = (ms = 800) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(1200);
  await page.getByRole('button', { name: 'Continuar' }).first().click(); await wait(700);
  await page.getByLabel('Monto').first().fill('5000');
  await page.getByRole('button', { name: 'Empezar' }).first().click(); await wait(1500);

  const named = async (name, why) => {
    const n = await page.getByRole('textbox', { name, exact: true }).count();
    if (n < 1) throw new Error(`${why}: ningún campo de texto se llama «${name}»`);
  };
  await page.goto(`${base}/accounts/new`, { waitUntil: 'networkidle' }); await wait(1200);
  await named('Nombre', 'cuenta nueva');
  await shot('ux1-cuenta');
  await page.goto(`${base}/expense/new`, { waitUntil: 'networkidle' }); await wait(1500);
  await named('Comercio o descripción', 'gasto nuevo');
  await named('Notas', 'gasto nuevo');

  await page.goto(`${base}/investment/opportunities`, { waitUntil: 'networkidle' }); await wait(1500);
  const body = await text();
  for (const raw of ['KNOWN_ASSETS', 'LONG_TERM', 'FUNDAMENTAL_QUALITY']) {
    if (body.includes(raw)) throw new Error(`Scout muestra el código ${raw} en lugar de español`);
  }
  await page.getByLabel(/^Universo:/).first().click(); await wait(600);
  const list = await text();
  for (const label of ['Activos conocidos', 'Lista de seguimiento', 'Temática']) {
    if (!list.includes(label)) throw new Error(`falta «${label}» en el universo`);
  }
  if (list.includes('KNOWN_ASSETS') || list.includes('WATCHLIST')) throw new Error('el universo muestra códigos');
  await shot('ux5-scout');
  console.log('ux-accessibility ok');
}
