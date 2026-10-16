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
  await click('Tarjeta Banorte', { exact: true });
  const code = page.getByPlaceholder('Código');
  if (await code.count()) await code.fill(process.env.SIENA_RELAY_PAIRING_CODE ?? 'codigo-de-prueba-e2e');
  await click('Conectar y generar token', { wait: 2000 });
  const token = (await page.getByLabel('Token', { exact: true }).first().textContent())?.trim() ?? '';
  if (!/^sst_[A-Za-z0-9_-]{43}$/.test(token)) throw new Error(`token inesperado: «${token}»`);
  await click('Ya lo guardé', { wait: 1000 });

  // What the simplified Shortcut sends: no eventId, no date.
  const r = await page.request.post(`${base}/api/shortcuts/v1/transactions`, {
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    data: { amount: '$89.50', merchant: 'STARBUCKS STORE 12451', card: 'Nu Mastercard Gold', paymentMethod: 'APPLE_PAY' },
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
  if (!detail.includes('Nu Mastercard Gold') || !detail.includes('Tarjeta Banorte')) throw new Error('el detalle debe mostrar la tarjeta y la cuenta predeterminada');

  // Now the Nu account exists: the Wallet card shows it as a one-tap suggestion. The purchase moves.
  await page.goto(`${base}/accounts/new`, { waitUntil: 'networkidle' }); await wait();
  await page.getByLabel(/^Tipo de cuenta:/).first().click(); await page.waitForTimeout(400);
  await page.getByText('Tarjeta de crédito', { exact: true }).last().click(); await page.waitForTimeout(500);
  await page.getByPlaceholder('American Express').fill('Nu Crédito');
  await page.getByLabel('Monto').first().fill('0');
  await click('Guardar', { exact: true, wait: 2000 });

  await page.goto(`${base}/integrations/ios-shortcuts`, { waitUntil: 'networkidle' });
  await wait(2500);
  if (!(await text()).includes('Nu Mastercard Gold')) throw new Error('no aparece la tarjeta detectada');
  await click('Registrar en Nu Crédito', { exact: true, wait: 2000 });
  await shot('ad3-cards');
  if (!(await text()).includes('se registra en Nu Crédito')) throw new Error('la tarjeta no quedó asignada a Nu Crédito');
  const next = await page.request.post(`${base}/api/shortcuts/v1/transactions`, {
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    data: { amount: '45', merchant: 'OXXO 1234', card: 'Nu Mastercard Gold', paymentMethod: 'APPLE_PAY' },
  });
  if (next.status() !== 202) throw new Error(`compra 2: ${next.status()}`);
  // A card seen for the first time whose name points to one account goes there by itself.
  const third = await page.request.post(`${base}/api/shortcuts/v1/transactions`, {
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    data: { amount: '10', merchant: 'UBER', card: 'Nu Visa Clásica', paymentMethod: 'APPLE_PAY' },
  });
  if (third.status() !== 202) throw new Error(`compra 3: ${third.status()}`);
  await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' });
  await wait(3000);
  await shot('ad4-accounts');
  const accounts = await text();
  if (!accounts.includes('-$144.50')) throw new Error(`Nu Crédito debería deber $144.50 (89.50 movida + 45 + 10 de otra tarjeta Nu):\n${accounts.slice(0, 500)}`);

  // Admin: share the Shortcut; a new token then offers «Copiar token e instalar atajo».
  await page.goto(`${base}/integrations/ios-shortcuts`, { waitUntil: 'networkidle' });
  await wait(2500);
  await page.getByLabel('Enlace de iCloud del atajo').fill('https://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef');
  await click('Guardar enlace', { wait: 2500 });
  await click('Regenerar token', { exact: true, wait: 800 });
  await page.getByRole('button', { name: /Regenerar/ }).last().click();
  await wait(2500);
  await shot('ad5-install');
  if (!(await text()).includes('Copiar token e instalar atajo')) throw new Error('falta «Copiar token e instalar atajo»');
}
