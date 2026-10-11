// Categorías repetidas: aparece el aviso, pide confirmación y quita solo la copia sin uso.
export default async function ({ page, shot, base }) {
  const wait = (ms = 900) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 700); };
  const expectText = async (t, why) => { if (!(await text()).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text()).slice(0, 700)}`); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await wait(1200); };
  await go('/');
  await click('Continuar');
  await page.getByLabel('Monto').first().fill('5000');
  await click('Empezar', { wait: 1500 });

  await go('/categories');
  if ((await text()).includes('Categorías repetidas')) throw new Error('no debería haber repetidas al inicio');
  for (let i = 0; i < 2; i++) {
    await click('Nueva categoría');
    await page.locator('input:visible').first().fill('Mascotas');
    await click('Guardar', { exact: true, wait: 1000 });
  }
  await expectText('Categorías repetidas', 'aviso de repetidas');
  await shot('cd1-aviso');
  await click('Revisar y limpiar');
  await expectText('¿Quitar las categorías repetidas?', 'confirmación');
  await expectText('Mascotas', 'nombre en la confirmación');
  await shot('cd2-confirmar');
  await click('Quitar repetidas', { wait: 1500 });
  if ((await text()).includes('Categorías repetidas')) throw new Error('el aviso debería desaparecer');
  const n = (await text()).split('Mascotas').length - 1;
  if (n !== 1) throw new Error(`debe quedar una «Mascotas», hay ${n}`);
  await shot('cd3-limpio');
  console.log('category-duplicates ok');
}
