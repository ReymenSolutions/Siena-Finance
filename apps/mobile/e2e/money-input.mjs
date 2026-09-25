// Live amount formatting ($5,000.00 MXN) and the account-name placeholder.
export default async function ({ page, shot, base }) {
  const click = async (name) => { await page.getByRole('button', { name }).first().click(); await page.waitForTimeout(400); };
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await click('Continuar');
  await page.waitForTimeout(600);

  // Placeholder, not a value.
  const account = page.getByPlaceholder('Ej. Cuenta de Ahorros');
  if ((await account.inputValue()) !== '') throw new Error('la cuenta trae un valor prellenado');
  await shot('m1-empty');

  const balance = page.getByLabel('Monto').first();
  const box = balance.locator('xpath=../..');
  // What the eye sees: the "$" and the overlay text (the real input's text is transparent).
  const shown = async () => (await box.evaluate((el) => el.textContent)).replace(/\s+/g, ' ').trim();
  const expectShown = async (want) => {
    await page.waitForTimeout(150);
    const got = await shown();
    if (got !== want) throw new Error(`se esperaba «${want}», se ve «${got}»`);
  };

  await balance.click();
  // Record every state that gets painted while typing: no intermediate
  // unformatted or empty frames may appear (the flicker bug).
  await box.evaluate((el) => {
    window.__frames = [];
    const overlay = el.querySelector('[aria-hidden="true"]');
    new MutationObserver(() => window.__frames.push(overlay.textContent)).observe(overlay, { subtree: true, childList: true, characterData: true });
  });
  await page.keyboard.type('5000', { delay: 60 });
  const frames = [...new Set(await page.evaluate(() => window.__frames))];
  const want = ['5.00 MXN', '50.00 MXN', '500.00 MXN', '5,000.00 MXN'];
  if (JSON.stringify(frames) !== JSON.stringify(want)) throw new Error(`estados pintados: ${JSON.stringify(frames)}`);
  const color = await balance.evaluate((el) => getComputedStyle(el).color);
  if (!/rgba\(0, 0, 0, 0\)|transparent/.test(color)) throw new Error(`el texto nativo es visible: ${color}`);
  if ((await balance.inputValue()) !== '5,000') throw new Error(`input: ${await balance.inputValue()}`);
  await expectShown('$5,000.00 MXN');

  // Invalid characters are ignored.
  await page.keyboard.type('a$ -', { delay: 40 });
  await expectShown('$5,000.00 MXN');

  // Editing in the middle keeps the caret next to the digit just typed.
  await page.keyboard.press('End');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft'); // 5,|000
  await page.keyboard.type('2', { delay: 40 }); // 52,000 with caret after 2
  await page.keyboard.type('1', { delay: 40 }); // 521,000
  if ((await balance.inputValue()) !== '521,000') throw new Error(`edición en medio: ${await balance.inputValue()}`);

  // Replace everything: 12500.5 → $12,500.50 MXN
  await balance.fill('');
  await page.keyboard.type('12500.5', { delay: 40 });
  await expectShown('$12,500.50 MXN');
  await shot('m2-typing');

  // Currency suffix follows the selected currency.
  await click('USD');
  await expectShown('$12,500.50 USD');
  await click('EUR');
  await expectShown('$12,500.50 EUR');
  await click('MXN');

  // Placeholder comes back when the field is emptied.
  await account.fill('Nómina');
  await account.fill('');
  if ((await account.inputValue()) !== '') throw new Error('no se vació');

  await page.getByPlaceholder('Tu nombre').fill('Reynol');
  await click('Empezar');
  await page.waitForTimeout(1500);
  // Stored as a number: the main account got exactly 12,500.50.
  await page.goto(`${base}/accounts`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const text = await page.locator('body').innerText();
  if (!text.includes('Cuenta principal') || !text.includes('12,500.50')) throw new Error('la cuenta no quedó con $12,500.50');
  await shot('m3-accounts');
  console.log('money input ok');
}
