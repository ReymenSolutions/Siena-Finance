// Web lock (WebAuthn with the device's authenticator), with Chrome's virtual authenticator.
export default async function ({ page, shot, base }) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('4321');
  await click('Empezar', { wait: 1500 });
  await go('/settings');
  await page.getByLabel('Bloqueo biométrico').click();
  await page.waitForTimeout(1500);
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
  if (credentials.length !== 1) throw new Error('no registró el autenticador');
  // Reload with a failing verification: stays on the lock screen, the balance never shows.
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
  await go('/');
  await page.getByText('Inicia sesión').first().waitFor({ timeout: 15_000 });
  await page.waitForTimeout(1500);
  if ((await page.locator('body').innerText()).includes('$4,321')) throw new Error('mostró el saldo sin verificar');
  await shot('w1-locked');
  // Verified → opens.
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
  await click('Iniciar con', { wait: 2500 });
  await page.getByText('$4,321').first().waitFor({ timeout: 15_000 });
  await shot('w2-open');
  console.log('weblock ok');
}
