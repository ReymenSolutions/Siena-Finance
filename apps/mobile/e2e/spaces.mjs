// Shared spaces: Reynol creates «Casa» and invites Ana (who never gets the server's pairing code).
export default async function ({ page, shot, base, newDevice }) {
  const pairing = process.env.SIENA_RELAY_PAIRING_CODE;
  if (!pairing) throw new Error('Falta SIENA_RELAY_PAIRING_CODE');
  const on = (p) => ({
    click: async (name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await p.waitForTimeout(opts.wait ?? 700); },
    go: async (path) => { await p.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1200); },
    body: () => p.locator('body').innerText(),
    waitText: (text, timeout = 30_000) => p.getByText(text).first().waitFor({ timeout }),
  });
  const onboard = async (p, name, account, amount) => {
    const d = on(p);
    await d.go('/');
    await d.click('Continuar');
    await p.getByPlaceholder('Tu nombre').fill(name);
    await p.getByPlaceholder('Ej. Cuenta de Ahorros').fill(account);
    await p.getByLabel('Monto').first().fill(amount);
    await d.click('Empezar', { wait: 1500 });
    return d;
  };

  // Reynol: pairs his server and creates the space.
  const a = await onboard(page, 'Reynol', 'BBVA', '20000');
  await a.go('/server');
  await page.getByRole('button', { name: 'Usar código de emparejamiento' }).click();
  await page.getByLabel('Código de emparejamiento').fill(pairing);
  await a.click('Conectar con código', { exact: true, wait: 2500 });
  await a.go('/spaces/new');
  await page.getByLabel('Nombre del espacio').fill('Casa');
  await shot('e1-new-space');
  await a.click('Crear espacio', { wait: 500 });
  await a.waitText('Invitar a alguien');
  await a.click('Crear invitación', { wait: 1500 });
  const invite = /Te invito a «Casa»[\s\S]*?siena-inv:[A-Za-z0-9_-]+[\s\S]*?una sola vez\./.exec(await a.body())?.[0];
  if (!invite) throw new Error('no se generó la invitación');
  await shot('e2-invite');
  // Open Casa and add its shared account.
  await a.click('Abrir este espacio', { wait: 1500 });
  if (!(await a.body()).includes('Casa · compartido')) throw new Error('el inicio no muestra el espacio abierto');
  await a.go('/accounts/new');
  await page.getByPlaceholder('BBVA Débito').fill('Cuenta de la casa');
  await page.getByLabel('Monto').first().fill('8000');
  await a.click('Guardar', { exact: true, wait: 1500 });

  // Ana: her own phone, no pairing code — only the invitation.
  const pageB = await newDevice();
  const b = await onboard(pageB, 'Ana', 'Nu', '3000');
  await b.go('/spaces/join');
  await pageB.getByLabel('Invitación').fill(invite);
  await pageB.waitForTimeout(300);
  if (!(await b.body()).includes('Espacio: «Casa»')) throw new Error('no mostró la vista previa de la invitación');
  await shot('e3-join', pageB);
  await b.click('Unirme', { exact: true, wait: 500 });
  await b.waitText('Casa · compartido');
  await b.go('/accounts');
  let t = await b.body();
  if (!t.includes('Cuenta de la casa') || t.includes('BBVA')) throw new Error(`Ana debería ver solo las cuentas de Casa: ${t.slice(0, 300)}`);
  // The invitation works once.
  await b.go('/spaces/join');
  await pageB.getByLabel('Invitación').fill(invite);
  await b.click('Unirme', { exact: true, wait: 500 });
  await b.waitText('ya se usó o expiró');

  // Ana records a purchase; it reaches Reynol's phone by itself, with her name.
  await b.go('/expense/new?amount=250&merchant=Oxxo');
  await b.click('Guardar', { exact: true, wait: 1000 });
  await a.go('/movements');
  await a.waitText('Oxxo', 60_000);
  if (!/Oxxo[\s\S]{0,120}Ana/.test(await a.body())) throw new Error('la lista no dice quién registró el movimiento');
  await page.getByText('Oxxo').first().click();
  await page.waitForTimeout(1200);
  if (!(await a.body()).includes('Ana')) throw new Error('el movimiento no dice quién lo registró');
  await shot('e4-registered-by');

  // Members; Reynol's personal space stays his own.
  await a.go('/spaces');
  t = await a.body();
  if (!t.includes('Personal') || !t.includes('Casa')) throw new Error('lista de espacios incompleta');
  await shot('e5-spaces');

  // A read-only member: sees Casa, cannot record (the server would refuse her uploads too).
  const spaceUrl = /\/spaces\/[0-9a-f-]{36}/.exec(await page.evaluate(() => location.pathname))?.[0];
  await a.go('/spaces');
  await page.getByRole('button', { name: 'Detalles' }).first().click();
  await page.waitForTimeout(1200);
  await page.getByText('Solo ver', { exact: true }).first().click();
  await a.click('Crear invitación', { wait: 1500 });
  const viewerInvite = /Te invito a «Casa» en Siena \(solo para ver\)[\s\S]*?siena-inv:[A-Za-z0-9_-]+[\s\S]*?una sola vez\./.exec(await a.body())?.[0];
  if (!viewerInvite) throw new Error(`no se generó la invitación de solo lectura ${spaceUrl ?? ''}`);
  const pageC = await newDevice();
  const c = await onboard(pageC, 'Mamá', 'Efectivo', '500');
  await c.go('/spaces/join');
  await pageC.getByLabel('Invitación').fill(viewerInvite);
  await c.click('Unirme', { exact: true, wait: 500 });
  await c.waitText('Casa · solo lectura');
  await c.go('/movements');
  await c.waitText('Oxxo');
  await c.go('/expense/new?amount=99&merchant=Intento');
  await c.click('Guardar', { exact: true, wait: 1000 });
  await c.waitText('No tienes permiso');
  await shot('e6-read-only', pageC);
  await a.go('/spaces');
  await page.getByRole('button', { name: 'Detalles' }).first().click();
  await page.waitForTimeout(1500);
  if (!(await a.body()).includes('Solo puede ver')) throw new Error('la lista de personas no muestra el permiso');
  console.log('spaces ok');
}
