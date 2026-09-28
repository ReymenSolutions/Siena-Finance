// Migración real (web): datos creados con la versión anterior (OPFS de expo-sqlite) y la
// versión nueva en el mismo sitio. La nueva los encuentra, pide confirmación, los recupera
// sin duplicar, los guarda en la cuenta (verificado en el servidor) y otro dispositivo los ve.
// Los datos de otra cuenta en el mismo navegador no se ofrecen.
//
// Necesita dos builds y el stack (no corre en la suite normal):
//   SIENA_E2E_STACK=/ruta/e2e-stack.mjs SIENA_E2E_DIST_OLD=/ruta/dist-anterior SIENA_E2E_DIST_NEW=/ruta/dist-nueva
//   SIENA_URL=http://localhost:8140 SIENA_E2E_ADMIN_PASSWORD=… node e2e/run.mjs e2e/migration-web.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };
const env = (k) => {
  if (!process.env[k]) throw new Error(`falta ${k}`);
  return process.env[k];
};

export default async function ({ page, shot, base, newDevice }) {
  const port = new URL(base).port;
  const dir = mkdtempSync(join(tmpdir(), 'siena-mig-'));
  const common = { ...process.env, SIENA_E2E_DB: join(dir, 'relay.db'), SIENA_E2E_SECRET: Buffer.alloc(32, 7).toString('base64') };
  let stack = null;
  const startStack = async (dist) => {
    stack = spawn('node', [env('SIENA_E2E_STACK'), dist, port, 'codigo-de-prueba-e2e'], { env: common, stdio: 'ignore' });
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`${base}/login/`)).ok) return;
      } catch {
        // not up yet
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error('el stack no arrancó');
  };
  const stopStack = async () => {
    stack?.kill();
    await new Promise((r) => setTimeout(r, 1500));
  };
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };
  const signIn = async (p, email, password) => {
    await p.goto(`${base}/login/`, { waitUntil: 'networkidle' });
    await p.locator('#login-email').fill(email);
    await p.locator('#login-password').fill(password);
    await p.locator('#login button[type="submit"]').click();
    await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
    await wait(p, 3500);
  };
  const signOut = async (p) => {
    await p.goto(`${base}/account`, { waitUntil: 'networkidle' }); await wait(p, 2000);
    await click(p, 'Cerrar sesión', { exact: true, wait: 600 });
    await p.getByRole('button', { name: 'Cerrar sesión', exact: true }).last().click();
    await p.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 });
  };

  try {
    // --- Previous version: the admin and Ana use the same browser; data only in OPFS.
    await startStack(env('SIENA_E2E_DIST_OLD'));
    await signIn(page, ADMIN.email, ADMIN.password);
    await click(page, 'Continuar');
    await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA del admin');
    await page.getByLabel('Monto').first().fill('20000');
    await click(page, 'Empezar', { wait: 2500 });
    await page.goto(`${base}/users`, { waitUntil: 'networkidle' }); await wait(page, 2000);
    await click(page, 'Invitar a alguien');
    await page.getByLabel('Correo').fill('ana@siena.test');
    await click(page, 'Crear invitación', { wait: 1500 });
    const invite = /https?:\/\/\S+#invite=sui_[A-Za-z0-9_-]{43}/.exec(await text(page))[0];
    await signOut(page);
    await page.goto(invite.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' }); await wait(page);
    await page.locator('#invite-name').fill('Ana');
    await page.locator('#invite-password').fill('mi frase secreta de ana');
    await page.locator('#invite-confirm').fill('mi frase secreta de ana');
    await page.locator('#invite button[type="submit"]').click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }); await wait(page, 3500);
    await click(page, 'Continuar');
    await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Santander');
    await page.getByLabel('Monto').first().fill('5000');
    await click(page, 'Empezar', { wait: 2500 });
    await page.goto(`${base}/expense/new`, { waitUntil: 'networkidle' }); await wait(page, 2000);
    await page.getByLabel('Monto').first().fill('100');
    await click(page, 'Guardar', { exact: true, wait: 2500 });
    await page.goto(`${base}/login/`, { waitUntil: 'networkidle' }); // leave the old app (it releases OPFS)
    await wait(page, 1500);
    await stopStack();

    // --- New version, same site and browser: Ana's data is found and saved to her account.
    await startStack(env('SIENA_E2E_DIST_NEW'));
    await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(page, 5000);
    const found = await text(page);
    if (!found.includes('Encontramos tus datos') || !found.includes('1 cuenta') || !found.includes('1 movimiento')) throw new Error(`debería ofrecer los datos anteriores de Ana: ${found.slice(0, 400)}`);
    if (found.includes('No están asociados')) throw new Error('los datos de Ana no deberían aparecer como «sin cuenta»');
    await shot('mig1-found');
    await click(page, 'Recuperar y guardar en mi cuenta', { wait: 6000 });
    await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(page, 3000);
    const mine = await text(page);
    if (!mine.includes('Santander') || !mine.includes('$4,900') || mine.includes('BBVA del admin')) throw new Error(`Ana debería ver solo lo suyo ($4,900): ${mine.slice(0, 400)}`);

    // Another device of Ana: everything is on the server, once.
    const other = await newDevice();
    await signIn(other, 'ana@siena.test', 'mi frase secreta de ana');
    await other.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(other, 4000);
    const there = await text(other);
    if (!there.includes('$4,900') || there.split('Santander').length - 1 !== 1) throw new Error(`el otro dispositivo debería tener los datos de Ana una vez: ${there.slice(0, 400)}`);
    await shot('mig2-other-device', other);

    // Reloading does not offer them again, nor duplicate.
    await page.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(page, 4000);
    if ((await text(page)).includes('Encontramos tus datos')) throw new Error('no debería volver a ofrecerlos');

    // The admin, on the same browser, is offered only their own old data.
    await signOut(page);
    await signIn(page, ADMIN.email, ADMIN.password);
    const adminFound = await text(page);
    if (!adminFound.includes('Encontramos tus datos') || adminFound.includes('Santander')) throw new Error(`al admin solo sus datos: ${adminFound.slice(0, 400)}`);
    console.log('migration ok');
  } finally {
    await stopStack();
  }
}
