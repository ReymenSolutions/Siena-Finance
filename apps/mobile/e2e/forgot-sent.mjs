// «¿Olvidaste tu contraseña?»: al enviar se ve una confirmación clara («Enlace enviado», con el
// correo), el reenvío espera un minuto y «Usar otro correo» vuelve al formulario.
export default async function ({ page, shot, base }) {
  const wait = (ms = 800) => page.waitForTimeout(ms);
  await page.goto(`${base}/login/#forgot`, { waitUntil: 'networkidle' });
  await page.locator('#forgot-email').fill('alguien@siena.test');
  await page.locator('#forgot button[type="submit"]').click();
  await wait(1500);
  const sent = page.locator('#forgot .sent');
  if (!(await sent.isVisible())) throw new Error('debería verse la confirmación');
  const text = await sent.innerText();
  if (!text.includes('Enlace enviado') || !text.includes('alguien@siena.test')) throw new Error(`confirmación incompleta:\n${text}`);
  if (await page.locator('#forgot-email').isVisible()) throw new Error('el formulario debería ocultarse');
  if (!(await page.locator('#forgot .resend').isDisabled())) throw new Error('reenviar debería esperar un minuto');
  if (!(await page.locator('#forgot .resend').innerText()).includes('s)')) throw new Error('reenviar debería mostrar la cuenta regresiva');
  await shot('fs1-sent');
  await page.getByRole('button', { name: 'Usar otro correo' }).click();
  await wait();
  if (!(await page.locator('#forgot-email').isVisible()) || (await sent.isVisible())) throw new Error('«Usar otro correo» debería volver al formulario');
  console.log('forgot-sent ok');
}
