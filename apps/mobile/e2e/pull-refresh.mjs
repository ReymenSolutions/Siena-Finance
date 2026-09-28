// Deslizar hacia abajo para actualizar (web): el indicador aparece y al soltar se actualiza
// (sincroniza con la cuenta): un gasto hecho en otro dispositivo aparece sin recargar.
const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

export default async function ({ page, shot, base, newDevice }) {
  const wait = (p, ms = 1500) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };
  const signIn = async (p) => {
    await p.goto(`${base}/login/`, { waitUntil: 'networkidle' });
    await p.locator('#login-email').fill(ADMIN.email);
    await p.locator('#login-password').fill(ADMIN.password);
    await p.locator('#login button[type="submit"]').click();
    await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
    await wait(p, 3500);
  };
  // A finger dragging down from near the top of the screen.
  const pull = (p, distance, { release = true } = {}) =>
    p.evaluate(async ({ distance, release }) => {
      const target = document.elementFromPoint(195, 300);
      const touch = (y) => new Touch({ identifier: 1, target, pageX: 195, pageY: y, clientX: 195, clientY: y });
      const fire = (type, y) => target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [touch(y)], changedTouches: [touch(y)] }));
      fire('touchstart', 250);
      for (let y = 250; y <= 250 + distance; y += 20) {
        fire('touchmove', y);
        await new Promise((r) => setTimeout(r, 16));
      }
      if (release) fire('touchend', 250 + distance);
    }, { distance, release });

  await signIn(page);
  await click(page, 'Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('20000');
  await click(page, 'Empezar', { wait: 3000 });

  await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  if (!(await text(page)).includes('$20,000')) throw new Error('saldo inicial');

  // A short pull shows the hint and does nothing.
  await pull(page, 100, { release: false });
  if (!(await text(page)).includes('Desliza para actualizar')) throw new Error('debería mostrar «Desliza para actualizar»');
  await pull(page, 260, { release: false });
  if (!(await text(page)).includes('Suelta para actualizar')) throw new Error('debería mostrar «Suelta para actualizar»');
  await shot('pr1-armed');
  await page.evaluate(() => {
    const t = document.elementFromPoint(195, 300);
    const touch = new Touch({ identifier: 1, target: t, pageX: 195, pageY: 510, clientX: 195, clientY: 510 });
    t.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [touch] }));
  });
  await wait(page, 3000);

  // Another device spends 500; a pull here brings it without reloading the page.
  const b = await newDevice();
  await signIn(b);
  await b.goto(`${base}/expense/new`, { waitUntil: 'networkidle' }); await wait(b, 2000);
  await b.getByLabel('Monto').first().fill('500');
  await click(b, 'Guardar', { exact: true, wait: 4000 });

  await pull(page, 260);
  await wait(page, 4000);
  const t = await text(page);
  if (!t.includes('$19,500')) throw new Error(`deslizar debería traer el gasto del otro dispositivo: ${t.slice(0, 300)}`);
  await shot('pr2-updated');
  console.log('pull-refresh ok');
}
