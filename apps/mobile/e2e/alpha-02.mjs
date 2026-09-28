// Alpha 0.2: Siena IA through the Siena server (fake engine in the e2e stack).
export default async function ({ page, shot, base }) {
  const pairing = process.env.SIENA_RELAY_PAIRING_CODE;
  if (!pairing) throw new Error('Falta SIENA_RELAY_PAIRING_CODE');
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 700); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  const body = () => page.locator('body').innerText();
  await go('/');
  await click('Continuar');
  await page.getByLabel('Monto').first().fill('20000');
  await click('Empezar', { wait: 1500 });

  // Off until connected and switched on.
  await go('/receipt');
  if (!(await body()).includes('Activa Siena IA')) throw new Error('el recibo debería pedir activar la IA');
  await go('/server');
  await page.getByRole('button', { name: 'Usar código de emparejamiento' }).click();
  await page.getByLabel('Código de emparejamiento').fill(pairing);
  await click('Conectar con código', { exact: true, wait: 2500 });
  await page.getByLabel('IA en la nube').click();
  await page.waitForTimeout(300);
  await shot('ai1-server');

  // Free text the local rules do not understand → «Interpretar con IA».
  await go('/quick');
  await page.getByLabel('Escribe tu movimiento').fill('ayer pasé al súper y se me fueron como 1,250 pesos');
  await page.waitForTimeout(600);
  await click('Interpretar con IA', { wait: 1500 });
  let t = await body();
  if (!t.includes('Interpretado con IA') || !t.includes('$1250')) throw new Error(`no interpretó con IA: ${t.slice(0, 400)}`);
  await shot('ai2-quick');
  await page.getByRole('button', { name: /^Registrar/ }).last().click();
  await page.waitForTimeout(1500);

  // Receipt: pick a photo, review, save through the normal form.
  await go('/receipt');
  const chooser = page.waitForEvent('filechooser');
  await click('Elegir de fotos', { wait: 100 });
  await (await chooser).setFiles('assets/favicon.png');
  await page.waitForTimeout(2500);
  t = await body();
  if (!t.includes('Soriana') || !t.includes('532.40')) throw new Error(`no leyó el recibo: ${t.slice(0, 400)}`);
  await shot('ai3-receipt');
  await click('Revisar y guardar', { wait: 1500 });
  await click('Guardar', { exact: true, wait: 1500 });

  // Assistant with the phone-computed summary.
  await go('/assistant');
  await click('¿En qué gasté más este mes?', { wait: 2000 });
  t = await body();
  if (!t.includes('Este mes llevas $1782.40 en gastos.')) throw new Error(`respuesta inesperada: ${t.slice(0, 500)}`);
  await shot('ai4-assistant');
  await click('¿Qué datos ve Siena IA?', { wait: 800 });
  if (!(await body()).includes('"mesActual"')) throw new Error('no muestra el contexto enviado');
  await shot('ai5-context');
  console.log('alpha 0.2 ok');
}
