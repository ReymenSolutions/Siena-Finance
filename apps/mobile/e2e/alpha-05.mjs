// Alpha 0.5: encrypted sync between two devices (two browser profiles) through the Siena server.
// Needs the e2e stack (apps/relay/test/e2e-stack.ts) at SIENA_URL with SIENA_RELAY_PAIRING_CODE.
export default async function ({ page, shot, base, newDevice }) {
  const pairing = process.env.SIENA_RELAY_PAIRING_CODE;
  if (!pairing) throw new Error('Falta SIENA_RELAY_PAIRING_CODE');
  const secret = 'correcto caballo batería grapa';
  const on = (p) => ({
    click: async (name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await p.waitForTimeout(opts.wait ?? 700); },
    go: async (path) => { await p.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1200); },
    body: () => p.locator('body').innerText(),
    waitText: (text, timeout = 30_000) => p.getByText(text).first().waitFor({ timeout }),
  });
  const setUp = async (p, name, account, amount) => {
    const d = on(p);
    await d.go('/');
    await d.click('Continuar');
    await p.getByPlaceholder('Tu nombre').fill(name);
    await p.getByPlaceholder('Ej. Cuenta de Ahorros').fill(account);
    await p.getByLabel('Monto').first().fill(amount);
    await d.click('Empezar', { wait: 1500 });
    await d.go('/server');
    await p.getByRole('button', { name: 'Usar código de emparejamiento' }).click();
    await p.getByLabel('Código de emparejamiento').fill(pairing);
    await d.click('Conectar con código', { exact: true, wait: 2500 });
    return d;
  };

  // Device A (iPhone): first device creates the vault.
  const a = await setUp(page, 'Reynol', 'BBVA', '20000');
  await a.go('/sync');
  if (!(await a.body()).includes('Activar en este dispositivo')) throw new Error('A debería ofrecer activar');
  await page.getByLabel('Frase secreta').fill(secret);
  await page.getByLabel('Repite la frase').fill(`${secret}x`);
  if (!(await a.body()).includes('Las frases no coinciden')) throw new Error('no avisó que las frases no coinciden');
  await page.getByLabel('Repite la frase').fill(secret);
  await shot('s1-activate');
  await a.click('Activar sincronización', { wait: 500 });
  await a.waitText('Activa · cifrado de extremo a extremo');
  await shot('s2-active');

  // Device B (iPad/web): joins with the same passphrase; a wrong one is rejected.
  const pageB = await newDevice();
  const b = await setUp(pageB, 'Reynol', 'Nu', '5000');
  await b.go('/sync');
  if (!(await b.body()).includes('Unir este dispositivo')) throw new Error('B debería ofrecer unirse');
  await pageB.getByLabel('Frase secreta').fill('otra frase equivocada');
  await b.click('Unir y sincronizar', { wait: 500 });
  await b.waitText('No pudimos descifrar');
  await shot('s3-wrong-pass', pageB);
  await pageB.getByLabel('Frase secreta').fill(secret);
  await b.click('Unir y sincronizar', { wait: 500 });
  await b.waitText('Activa · cifrado de extremo a extremo');
  await b.go('/accounts');
  let t = await b.body();
  if (!t.includes('BBVA') || !t.includes('Nu')) throw new Error(`B no recibió las cuentas de A: ${t.slice(0, 300)}`);
  // B's seeded default categories were merged, not duplicated.
  await b.go('/categories');
  t = await b.body();
  if (t.split('Supermercado').length - 1 !== 1) throw new Error('categorías duplicadas tras unirse');
  await shot('s4-b-accounts', pageB);

  // Back on A: syncing brings B's account.
  await a.go('/sync');
  await a.click('Sincronizar ahora', { wait: 500 });
  await a.waitText('cambios recibidos de otros dispositivos');
  await a.go('/accounts');
  t = await a.body();
  if (!t.includes('Nu')) throw new Error(`A no recibió la cuenta de B: ${t.slice(0, 300)}`);
  // 20,000 + 5,000
  if (!t.includes('$25,000')) throw new Error(`patrimonio esperado $25,000 en A: ${t.slice(0, 300)}`);

  // Near real time: a purchase on B shows up on A (left open on Cuentas) without touching anything.
  await b.go('/expense/new?amount=850&merchant=Costco');
  await b.click('Guardar', { exact: true, wait: 1000 });
  await a.waitText('$24,150', 60_000);
  await shot('s6-live', page);

  await a.go('/sync');
  t = await a.body();
  if (!t.includes('Versiones guardadas')) throw new Error('sin historial de versiones');
  await shot('s5-history');
  console.log('alpha 0.5 ok');
}
