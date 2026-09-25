// iOS Shortcuts / Apple Pay integration against a real relay (deploy/siena nginx + apps/relay).
// Run with SIENA_URL pointing at the stack and SIENA_RELAY_PAIRING_CODE set.
export default async function ({ page, shot, base }) {
  const pairing = process.env.SIENA_RELAY_PAIRING_CODE;
  if (!pairing) throw new Error('Falta SIENA_RELAY_PAIRING_CODE');
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 500); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1300); };
  const body = async () => page.locator('body').innerText();
  const post = (token, data) =>
    page.request.post(`${base}/api/shortcuts/v1/transactions`, { headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, data });

  // Onboarding.
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Tarjeta BBVA');
  await page.getByLabel('Monto').first().fill('20000');
  await click('Empezar', { wait: 1500 });

  // Configuración → Integraciones → iOS Shortcuts.
  await go('/settings');
  await click('Integraciones', { wait: 900 });
  await click('iOS Shortcuts', { wait: 1000 });
  await shot('s1-setup');
  if (!(await body()).includes('Registro automático de gastos')) throw new Error('falta la tarjeta informativa');
  if (await page.getByLabel('Guardar ubicación de compras').isChecked()) throw new Error('la ubicación debe estar apagada por defecto');
  await page.getByPlaceholder('Código').fill(pairing);
  await click('Conectar y generar token', { wait: 1500 });
  const token = (await page.getByLabel('Token', { exact: true }).first().textContent())?.trim() ?? '';
  if (!/^sst_[A-Za-z0-9_-]{43}$/.test(token)) throw new Error(`token inesperado: «${token}»`);
  await shot('s2-token-once');
  await click('Ya lo guardé', { wait: 1000 });
  await shot('s3-guide');
  if (!(await body()).includes('/api/shortcuts/v1/transactions')) throw new Error('la guía no muestra la URL');
  await page.goBack();
  await page.waitForTimeout(1000);
  if ((await body()).includes(token)) throw new Error('el token se volvió a mostrar');

  // The Shortcut sends purchases (without opening Siena).
  const r1 = await post(token, { eventId: 'e2e-evt-0000001', amount: '$349.90', merchant: 'STARBUCKS STORE 12451', paymentMethod: 'APPLE_PAY' });
  if (r1.status() !== 202) throw new Error(`compra 1: ${r1.status()}`);
  const reply = await r1.json();
  if (reply.message !== 'Siena recibió $349.90 · STARBUCKS STORE 12451') throw new Error(`respuesta: ${JSON.stringify(reply)}`);
  if ((await post(token, { eventId: 'e2e-evt-0000002', amount: 185, merchant: 'TACOS EL GUERO SA DE CV' })).status() !== 202) throw new Error('compra 2');
  const dup = await post(token, { eventId: 'e2e-evt-0000001', amount: '$349.90', merchant: 'STARBUCKS STORE 12451' });
  if ((await dup.json()).status !== 'duplicate') throw new Error('el evento repetido no fue idempotente');
  if ((await post(token, { eventId: 'e2e-evt-0000003', amount: 'abc' })).status() !== 422) throw new Error('importe inválido aceptado');
  if ((await post('sst_' + 'x'.repeat(43), { eventId: 'e2e-evt-0000004', amount: 1 })).status() !== 401) throw new Error('token falso aceptado');

  // Siena opens: downloads the inbox, records both, notifies.
  await go('/');
  await page.waitForTimeout(2500);
  const alert = page.getByRole('alert');
  const popup = (await alert.count()) ? await alert.first().textContent() : '';
  if (!popup.includes('Siena detectó un gasto de')) throw new Error(`sin popup de compra: «${popup}»`);
  await shot('s4-home-popup');
  const home = await body();
  if (!home.includes('1 compra por revisar') || !home.includes('Tacos El Guero')) throw new Error('falta «Por revisar» con Tacos El Guero');

  // Quick review: pick a category and confirm in one tap.
  await page.getByText('Tacos El Guero', { exact: true }).first().click();
  await page.waitForTimeout(1000);
  await shot('s5-review');
  if (!(await body()).includes('Revisar compra')) throw new Error('no abrió la revisión');
  await page.getByRole('button', { name: /Comida/ }).first().click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /Restaurantes/ }).first().click();
  await click('Confirmar', { exact: true, wait: 1200 });
  if ((await body()).includes('por revisar')) throw new Error('siguió pendiente tras confirmar');

  // Learned: the next purchase at the same place is auto-confirmed.
  await post(token, { eventId: 'e2e-evt-0000005', amount: 210, merchant: 'TACOS EL GUERO' });
  await go('/movements');
  await page.waitForTimeout(1500);
  // Exact row titles (the popup says «Tacos El Guero · Tarjeta BBVA»).
  if ((await page.getByText('Starbucks', { exact: true }).count()) !== 1) throw new Error('Starbucks debería aparecer una sola vez');
  if ((await page.getByText('Tacos El Guero', { exact: true }).count()) !== 2) throw new Error('faltan las compras en Tacos El Guero');
  if ((await page.getByText(/^Restaurantes/).count()) !== 3) throw new Error('las tres compras deberían quedar en Restaurantes');
  await go('/');
  if ((await body()).includes('por revisar')) throw new Error('la regla aprendida no auto-confirmó');

  // Status panel: test, rotate, disconnect.
  await go('/integrations/ios-shortcuts');
  await shot('s6-status');
  const status = await body();
  for (const t of ['Conectado', 'Última comunicación', 'Cuenta predeterminada', 'Tarjeta BBVA', 'Desactivado', 'Activadas']) {
    if (!status.includes(t)) throw new Error(`panel de estado sin «${t}»`);
  }
  await click('Enviar gasto de prueba', { wait: 2500 });
  if (!(await body()).includes('Todo funciona correctamente.')) throw new Error('la prueba no confirmó');
  await shot('s7-test-ok');
  await click('Regenerar token', { wait: 600 });
  await click('Regenerar', { exact: true, wait: 1500 });
  const next = (await page.getByLabel('Token', { exact: true }).first().textContent())?.trim() ?? '';
  if (!next.startsWith('sst_') || next === token) throw new Error('no se regeneró el token');
  if ((await post(token, { eventId: 'e2e-evt-0000006', amount: 1 })).status() !== 401) throw new Error('el token anterior sigue funcionando');
  if ((await post(next, { eventId: 'e2e-evt-0000006', amount: 1, isTest: true })).status() !== 202) throw new Error('el token nuevo no funciona');
  await click('Ya lo guardé', { wait: 800 });
  await go('/integrations/ios-shortcuts');
  await click('Desconectar', { exact: true, wait: 600 });
  await page.getByRole('button', { name: 'Desconectar', exact: true }).last().click();
  await page.waitForTimeout(1500);
  if ((await post(next, { eventId: 'e2e-evt-0000007', amount: 1 })).status() !== 401) throw new Error('tras desconectar el token sigue activo');
  if (!(await body()).includes('Conectar y generar token')) throw new Error('no volvió a la configuración');
  console.log('ios shortcuts ok');
}
