// Swipe and long-press on movement rows (spec §112).
export default async function ({ page, shot, base }) {
  const click = async (name, exact = false) => {
    await page.getByRole('button', { name, exact }).first().click();
    await page.waitForTimeout(500);
  };
  const go = async (path) => {
    await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1100);
  };
  const drag = async (text, dx) => {
    const box = await page.getByText(text, { exact: true }).first().boundingBox();
    const y = box.y + box.height / 2;
    const x = 195;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(x + (dx * i) / 12, y, { steps: 2 });
    await page.mouse.up();
    await page.waitForTimeout(900);
  };
  await go('/');
  await click('Continuar');
  await page.getByLabel('Monto').first().fill('30500');
  await click('Empezar');
  await page.waitForTimeout(1200);
  for (const t of ['850 Costco', '250 Uber']) {
    await go('/quick');
    await page.getByLabel('Escribe tu movimiento').fill(t);
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: /^Registrar/ }).first().click();
    await page.waitForTimeout(1500); // the screen slides out and the save settles
  }
  await go('/movements');
  await drag('Costco', -170);
  await shot('g1-swiped-left');
  if ((await page.getByText('Costco', { exact: true }).count()) !== 0) throw new Error('swipe izquierdo no eliminó');
  await click('Deshacer');
  await page.waitForTimeout(800);
  if ((await page.getByText('Costco', { exact: true }).count()) === 0) throw new Error('Deshacer no restauró');

  await drag('Uber', 170);
  await page.waitForTimeout(800);
  await shot('g2-swiped-right');
  if ((await page.getByText('Editar movimiento').count()) === 0) throw new Error('swipe derecho no abrió edición');

  await go('/movements');
  const box = await page.getByText('Costco', { exact: true }).first().boundingBox();
  await page.mouse.move(box.x + 10, box.y + 5);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.waitForTimeout(600);
  await shot('g3-long-press');
  for (const label of ['Editar', 'Duplicar', 'Convertir en recurrente', 'Eliminar']) {
    if ((await page.getByRole('button', { name: label, exact: true }).count()) === 0) throw new Error(`falta acción ${label}`);
  }
  console.log('gestures ok');
}
