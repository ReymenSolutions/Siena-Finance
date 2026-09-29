// Apple Pay por Atajos: la compra llega sola y se marca «Compra auto-detectada».
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base }) {
  const wait = (ms = 1500) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 700); };
  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(3000);
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Tarjeta Banorte');
  await page.getByLabel('Monto').first().fill('20000');
  await click('Empezar', { wait: 2500 });

  await page.goto(`${base}/integrations/ios-shortcuts`, { waitUntil: 'networkidle' });
  await wait();
  const code = page.getByPlaceholder('Código');
  if (await code.count()) await code.fill(process.env.SIENA_RELAY_PAIRING_CODE ?? 'codigo-de-prueba-e2e');
  await click('Conectar y generar token', { wait: 2000 });
  const token = (await page.getByLabel('Token', { exact: true }).first().textContent())?.trim() ?? '';
  if (!/^sst_[A-Za-z0-9_-]{43}$/.test(token)) throw new Error(`token inesperado: «${token}»`);
  await click('Ya lo guardé', { wait: 1000 });

  // What the simplified Shortcut sends: no eventId, no date.
  const r = await page.request.post(`${base}/api/shortcuts/v1/transactions`, {
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    data: { amount: '$89.50', merchant: 'STARBUCKS STORE 12451', paymentMethod: 'APPLE_PAY' },
  });
  if (r.status() !== 202) throw new Error(`compra: ${r.status()} ${await r.text()}`);

  await page.goto(`${base}/movements`, { waitUntil: 'networkidle' });
  await wait(3000);
  await shot('ad1-list');
  if ((await page.getByText(/Auto-detectada$/).count()) !== 1) throw new Error('la fila no dice «Auto-detectada»');
  await page.getByText('Starbucks', { exact: true }).first().click();
  await wait();
  await shot('ad2-detail');
  const detail = await text();
  if (!detail.includes('Compra auto-detectada · Apple Pay')) throw new Error('el detalle no dice «Compra auto-detectada · Apple Pay»');
  if (!detail.includes('✓ Compra auto-detectada con Apple Pay')) throw new Error('falta el sello bajo el monto');
}
