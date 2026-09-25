// Backup round trip: export on one browser profile, restore on a fresh one.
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
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByLabel('Monto').first().fill('30500');
  await click('Empezar');
  await page.waitForTimeout(1200);
  await go('/expense/new?amount=850&merchant=Costco');
  await click('Guardar', true);
  await go('/quick');
  await page.getByLabel('Escribe tu movimiento').fill('Recibí 18 mil de nómina');
  await page.waitForTimeout(400);
  await click('Registrar');
  await go('/');
  const before = await page.getByText(/^\$[\d,]+$/).first().textContent();
  await shot('b1-home-before');

  await go('/backup');
  const [download] = await Promise.all([page.waitForEvent('download'), click('Exportar backup')]);
  const path = `/tmp/siena-backup-e2e.json`;
  await download.saveAs(path);
  await shot('b2-backup-screen');

  // Fresh browser profile = a new phone.
  const fresh = await page.context().browser().newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, httpCredentials: page.context()._options?.httpCredentials });
  const p2 = await fresh.newPage();
  await p2.goto(`${base}/`, { waitUntil: 'networkidle' });
  await p2.waitForTimeout(1200);
  const [chooser] = await Promise.all([p2.waitForEvent('filechooser'), p2.getByRole('button', { name: 'Restaurar desde un backup' }).click()]);
  await chooser.setFiles(path);
  await p2.waitForTimeout(3000);
  await p2.screenshot({ path: `${process.argv[3] ?? 'e2e/screenshots'}/b3-restored-home.png` });
  const after = await p2.getByText(/^\$[\d,]+$/).first().textContent();
  if (before !== after) throw new Error(`patrimonio distinto: ${before} vs ${after}`);
  await p2.goto(`${base}/movements`, { waitUntil: 'networkidle' });
  await p2.waitForTimeout(1200);
  for (const label of ['Costco', 'Salario']) {
    if ((await p2.getByText(label, { exact: true }).count()) === 0) throw new Error(`falta ${label} tras restaurar`);
  }
  await p2.screenshot({ path: `${process.argv[3] ?? 'e2e/screenshots'}/b4-restored-movements.png` });

  // Restoring the same file again must not duplicate anything.
  await p2.goto(`${base}/backup`, { waitUntil: 'networkidle' });
  await p2.waitForTimeout(1000);
  const [chooser2] = await Promise.all([p2.waitForEvent('filechooser'), p2.getByRole('button', { name: 'Elegir archivo de backup' }).click()]);
  await chooser2.setFiles(path);
  await p2.waitForTimeout(800);
  await p2.getByRole('button', { name: 'Restaurar', exact: true }).last().click();
  await p2.waitForTimeout(1500);
  await p2.screenshot({ path: `${process.argv[3] ?? 'e2e/screenshots'}/b5-restore-again.png` });
  const txt = await p2.getByText(/Backup restaurado/).first().textContent();
  if (!/Nuevos: 0 movimientos/.test(txt ?? '')) throw new Error(`restaurar dos veces duplicó datos: ${txt}`);
  await fresh.close();
  console.log(`patrimonio ${before} → ${after}; segunda restauración: ${txt}`);
}
