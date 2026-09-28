// Un navegador donde una versión anterior dejó el almacenamiento con 32 archivos: Siena
// quita los vacíos que sobran (Safari no podía abrir tantos) y abre los datos normalmente.
export default async function ({ page, base }) {
  const wait = (ms = 1500) => page.waitForTimeout(ms);
  const count = () => page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('expo-sqlite', { create: true });
    let n = 0;
    for await (const [, h] of dir) if (h.kind === 'file') n++;
    return n;
  });
  await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait();
  await page.getByRole('button', { name: 'Continuar' }).click(); await wait(500);
  await page.getByPlaceholder('Tu nombre').fill('Reynol'); await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('1000');
  await page.getByRole('button', { name: 'Empezar' }).click(); await wait(2500);

  // Leave the page, then add empty pool files like the old version did (blank, unassociated).
  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' }); await wait(1000);
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('expo-sqlite', { create: true });
    for (let i = 0; i < 30; i++) await dir.getFileHandle(`viejo${i}`, { create: true });
  });
  const before = await count();
  if (before < 32) throw new Error(`se esperaban más de 32 archivos para la prueba, hay ${before}`);

  await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(4000);
  const t = await page.locator('body').innerText();
  if (!t.includes('BBVA') || t.includes('No pudimos abrir')) throw new Error(`debería abrir los datos: ${t.slice(0, 300)}`);
  const after = await count();
  if (after > 12) throw new Error(`deberían quedar como mucho 12 archivos, quedan ${after} (antes ${before})`);
}
