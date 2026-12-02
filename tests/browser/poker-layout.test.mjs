import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const baseURL = process.env.RETROCKS_TEST_URL ?? 'http://127.0.0.1:3002';

test('Poker Room documents render only the viewer’s own choice before reveal', { timeout: 40_000 }, async (t) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const facilitator = await browser.newPage({ baseURL });
  const participant = await browser.newPage({ baseURL });
  for (const page of [facilitator, participant]) page.setDefaultTimeout(5000);

  await facilitator.goto('/pointing-poker');
  await facilitator.getByRole('textbox', { name: 'Display Name' }).fill('Alex');
  await facilitator.getByRole('button', { name: 'Create Room', exact: true }).click();
  await facilitator.waitForURL('**/p/*');
  const roomUrl = facilitator.url();
  await participant.goto(roomUrl);
  await participant.getByRole('textbox', { name: 'Display Name' }).fill('Sam');
  await participant.getByRole('button', { name: 'Join Room', exact: true }).click();

  await facilitator.getByRole('textbox', { name: 'Story title', exact: true }).fill('Checkout');
  await facilitator.getByRole('button', { name: 'Publish', exact: true }).click();
  for (const [page, choice] of [[facilitator, '5'], [participant, '8']]) {
    await page.getByRole('radiogroup', { name: 'Cast your vote' }).getByRole('radio', { name: choice, exact: true }).click();
    await page.getByText(`Your vote is ${choice}.`, { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Clear vote' })
      .and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
  }

  for (const [page, ownChoice, otherChoice] of [[facilitator, '5', '8'], [participant, '8', '5']]) {
    const response = await page.request.get(roomUrl);
    assert.equal(response.status(), 200);
    const html = await response.text();
    assert.ok(html.includes(`Your vote is ${ownChoice}.`));
    assert.ok(!html.includes(`Your vote is ${otherChoice}.`));
    assert.doesNotMatch(html, /\bballots["']?\s*:/);
  }

  await facilitator.getByRole('button', { name: 'Reveal votes', exact: true }).click();
  for (const page of [facilitator, participant]) {
    const votes = page.getByRole('list', { name: 'Revealed votes' });
    await votes.getByText('5', { exact: true }).waitFor();
    await votes.getByText('8', { exact: true }).waitFor();
  }
});

test('Poker keeps the queue and ballot usable on a narrow screen', { timeout: 40_000 }, async (t) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 320, height: 800 },
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(5000);

  const button = (name) => page.getByRole('button', { name, exact: true });
  const noOverflow = async () => assert.equal(await page.evaluate(() => (
    document.documentElement.scrollWidth === document.documentElement.clientWidth
  )), true);

  const roomName = 'Planning the next release across all teams';
  await page.goto('/pointing-poker');
  await page.getByRole('textbox', { name: 'Display Name' }).fill('Alex');
  await page.getByRole('textbox', { name: /Room name/ }).fill(roomName);
  await button('Create Room').click();
  await page.waitForURL('**/p/*');

  const header = page.getByRole('banner');
  const roomTitle = header.getByRole('heading', { level: 1, name: roomName });
  await roomTitle.waitFor();
  assert.equal(await header.getByRole('link', { name: 'Retrocks home' }).getAttribute('href'), '/');
  assert.equal(await page.locator('.home-island').count(), 0);
  await header.getByRole('button', { name: 'Switch to dark theme' }).click();
  await header.getByRole('button', { name: 'Switch to light theme' }).click();

  const queue = page.getByRole('button', { name: /^Story queue/ });
  const stage = page.getByRole('region', { name: 'Active Story' });
  const title = page.getByRole('textbox', { name: 'Story title', exact: true });
  await queue.waitFor();
  await title.waitFor({ state: 'hidden' });
  await queue.press('Enter');
  assert.equal(await queue.getAttribute('aria-expanded'), 'true');

  const story = 'Estimate the effort to retry failed webhook deliveries reliably';
  await title.fill(story);
  await button('Publish').click();
  await stage.getByText(story, { exact: true }).waitFor();
  await queue.press('Enter');
  await title.waitFor({ state: 'hidden' });
  await noOverflow();

  const ballot = stage.getByRole('radiogroup', { name: 'Cast your vote' });
  const five = ballot.getByRole('radio', { name: '5', exact: true });
  await five.press('Space');
  await stage.getByText('Your vote is 5.', { exact: true }).waitFor();
  const reveal = button('Reveal votes');
  await five.and(page.locator('[data-checked]')).waitFor();
  await five.evaluate((element) => Promise.allSettled(
    element.getAnimations().map((animation) => animation.finished)
  ));
  assert.equal(await five.getAttribute('aria-checked'), 'true');
  assert.equal(
    await five.evaluate((element) => getComputedStyle(element).color),
    await reveal.evaluate((element) => getComputedStyle(element).color),
  );
  await reveal.click();
  await stage.getByRole('list', { name: 'Revealed votes' }).getByText('5', { exact: true }).waitFor();
  await stage.getByRole('radiogroup', { name: 'Accepted Estimate' }).getByRole('radio', { name: '5', exact: true }).click();
  await button('Confirm estimate').click();
  await stage.getByText('Estimate recorded', { exact: true }).waitFor();
  await noOverflow();

  await page.setViewportSize({ width: 1280, height: 900 });
  await title.waitFor();
  await queue.waitFor({ state: 'hidden' });
  await noOverflow();
  const stageTop = () => stage.evaluate((element) => (
    element.getBoundingClientRect().top + window.scrollY
  ));
  await page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  }));
  const beforeEdit = await stageTop();
  await roomTitle.dblclick();
  const editor = page.getByRole('textbox', { name: 'Room name', exact: true });
  await editor.waitFor();
  assert.equal(await stageTop(), beforeEdit);
  await editor.press('Escape');
  assert.equal(await roomTitle.evaluate((element) => element === document.activeElement), true);
});
