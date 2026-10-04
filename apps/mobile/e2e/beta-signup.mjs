// Abrir Siena a un grupo: el admin crea un enlace de invitación (cupo, fecha, IA); alguien del grupo
// lo abre, crea su cuenta, confirma su correo y entra. Esa persona envía un fallo con captura desde
// «Enviar comentario» y el admin lo ve en Comentarios. También: registro abierto y «Aprobar todas».
import { deflateSync } from 'node:zlib';

const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };

/** A small valid PNG (a gray square), as a phone screenshot would be. */
function png(size = 64) {
  const crc = (buf) => {
    let c = ~0;
    for (const b of buf) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return ~c >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc((size + 1) * size, 0x88);
  for (let y = 0; y < size; y++) raw[y * (size + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export default async function ({ page, shot, base, newDevice }) {
  const wait = (p, ms = 900) => p.waitForTimeout(ms);
  const text = (p) => p.locator('body').innerText();
  const click = async (p, name, opts = {}) => { await p.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(p, opts.wait ?? 700); };
  const expectText = async (p, t, why) => { if (!(await text(p)).includes(t)) throw new Error(`${why}: falta «${t}»\n${(await text(p)).slice(0, 600)}`); };
  const mails = async () => (await fetch(`${base}/__e2e/mails`)).json();

  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(page, 3000);
  await click(page, 'Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('1000');
  await click(page, 'Empezar', { wait: 3000 });

  // 1. A group link from Administración.
  await page.goto(`${base}/admin`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  await click(page, 'Enlaces de invitación', { wait: 2000 });
  await click(page, 'Crear enlace');
  await page.getByLabel('Nombre del enlace').fill('Grupo de Facebook');
  await page.getByLabel('Cupo de cuentas').fill('25');
  await page.getByRole('button', { name: 'Crear enlace', exact: true }).last().click(); await wait(page, 2000);
  await expectText(page, '0 de 25 cuentas', 'el enlace muestra su cupo');
  await expectText(page, 'IA: 10 usos al mes', 'el enlace muestra su límite de IA');
  await shot('beta1-link');
  const link = /https?:\/\/\S+#join=sgi_[A-Za-z0-9_-]{43}/.exec(await text(page))?.[0];
  if (!link) throw new Error('no aparece el enlace');

  // 2. Someone from the group opens it and creates their account.
  const ana = await newDevice();
  await ana.goto(link.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' }); await wait(ana, 1500);
  await expectText(ana, 'Te invitaron a probar Siena', 'el enlace abre la creación de cuenta');
  await ana.locator('#signup-name').fill('Ana');
  await ana.locator('#signup-email').fill('ana@siena.test');
  await ana.locator('#signup-password').fill('mi frase secreta de ana');
  await ana.locator('#signup-confirm').fill('mi frase secreta de ana');
  await shot('beta2-signup', ana);
  await ana.locator('#signup button[type="submit"]').click(); await wait(ana, 1500);
  await expectText(ana, 'Revisa tu correo', 'pide confirmar el correo');
  const confirm = (await mails()).find((m) => m.to === 'ana@siena.test' && m.subject === 'Confirma tu cuenta de Siena');
  const verify = /https?:\/\/\S+#verify=ssu_[A-Za-z0-9_-]{43}/.exec(confirm?.text ?? '')?.[0];
  if (!verify) throw new Error('no llegó el correo de confirmación');
  // The email as Siena designed it (HTML), rendered.
  if (!confirm.html?.includes('Confirmar mi cuenta')) throw new Error('el correo debería tener el diseño de Siena');
  const mailView = await newDevice();
  await mailView.setContent(confirm.html, { waitUntil: 'load' });
  await shot('beta0-mail', mailView);
  await ana.goto(verify.replace(/^https?:\/\/[^/]+/, base), { waitUntil: 'networkidle' });
  await ana.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(ana, 3000);
  await click(ana, 'Continuar');
  await ana.getByPlaceholder('Ej. Cuenta de Ahorros').fill('Santander');
  await ana.getByLabel('Monto').first().fill('500');
  await click(ana, 'Empezar', { wait: 3000 });

  // 3. Ana reports a bug with a screenshot.
  await ana.goto(`${base}/more`, { waitUntil: 'networkidle' }); await wait(ana, 1500);
  await click(ana, 'Enviar comentario', { wait: 1500 });
  await ana.getByLabel('Comentario', { exact: true }).fill('Al guardar un gasto en Santander el saldo tardó en cambiar.');
  await ana.getByLabel('Pantalla', { exact: true }).fill('Inicio');
  const chooser = ana.waitForEvent('filechooser');
  await click(ana, 'Subir evidencia', { wait: 0 });
  await (await chooser).setFiles({ name: 'captura.png', mimeType: 'image/png', buffer: png() });
  await wait(ana, 1500);
  await shot('beta3-feedback', ana);
  await click(ana, 'Enviar', { exact: true, wait: 2000 });
  await expectText(ana, '¡Gracias!', 'confirma el envío');

  // 4. The admin reads it, with its screenshot.
  await page.goto(`${base}/admin`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  await expectText(page, '1 por revisar', 'el panel cuenta el comentario');
  await click(page, 'Fallos y sugerencias', { wait: 2000 });
  await expectText(page, 'Al guardar un gasto en Santander', 'el comentario llega');
  await expectText(page, 'Ana · ana@siena.test', 'dice quién lo envió');
  await click(page, 'Ver captura', { wait: 2000 });
  if ((await page.getByLabel('Captura del comentario').count()) === 0) throw new Error('no se ve la captura');
  await shot('beta4-inbox');
  await page.keyboard.press('Escape'); await wait(page, 600);

  // 5. Open sign-up: the sign-in page offers to create an account.
  await page.goto(`${base}/admin`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  await page.getByLabel('Registro abierto').click(); await wait(page, 1500);
  const visitor = await newDevice();
  await visitor.goto(`${base}/login/`, { waitUntil: 'networkidle' }); await wait(visitor, 1500);
  await visitor.getByText('¿No tienes cuenta? Créala aquí').click(); await wait(visitor, 800);
  await expectText(visitor, 'Crea tu cuenta de Siena', 'registro abierto desde el inicio de sesión');

  // 6. «Aprobar todas», with invitations sent by email (switch in Administración).
  await page.goto(`${base}/admin`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  await page.getByLabel('Enviar invitaciones por correo').click(); await wait(page, 1500);
  for (const [name, email] of [['Beto', 'beto@siena.test'], ['Caro', 'caro@siena.test']]) {
    await visitor.request.post(`${base}/api/auth/v1/access-requests`, { headers: { 'content-type': 'application/json', 'x-siena-request': '1', origin: base, 'sec-fetch-site': 'same-origin' }, data: { name, email } });
  }
  await page.goto(`${base}/users?tab=requests`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  await click(page, 'Aprobar todas (2)');
  await page.getByRole('button', { name: 'Aprobar todas', exact: true }).last().click(); await wait(page, 2000);
  await expectText(page, '2 invitaciones enviadas por correo', 'aprobar todas');
  // 7. «Aprobar solicitudes solas»: a request from the sign-in page gets its invitation at once.
  await page.goto(`${base}/admin`, { waitUntil: 'networkidle' }); await wait(page, 2500);
  await page.getByLabel('Aprobar solicitudes solas').click(); await wait(page, 1500);
  await page.getByText('Aprobar solicitudes solas').scrollIntoViewIfNeeded();
  await shot('beta5-switches');
  const dani = await newDevice();
  await dani.goto(`${base}/login/#request`, { waitUntil: 'networkidle' }); await wait(dani, 1000);
  await dani.locator('#request-name').fill('Dani');
  await dani.locator('#request-email').fill('dani@siena.test');
  await dani.locator('#request button[type="submit"]').click(); await wait(dani, 1500);
  await expectText(dani, 'Revisa tu correo', 'la solicitud se aprueba sola');
  await expectText(dani, 'Te enviamos una invitación a dani@siena.test', 'dice a dónde llegó');
  const welcome = (await mails()).find((m) => m.to === 'dani@siena.test' && m.subject === 'Siena: tu acceso está listo');
  if (!welcome) throw new Error('debería llegar la invitación por correo');
  if (/te invitó/.test(welcome.text) || !welcome.text.includes('Dani')) throw new Error('el correo debería saludar a Dani sin el nombre del admin');
  const welcomeView = await newDevice();
  await welcomeView.setContent(welcome.html, { waitUntil: 'load' });
  await shot('beta6-approved-mail', welcomeView);
  console.log('beta signup ok');
}
