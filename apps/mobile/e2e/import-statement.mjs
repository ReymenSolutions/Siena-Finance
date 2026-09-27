// Reglas de categorización + importar estado de cuenta CSV: a rule «OXXO →
// Supermercado», a bank CSV with a movement already registered by hand, and a
// second import of the same file that finds everything.
const CSV = [
  'Cuenta: ****1234',
  'Fecha,Descripción,Cargo,Abono,Saldo',
  '01/09/2026,"COMPRA OXXO INSURGENTES 1234",85.50,,19914.50',
  '02/09/2026,SPEI RECIBIDO NOMINA,,"16,000.00","35,914.50"',
  '15/09/2026,STARBUCKS STORE 12451,95.00,,35819.50',
].join('\r\n');

export default async function ({ page, shot, base }) {
  await page.clock.install({ time: new Date('2026-09-16T10:00:00') });
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500); };
  const body = () => page.locator('body').innerText();
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('20000');
  await click('Empezar', { wait: 1500 });

  // A rule: OXXO → Supermercado.
  await go('/rules');
  await click('Crear regla', { wait: 800 });
  await page.getByLabel('Comercio').fill('OXXO');
  await click('Comida', { wait: 300 });
  await click('Supermercado', { wait: 300 });
  await click('Guardar', { exact: true, wait: 1200 });
  let t = await body();
  if (!t.includes('OXXO') || !t.includes('Supermercado')) throw new Error(`la regla no aparece: ${t.slice(0, 400)}`);
  await shot('is1-rules');

  // The coffee was registered by hand the day before the bank's date.
  await go('/expense/new');
  await page.getByLabel('Monto').first().fill('95');
  await page.getByPlaceholder('Costco, Uber, Starbucks…').fill('Starbucks');
  await click('Ayer', { exact: true, wait: 300 });
  await click('Guardar', { exact: true, wait: 1500 });

  const upload = async () => {
    await go('/import-statement');
    await click('BBVA', { exact: true, wait: 300 });
    const chooser = page.waitForEvent('filechooser');
    await click('Elegir archivo CSV', { wait: 0 });
    await (await chooser).setFiles({ name: 'bbva-septiembre.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
    await page.waitForTimeout(1200);
    await click('Revisar movimientos', { wait: 1500 });
    return body();
  };

  t = await upload();
  if (!t.includes('2 nuevos') || !t.includes('1 posible duplicado')) throw new Error(`resumen inesperado: ${t.slice(0, 700)}`);
  if (!t.includes('Supermercado')) throw new Error('la regla debería clasificar OXXO como Supermercado');
  await shot('is2-preview');
  await click('Importar 2 movimientos', { wait: 1500 });

  // BBVA: 20,000 − 95 (by hand) − 85.50 + 16,000 = 35,819.50, like the bank.
  await go('/accounts');
  t = await body();
  if (!t.includes('35,819.50')) throw new Error(`BBVA debería quedar en $35,819.50: ${t.slice(0, 600)}`);

  // Same file again: nothing new.
  t = await upload();
  if (!t.includes('0 nuevos') || !t.includes('2 ya importados')) throw new Error(`la segunda importación debería reconocer todo: ${t.slice(0, 700)}`);
  await shot('is3-reimport');
}
