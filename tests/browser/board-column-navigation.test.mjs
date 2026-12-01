import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const baseURL = process.env.RETROCKS_TEST_URL ?? 'http://127.0.0.1:3002';

test('mobile Column navigation keeps tabs, panels, options and quick-add in sync', { timeout: 40_000 }, async (t) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);

  await page.goto('/retro');
  await page.getByRole('button', { name: 'Create board', exact: true }).tap();
  await page.waitForURL('**/b/*');

  const navigation = page.getByRole('navigation', { name: 'Board Columns' });
  const tab = (title) => navigation.getByRole('tab').filter({ hasText: title });
  const options = (title) => navigation.getByRole('button', { name: `Column options for ${title}`, exact: true });

  async function assertSelected(title) {
    const selected = tab(title).and(navigation.getByRole('tab', { selected: true }));
    await selected.waitFor();
    assert.equal(await selected.getAttribute('tabindex'), '0');
    const panel = page.getByRole('tabpanel');
    assert.equal(await panel.getAttribute('id'), await selected.getAttribute('aria-controls'));
    await options(title).waitFor();
    await page.getByRole('textbox', { name: `Quick add card to ${title}`, exact: true }).waitFor();
  }

  async function assertTabInRail(title) {
    await page.waitForFunction((title) => {
      const selected = document.querySelector(`[role="tab"][aria-selected="true"][title="${title}"]`);
      const viewport = selected?.closest('[data-slot="scroll-area-viewport"]');
      if (!selected || !viewport || viewport.scrollWidth <= viewport.clientWidth) return false;
      const rail = viewport.getBoundingClientRect();
      const item = selected.getBoundingClientRect();
      return item.left >= rail.left - 1 && item.right <= rail.right + 1;
    }, title);
  }

  await assertSelected('Went Well');
  await tab('To Improve').tap();
  await assertSelected('To Improve');
  await tab('Went Well').tap();
  await assertSelected('Went Well');

  await page.setViewportSize({ width: 1280, height: 844 });
  const longTitle = 'Release coordination and follow-up for the next sprint';
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a Column' });
  await dialog.getByRole('textbox', { name: 'New column title' }).fill(longTitle);
  await dialog.getByRole('button', { name: 'Add column', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('region', { name: longTitle, exact: true }).waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  await assertSelected(longTitle);
  await assertTabInRail(longTitle);
  await page.setViewportSize({ width: 320, height: 844 });
  await assertTabInRail(longTitle);
  await page.setViewportSize({ width: 390, height: 844 });

  await options(longTitle).tap();
  const menu = page.getByRole('menu', { name: `Options for ${longTitle}` });
  await menu.waitFor();
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  await tab(longTitle).focus();
  await page.keyboard.press('Home');
  await assertSelected('Went Well');
  await tab('Went Well').and(page.locator(':focus')).waitFor();
  await page.keyboard.press('ArrowRight');
  await assertSelected('To Improve');
  await tab('To Improve').and(page.locator(':focus')).waitFor();
  await page.keyboard.press('Tab');
  await options('To Improve').and(page.locator(':focus')).waitFor();

  const panel = page.getByRole('tabpanel');
  await panel.scrollIntoViewIfNeeded();
  const bounds = await panel.boundingBox();
  assert.ok(bounds);
  const y = Math.round(bounds.y + bounds.height / 2);
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 290, y }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 90, y }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await assertSelected('Action Items');

  const participant = await browser.newPage({ viewport: { width: 390, height: 844 } });
  participant.setDefaultTimeout(5000);
  await participant.goto(page.url());
  const firstTab = participant.getByRole('tab', { name: /Went Well/ });
  await firstTab.focus();
  await participant.keyboard.press('ArrowRight');
  const selected = participant.getByRole('tab', { name: /To Improve/, selected: true });
  await selected.and(participant.locator(':focus')).waitFor();
  await participant.keyboard.press('Tab');
  const participantPanel = participant.getByRole('tabpanel', { name: /To Improve/ });
  await participantPanel.and(participant.locator(':focus')).waitFor();
  assert.equal(await participantPanel.getAttribute('id'), await selected.getAttribute('aria-controls'));
});
