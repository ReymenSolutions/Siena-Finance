// Muchos movimientos (un estado de cuenta grande): importar, abrir el inicio y las cuentas
// sin congelar la página. Antes, cada consulta pedía un búfer nuevo de 1 MB y un resultado
// de más de 1 MB dejaba la página esperando 30 s por consulta (en iPhone: pantalla negra).
export default async function ({ page, shot, base }) {
  const rows = ['Fecha,Descripción,Cargo,Abono,Saldo'];
  let bal = 500000;
  for (let i = 0; i < 3000; i++) {
    const d = new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 12) * 86400000);
    const dd = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
    const amt = (10 + (i % 97) * 3.17).toFixed(2); bal -= Number(amt);
    rows.push(`${dd},"COMPRA COMERCIO NUMERO ${i} CIUDAD DE MEXICO REF ${100000 + i}",${amt},,${bal.toFixed(2)}`);
  }
  const CSV = rows.join('\r\n');
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500); };
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('500000');
  await click('Empezar', { wait: 1500 });
  await go('/import-statement');
  await click('BBVA', { exact: true, wait: 300 });
  const chooser = page.waitForEvent('filechooser');
  await click('Elegir archivo CSV', { wait: 0 });
  await (await chooser).setFiles({ name: 'grande.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await page.waitForTimeout(2000);
  await click('Revisar movimientos', { wait: 5000 });
  const t0 = Date.now();
  await page.getByRole('button', { name: /^Importar \d+ movimientos/ }).first().click({ timeout: 120000 });
  await page.waitForTimeout(3000);
  if (Date.now() - t0 > 90_000) throw new Error(`importar tardó ${Date.now() - t0} ms`);
  for (const [path, want] of [['/', 'BALANCE DISPONIBLE'], ['/accounts', 'BBVA']]) {
    const s = Date.now();
    await page.goto(`${base}${path}`, { waitUntil: 'load', timeout: 120000 });
    // Responsiveness: how long until the page answers a trivial script while it renders.
    let worst = 0;
    for (let k = 0; k < 10; k++) { const a = Date.now(); await page.evaluate(() => 1); worst = Math.max(worst, Date.now() - a); await page.waitForTimeout(300); }
    if (worst > 5000) throw new Error(`${path}: la página se bloqueó ${worst} ms`);
    if (!(await page.locator('body').innerText()).includes(want)) throw new Error(`${path} no abrió (${Date.now() - s} ms)`);
  }
  await shot('big-home');
}
