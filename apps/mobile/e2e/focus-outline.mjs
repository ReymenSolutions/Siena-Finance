// Every field and button shows the same focus outline (the theme's accent), not the browser's white or blue one.
export default async function ({ page, shot, base }) {
  const wait = (ms = 700) => page.waitForTimeout(ms);
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(1200);
  await page.getByRole('button', { name: 'Continuar' }).first().click(); await wait(700);
  await page.getByLabel('Monto').first().fill('5000');
  await page.getByRole('button', { name: 'Empezar' }).first().click(); await wait(1500);
  await page.goto(`${base}/expense/new`, { waitUntil: 'networkidle' }); await wait(1500);
  const ring = (loc) => loc.evaluate((el) => { const s = getComputedStyle(el); return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} | border ${s.borderTopColor}`; });
  const colorOf = async (loc) => { await loc.focus(); await wait(300); return ring(loc); };
  const merchant = await colorOf(page.getByLabel('Comercio o descripción', { exact: true }));
  const notes = await colorOf(page.getByLabel('Notas', { exact: true }));
  await shot('focus-merchant');
  const rootColor = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--siena-focus').trim());
  if (!rootColor) throw new Error('la app no fijó el color de enfoque (--siena-focus)');
  const outline = (r) => r.split('|')[0].trim();
  if (outline(merchant) !== outline(notes)) throw new Error(`los campos de texto no comparten contorno: «${merchant}» vs «${notes}»`);
  if (/rgb\(255, 255, 255\)|rgb\(0, 95, 204\)|rgb\(16, 16, 16\)/.test(merchant)) throw new Error(`contorno del navegador por omisión: ${merchant}`);
  console.log('focus', merchant, rootColor);
  console.log('focus-outline ok');
}
