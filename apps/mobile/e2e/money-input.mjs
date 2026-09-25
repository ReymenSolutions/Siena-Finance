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
  const box = balance.locator('xpath=..');
  // What the eye sees, left to right: visible text nodes and the input's value.
  const shown = () =>
    box.evaluate((el) =>
      [...el.children]
        .filter((c) => getComputedStyle(c).opacity !== '0')
        .map((c) => (c.tagName === 'INPUT' ? c.value : c.textContent))
        .join('')
        .replace(/\s+/g, ' ')
        .trim(),
    );
  const expectShown = async (want) => {
    await page.waitForTimeout(150);
    const got = await shown();
    if (got !== want) throw new Error(`se esperaba «${want}», se ve «${got}»`);
  };

  await balance.click();
  await page.keyboard.type('5000', { delay: 40 });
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
