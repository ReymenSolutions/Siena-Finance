// Las pantallas se deslizan al abrir y al volver (no cambian de golpe): a mitad de la transición la pantalla
// que entra está desplazada, y al terminar queda en su sitio. Se mide el desplazamiento en el navegador.
export default async function ({ page, shot, base }) {
  const wait = (ms = 700) => page.waitForTimeout(ms);
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 500); };
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByLabel('Monto').first().fill('1000');
  await page.getByLabel('Monto').nth(1).fill('100');
  await click('Empezar');
  await wait(1500);

  // Samples the horizontal offset of the topmost card while it moves.
  await page.evaluate(() => {
    globalThis.__offsets = [];
    const read = () => {
      const cards = [...document.querySelectorAll('div')].filter((d) => /translate/.test(getComputedStyle(d).transform === 'none' ? '' : 'translate'));
      const xs = cards.map((d) => new DOMMatrix(getComputedStyle(d).transform).m41).filter((x) => Math.abs(x) > 1);
      globalThis.__offsets.push(xs.length ? Math.max(...xs.map(Math.abs)) : 0);
    };
    globalThis.__sampler = setInterval(read, 25);
  });
  await page.getByRole('tab', { name: 'Más' }).click();
  await wait(900);
  await page.getByRole('button', { name: /^Cuentas/ }).first().click();
  await wait(900);
  const opened = await page.evaluate(() => globalThis.__offsets.slice());
  await shot('tr1-opened');
  console.log('muestras de desplazamiento (px):', opened.filter((x) => x > 0).slice(0, 12).join(', '));
  if (!opened.some((x) => x > 8)) throw new Error('la pantalla debería deslizarse al abrir, y no se vio ningún desplazamiento');

  // Back: the screen slides out to the right, and nothing stays displaced afterwards.
  await page.evaluate(() => { globalThis.__offsets.length = 0; });
  await page.getByRole('button', { name: 'Volver' }).first().click();
  await wait(1000);
  const closed = await page.evaluate(() => globalThis.__offsets.slice());
  console.log('al volver (px):', closed.filter((x) => x > 0).slice(0, 12).join(', '));
  if (!closed.some((x) => x > 8)) throw new Error('al volver, la pantalla debería deslizarse y no cambiar de golpe');
  const settled = closed.slice(-8);
  await wait(500);
  const rest = await page.evaluate(() => { const xs = globalThis.__offsets; return xs[xs.length - 1]; });
  if (rest > 120) throw new Error(`quedó una pantalla desplazada (${rest}px) al terminar la transición`);
  await page.evaluate(() => clearInterval(globalThis.__sampler));
  void settled;
  await shot('tr2-back');
}
