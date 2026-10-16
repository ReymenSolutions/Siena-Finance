// Categoría como lista: al elegir una con subcategorías aparece debajo el campo «Subcategoría».
export default async function ({ page, shot, base }) {
  const wait = (ms = 800) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const need = async (t, why) => { if (!(await text()).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text()).slice(0, 700)}`); };
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(1200);
  await page.getByRole('button', { name: 'Continuar' }).first().click(); await wait(700);
  await page.getByLabel('Monto').first().fill('5000');
  await page.getByRole('button', { name: 'Empezar' }).first().click(); await wait(1500);
  // A category with a subcategory.
  await page.goto(`${base}/categories`, { waitUntil: 'networkidle' }); await wait(1200);
  await page.getByRole('button', { name: 'Nueva categoría' }).first().click(); await wait(700);
  await page.locator('input:visible').first().fill('Sub de prueba');
  await page.getByText('Alimentos', { exact: false }).first().click().catch(() => undefined);
  await page.getByRole('button', { name: 'Guardar', exact: true }).first().click(); await wait(1500);

  await page.goto(`${base}/expense/new`, { waitUntil: 'networkidle' }); await wait(1500);
  await page.getByLabel(/^Categoría:/).first().click(); await wait(600);
  await shot('cs1-lista');
  await need('subcategoría', 'la lista dice cuáles tienen subcategorías');
  await page.getByText(/subcategor/).first().locator('xpath=ancestor::*[@role="radio"][1]').click(); await wait(700);
  await need('Subcategoría de', 'el campo de subcategoría aparece debajo');
  await shot('cs2-subcategoria');
  console.log('category-select ok');
}
