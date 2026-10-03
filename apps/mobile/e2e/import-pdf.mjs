// Importar el PDF que descarga la app del banco: Siena IA lee sus movimientos (5 usos), se revisan
// y se importan como cualquier estado de cuenta. Un PDF con contraseña se explica en vez de fallar,
// y un Excel (.xlsx) se lee en el teléfono sin IA.
import { strToU8, zipSync } from 'fflate';

const ADMIN = { email: 'admin@siena.test', password: process.env.SIENA_E2E_ADMIN_PASSWORD };
const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n'.padEnd(400, ' '));
const LOCKED = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R /Encrypt 2 0 R >>\n%%EOF\n'.padEnd(400, ' '));

export default async function ({ page, shot, base }) {
  const wait = (ms = 900) => page.waitForTimeout(ms);
  const text = () => page.locator('body').innerText();
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await wait(opts.wait ?? 700); };
  const choose = async (name, mimeType, buffer) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: /Elegir archivo|Archivo:/ }).first().click();
    await (await chooser).setFiles({ name, mimeType, buffer });
    await wait(1200);
  };
  await page.goto(`${base}/login/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(ADMIN.email);
  await page.locator('#login-password').fill(ADMIN.password);
  await page.locator('#login button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await wait(3000);
  await click('Continuar');
  await page.getByPlaceholder('Ej. Cuenta de Ahorros').fill('BBVA');
  await page.getByLabel('Monto').first().fill('10000');
  await click('Empezar', { wait: 3000 });

  // «IA en la nube» on (off by default on a new device).
  await page.goto(`${base}/server`, { waitUntil: 'networkidle' }); await wait(1500);
  await page.getByLabel('IA en la nube').click(); await wait(500);

  await page.goto(`${base}/import-statement`, { waitUntil: 'networkidle' }); await wait(1500);
  await click('BBVA', { exact: true, wait: 300 });

  // With a password: a clear way out instead of an error from the AI.
  await choose('estado-bloqueado.pdf', 'application/pdf', LOCKED);
  if (!(await text()).includes('tiene contraseña')) throw new Error(`debería explicar el PDF con contraseña:\n${(await text()).slice(0, 500)}`);
  await shot('ip1-locked');

  await choose('BBVA_Estado_de_cuenta.pdf', 'application/pdf', PDF);
  if (!(await text()).includes('5 usos')) throw new Error(`debería decir cuánto cuesta:\n${(await text()).slice(0, 500)}`);
  await shot('ip2-pdf');
  await click('Leer PDF con IA', { wait: 2500 });
  const t = await text();
  if (!t.includes('3 nuevos') || !t.includes('AMAZON MX') || !t.includes('PAGO RECIBIDO')) throw new Error(`la revisión debería listar lo leído:\n${t.slice(0, 700)}`);
  if (t.includes('Cambiar columnas')) throw new Error('lo leído con IA no tiene columnas que cambiar');
  await shot('ip3-review');
  await click('Importar 3 movimientos', { wait: 2000 });

  // 10,000 − 1,299 − 95 + 5,000 = 13,606.
  await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' }); await wait(1500);
  if (!(await text()).includes('13,606')) throw new Error(`el saldo debería ser 13,606:\n${(await text()).slice(0, 400)}`);
  const usage = await page.request.get(`${base}/api/ai/v1/usage`, { headers: { 'x-siena-request': '1' } });
  const used = (await usage.json()).used;
  console.log('usos de IA del admin (sin límite):', used);

  // An Excel file from the bank: read on the phone (no AI).
  const xlsx = zipSync({
    'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="Movs" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8('<sst><si><t>Fecha</t></si><si><t>Concepto</t></si><si><t>Importe</t></si><si><t>FARMACIA DEL AHORRO</t></si></sst>'),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2"><v>46280</v></c><c r="B2" t="s"><v>3</v></c><c r="C2"><v>-230.5</v></c></row></sheetData></worksheet>'),
  });
  await page.goto(`${base}/import-statement`, { waitUntil: 'networkidle' }); await wait(1500);
  await click('BBVA', { exact: true, wait: 300 });
  await choose('movimientos.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', Buffer.from(xlsx));
  await click('Revisar movimientos', { wait: 1500 });
  if (!(await text()).includes('FARMACIA DEL AHORRO')) throw new Error(`el Excel debería leerse:\n${(await text()).slice(0, 500)}`);
  await shot('ip4-xlsx');
  console.log('import pdf ok');
}
