// "Convertir en recurrente" from a movement, and "+" menu customization.
export default async function ({ page, shot, base }) {
  const click = async (name, exact = false) => {
    await page.getByRole('button', { name, exact }).first().click();
    await page.waitForTimeout(500);
  };
  const go = async (path) => {
    await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1100);
  };
  await go('/');
  await click('Continuar');
  await page.getByLabel('Monto').first().fill('30500');
  await click('Empezar');
  await page.waitForTimeout(1200);
  await go('/quick');
  await page.getByLabel('Escribe tu movimiento').fill('299 Netflix');
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /^Registrar/ }).first().click();
  await page.waitForTimeout(700);

  await go('/movements');
  const box = await page.getByText('Netflix', { exact: true }).first().boundingBox();
  await page.mouse.move(box.x + 10, box.y + 5);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.waitForTimeout(500);
  await click('Convertir en recurrente', true);
  await page.waitForTimeout(1200);
  await shot('r1-convert-form');
  await click('Guardar', true);
  await page.waitForTimeout(800);

  await go('/recurring');
  await shot('r2-recurring');
  if ((await page.getByText('Netflix', { exact: true }).count()) === 0) throw new Error('no se creó el recurrente');
  if ((await page.getByText('Pendiente desde', { exact: false }).count()) > 0) throw new Error('el pago convertido quedó como pendiente');
  if ((await page.getByText(/\$299 \/ mes/).count()) === 0) throw new Error('no se marcó como suscripción');

  await go('/add-menu-settings');
  await page.getByLabel('Mostrar Transferencia').click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Subir Registro por frase' }).click();
  await page.getByRole('button', { name: 'Subir Registro por frase' }).click();
  await page.getByRole('button', { name: 'Subir Registro por frase' }).click();
  await page.getByRole('button', { name: 'Subir Registro por frase' }).click();
  await page.getByRole('button', { name: 'Subir Registro por frase' }).click();
  await page.waitForTimeout(300);
  await shot('r3-menu-settings');
  await go('/');
  await page.getByRole('button', { name: 'Registrar movimiento' }).click();
  await page.waitForTimeout(600);
  await shot('r4-menu');
  if ((await page.getByRole('button', { name: 'Transferencia', exact: true }).count()) !== 0) throw new Error('Transferencia sigue visible');
  // The sheet renders in a portal after the page, so its buttons are the last matches.
  const labels = await page.locator('[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  if (labels.lastIndexOf('Registro por frase') > labels.lastIndexOf('Cuentas')) throw new Error('Registro por frase no subió antes de Cuentas');
  console.log('recurring + menu ok');
}
