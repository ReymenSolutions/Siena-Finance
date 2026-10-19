// FIN-002: dos dispositivos venden offline la única acción; al juntarlos, la venta que sobra queda «en conflicto»,
// no se pierde, no deja la posición negativa y se resuelve borrando el duplicado.
export default async function ({ page: a, shot, base, newDevice }) {
  const wait = (p, ms = 900) => p.waitForTimeout(ms);
  const click = async (p, name, exact = true) => { await p.getByRole('button', { name, exact }).first().click(); await wait(p, 1000); };
  const text = (p) => p.locator('body').innerText();
  const onboard = async (p, name) => {
    await p.goto(`${base}/`, { waitUntil: 'networkidle' }); await wait(p, 1200);
    await click(p, 'Continuar', false);
    await p.getByPlaceholder('Tu nombre').fill(name); await p.getByLabel('Monto').first().fill('1000');
    await click(p, 'Empezar', false); await wait(p, 1500);
  };
  const exportBackup = async (p, file) => {
    await p.goto(`${base}/backup`, { waitUntil: 'networkidle' }); await wait(p, 1000);
    const [download] = await Promise.all([p.waitForEvent('download'), click(p, 'Exportar backup')]);
    await download.saveAs(file);
  };
  const restore = async (p, file) => {
    await p.goto(`${base}/backup`, { waitUntil: 'networkidle' }); await wait(p, 1000);
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), click(p, 'Elegir archivo de backup')]);
    await chooser.setFiles(file);
    await p.getByRole('button', { name: 'Restaurar', exact: true }).last().click(); await wait(p, 2200);
  };
  const sell = async (p, price) => {
    await p.goto(`${base}/investment/sell?symbol=ABC&quantity=1&price=${price}`, { waitUntil: 'networkidle' }); await wait(p, 1200);
    await click(p, 'Registrar venta', false); await wait(p, 800);
  };

  // Dispositivo A: cuenta, compra de 1 acción y respaldo de partida.
  await onboard(a, 'Ana');
  await a.goto(`${base}/accounts/new?type=BROKERAGE`, { waitUntil: 'networkidle' }); await wait(a, 1200);
  await a.getByPlaceholder('Interactive Brokers').fill('IB'); await a.getByLabel('Monto').first().fill('1000');
  await click(a, 'Guardar');
  await a.goto(`${base}/investment/buy?symbol=ABC&quantity=1&price=100`, { waitUntil: 'networkidle' }); await wait(a, 1200);
  await click(a, 'Registrar compra', false); await wait(a, 800);
  const baseFile = '/tmp/siena-fin002-base.json';
  await exportBackup(a, baseFile);

  // Dispositivo B: parte de ese respaldo y vende 1 «sin conexión».
  const b = await newDevice();
  await onboard(b, 'Ana B');
  await restore(b, baseFile);
  await sell(b, 120);
  const fromB = '/tmp/siena-fin002-b.json';
  await exportBackup(b, fromB);

  // A también vende 1 y luego integra lo de B: ya no se rechaza.
  await sell(a, 110);
  await restore(a, fromB);
  await a.goto(`${base}/investments`, { waitUntil: 'networkidle' }); await wait(a, 1500);
  let body = await text(a);
  if (!body.includes('1 venta en conflicto')) throw new Error(`debería avisar de la venta en conflicto:\n${body.slice(0, 900)}`);
  await shot('fin002-conflicto');

  // Resolver: borrar el duplicado.
  await a.getByText('Venta · ABC').first().click(); await wait(a, 900);
  await a.getByRole('button', { name: 'Eliminar operación', exact: true }).first().click(); await wait(a, 600);
  await a.getByRole('button', { name: 'Eliminar', exact: true }).last().click(); await wait(a, 1500);
  body = await text(a);
  if (body.includes('en conflicto')) throw new Error('el conflicto debería desaparecer al eliminar el duplicado');
  console.log('investment-conflict ok');
}
