// Budget alerts, bell, history, persistence and the new home (spec validation list).
export default async function ({ page, shot, base }) {
  const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(opts.wait ?? 500); };
  const go = async (path) => { await page.goto(`${base}${path}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  const bellLabel = async () => (await page.getByRole('button', { name: /^Notificaciones/ }).first().getAttribute('aria-label')) ?? '';
  const unread = async () => Number((await bellLabel()).match(/(\d+) sin leer/)?.[1] ?? 0);
  const expectUnread = async (n, why) => {
    const got = await unread();
    if (got !== n) throw new Error(`${why}: se esperaban ${n} sin leer y hay ${got}`);
  };
  const quickExpense = async (amount, concept) => {
    await go('/gasto-rapido');
    await page.getByLabel('¿Cuánto gastaste?').fill(amount);
    await click('Continuar');
    await page.getByLabel('¿Qué compraste?').fill(concept);
    await click('Guardar gasto', { wait: 900 });
    if ((await page.getByText('Gasto registrado correctamente').count()) === 0) throw new Error('no confirmó el gasto rápido');
  };
  const popupTitle = async () => {
    const alert = page.getByRole('alert');
    return (await alert.count()) ? (await alert.first().textContent()) ?? '' : '';
  };

  // 0. Onboarding with $50,000.
  await go('/');
  await click('Continuar');
  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await page.getByLabel('Monto').first().fill('50000');
  await click('Empezar', { wait: 1500 });
  await expectUnread(0, 'inicio');
  await shot('a0-home');

  // 1. Global monthly budget of $10,000 with 50/75/90/100 (default).
  await go('/budget/new');
  await page.getByLabel('Monto').first().fill('10000');
  await page.getByText('Global', { exact: true }).click();
  await page.getByPlaceholder('Restaurantes').fill('General');
  await click('Guardar', { exact: true, wait: 900 });

  // 2–5. Cross thresholds one by one: each alert once, the badge grows, a popup appears.
  await quickExpense('5000', 'Súper');
  await click('Listo', { wait: 900 });
  if (!(await popupTitle()).includes('Presupuesto de General al 50%')) throw new Error(`popup 50%: «${await popupTitle()}»`);
  await shot('a1-popup-50');
  await click('Cerrar alerta');
  if (await popupTitle()) throw new Error('la X no cerró el popup');
  await expectUnread(1, '50%');
  await quickExpense('100', 'Café');
  await click('Listo', { wait: 900 });
  await expectUnread(1, 'sin umbral nuevo no hay alerta');
  if (await popupTitle()) throw new Error('popup sin alerta nueva');
  await quickExpense('2400', 'Gasolina'); // 75%
  await click('Listo', { wait: 900 });
  await expectUnread(2, '75%');

  // 8. One movement crossing several thresholds: 90%, 100% and exceeded.
  await quickExpense('4000', 'Renta'); // 115%
  await click('Listo', { wait: 900 });
  const multi = await popupTitle();
  if (!multi.includes('excedido') || !multi.includes('+2 alertas más')) throw new Error(`popup múltiple: «${multi}»`);
  await shot('a2-popup-exceeded');
  await expectUnread(5, 'varios umbrales');

  // Bell panel: latest notifications. Opening the bell counts as seeing them (badge 0); a tap goes to the budget.
  await page.getByRole('button', { name: /^Notificaciones/ }).first().click();
  await page.waitForTimeout(900);
  await shot('a3-bell-panel');
  await expectUnread(0, 'abrir la campana');
  const panelText = await page.locator('body').innerText();
  for (const t of ['Presupuesto de General al 50%', 'Presupuesto de General al 75%', 'Presupuesto de General al 90%', 'Presupuesto de General al 100%', 'Presupuesto de General excedido']) {
    if (!panelText.includes(t)) throw new Error(`falta en la campana: ${t}`);
  }
  if (!panelText.includes('Has utilizado $5,000.00 MXN de tu presupuesto de $10,000.00 MXN.')) throw new Error('mensaje del 50% incorrecto');
  await page.getByRole('button', { name: /^No leída\. Presupuesto de General al 50%/ }).first().click();
  await page.waitForTimeout(900);
  if (!page.url().includes('/budget/')) throw new Error('abrir la notificación no llevó al presupuesto');
  await go('/');
  await expectUnread(0, 'abrir una notificación');

  // 7. Reload: read state and alerts persist.
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await expectUnread(0, 'tras recargar');

  // 9–10. Edit and delete a movement: no duplicates, no inconsistencies.
  await go('/movements');
  await page.getByText('Renta', { exact: true }).first().click();
  await page.waitForTimeout(800);
  await click('Editar', { exact: true, wait: 800 });
  await page.getByLabel('Monto').first().fill('4500');
  await click('Guardar', { exact: true, wait: 900 });
  await go('/');
  await expectUnread(0, 'editar sin cruzar umbrales nuevos');
  await go('/movements');
  await page.getByText('Renta', { exact: true }).first().click();
  await page.waitForTimeout(800);
  await click('Eliminar', { exact: true, wait: 600 });
  const confirm = page.getByRole('button', { name: 'Eliminar', exact: true });
  if (await confirm.count()) await confirm.last().click();
  await page.waitForTimeout(900);
  await go('/');
  await expectUnread(0, 'eliminar');
  await quickExpense('4000', 'Renta otra vez'); // back above 100%: already notified this period
  await click('Listo', { wait: 900 });
  await expectUnread(0, 'volver a cruzar en el mismo periodo');

  // History screen.
  await go('/notifications');
  await shot('a4-history');
  const history = await page.locator('body').innerText();
  if (!history.includes('Presupuesto de General excedido') || !history.includes('Hoy')) throw new Error('historial incompleto');

  // Managing them: select two and delete them, mark one unread, then clear the read ones.
  const rows = () => page.getByRole('checkbox');
  await click('Seleccionar', { exact: true, wait: 600 });
  if ((await rows().count()) !== 5) throw new Error(`al seleccionar deberían verse 5 casillas: ${await rows().count()}`);
  await rows().nth(0).click();
  await rows().nth(1).click();
  await page.waitForTimeout(300);
  if (!(await page.locator('body').innerText()).includes('2 seleccionadas')) throw new Error('debería decir «2 seleccionadas»');
  await shot('a4b-select');
  await page.getByRole('button', { name: 'Eliminar', exact: true }).first().click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Eliminar', exact: true }).last().click();
  await page.waitForTimeout(1200);
  if (!(await page.locator('body').innerText()).includes('2 notificaciones eliminadas')) throw new Error('falta la confirmación de eliminadas');
  await click('Seleccionar', { exact: true, wait: 600 });
  if ((await rows().count()) !== 3) throw new Error(`deberían quedar 3: ${await rows().count()}`);
  await rows().nth(0).click();
  await page.getByRole('button', { name: 'No leídas', exact: true }).last().click();
  await page.waitForTimeout(1200);
  if (!(await page.locator('body').innerText()).includes('No leídas (1)')) throw new Error('marcar una como no leída: debería haber 1 sin leer');
  if ((await page.getByRole('button', { name: /Cerrar aviso|Cerrar alerta/ }).count()) > 0) throw new Error('marcar como no leída no debería mostrar el aviso emergente');
  await page.getByRole('button', { name: /Borrar leídas/ }).first().click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Borrar leídas', exact: true }).last().click();
  await page.waitForTimeout(1200);
  const cleared = await page.locator('body').innerText();
  if (!cleared.includes('2 notificaciones eliminadas')) throw new Error('falta la confirmación de «Borrar leídas»');
  if (!cleared.includes('Marcar todas como leídas')) throw new Error('falta «Marcar todas como leídas»');
  await click('Marcar todas como leídas', { wait: 1200 });
  if ((await page.locator('body').innerText()).includes('No leídas (')) throw new Error('marcar todas como leídas: no deberían quedar sin leer');
  await shot('a4c-managed');

  // 11. New period: the same thresholds alert again in next month.
  const d = new Date();
  const next = new Date(d.getFullYear(), d.getMonth() + 1, 3);
  const iso = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-03`;
  await go(`/gasto-rapido?amount=6000&concept=Colegiatura&date=${iso}`);
  await page.waitForTimeout(1200);
  if ((await page.getByText('$6,000.00 MXN · Colegiatura').count()) === 0) throw new Error('el enlace de Atajos no registró el gasto');
  await shot('a5-shortcut-link');
  await click('Listo', { wait: 900 });
  await go('/');
  await expectUnread(1, 'nuevo periodo');

  // Home by period: moving to next month recalculates the figures.
  const body1 = await page.locator('body').innerText();
  await shot('a6-home-current');
  await click('Mes siguiente', { wait: 1200 });
  const body2 = await page.locator('body').innerText();
  if (body1 === body2 || !/aún no empieza/.test(body2)) throw new Error('cambiar de periodo no recalculó');
  if (!body2.includes('-$6,000')) throw new Error('los gastos del mes siguiente no aparecen');
  await shot('a7-home-next');
  await click('Mes anterior', { wait: 1200 });
  await click('Proyección', { wait: 700 });
  const proj = await page.locator('body').innerText();
  if (!proj.includes('Estimación') || !proj.includes('Balance estimado al cierre')) throw new Error('proyección sin aviso de estimación');
  await shot('a8-projection');
  // The new period's alert: opening the bell clears the badge; the panel shows what was new.
  await go('/');
  await page.getByRole('button', { name: /^Notificaciones/ }).first().click();
  await page.waitForTimeout(900);
  await expectUnread(0, 'abrir la campana otra vez');
  const after = await page.locator('body').innerText();
  if (!after.includes('Presupuesto de General')) throw new Error(`la campana debería seguir mostrando las recientes: ${after.slice(0, 400)}`);
  await shot('a9-bell-read');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await expectUnread(0, 'tras recargar, la campana sigue en 0');
  console.log('alerts ok');
}
