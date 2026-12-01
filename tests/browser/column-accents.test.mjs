import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const baseURL = process.env.RETROCKS_TEST_URL ?? 'http://127.0.0.1:3002';

function color(locator, property) {
  return locator.evaluate((element, property) => getComputedStyle(element)[property], property);
}

test('Column interaction accents follow the header color on desktop and mobile', { timeout: 30_000 }, async (t) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({
    baseURL,
    colorScheme: 'dark',
    viewport: { width: 1280, height: 800 },
  });
  page.setDefaultTimeout(5000);

  await page.goto('/retro');
  await page.getByRole('button', { name: 'Create board', exact: true }).click();
  await page.waitForURL('**/b/*');
  await page.addStyleTag({ content: '* { transition-duration: 0s !important; }' });

  const column = (name) => page.getByRole('region', { name, exact: true });
  const bar = (name) => column(name).locator('[data-column-accent-bar]');
  const composer = (name) => page.getByRole('textbox', { name: `Add card to ${name}`, exact: true });
  const sage = await color(bar('Went Well'), 'backgroundColor');
  const rose = await color(bar('To Improve'), 'backgroundColor');
  assert.notEqual(sage, rose);

  for (const [name, accent] of [['Went Well', sage], ['To Improve', rose]]) {
    const field = composer(name);
    await field.fill('A retrospective card');
    assert.equal(await color(field.locator('..'), 'outlineColor'), accent);
    const add = column(name).getByRole('button', { name: 'Add', exact: true });
    await column(name).locator('button:enabled').and(add).waitFor();
    assert.equal(await color(add, 'backgroundColor'), accent);
  }

  await page.getByRole('button', { name: 'Column options for To Improve' }).click();
  await page.getByRole('menuitemradio', { name: 'Accent Teal' }).click();
  await bar('To Improve').and(page.locator('.bg-col-teal')).waitFor();
  const teal = await color(bar('To Improve'), 'backgroundColor');
  assert.notEqual(teal, rose);
  await composer('To Improve').focus();
  assert.equal(await color(composer('To Improve').locator('..'), 'outlineColor'), teal);
  await composer('To Improve').press('Enter');
  await column('To Improve').getByRole('button', { name: 'Open Card details' }).click();
  const details = page.getByRole('dialog', { name: 'Card details' });
  const comment = details.getByRole('textbox', { name: 'Comment', exact: true });
  await comment.focus();
  assert.equal(await color(comment, 'outlineColor'), teal);
  await details.getByRole('button', { name: 'Close Card details' }).click();
  await details.waitFor({ state: 'hidden' });

  await page.setViewportSize({ width: 390, height: 844 });
  for (const [name, accent] of [['Went Well', sage], ['To Improve', teal], ['Went Well', sage]]) {
    await page.getByRole('tab', { name: new RegExp(name) }).click();
    const navigation = page.getByRole('navigation', { name: 'Board Columns' });
    const options = navigation.getByRole('button', { name: `Column options for ${name}`, exact: true });
    await options.click();
    const menu = page.getByRole('menu', { name: `Options for ${name}`, exact: true });
    await menu.waitFor();
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });

    const quickAdd = page.getByRole('textbox', { name: `Quick add card to ${name}`, exact: true });
    await quickAdd.focus();
    assert.equal(await color(quickAdd, 'outlineColor'), accent);
  }
});
