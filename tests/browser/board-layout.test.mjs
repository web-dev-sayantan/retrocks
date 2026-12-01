import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const baseURL = process.env.RETROCKS_TEST_URL ?? 'http://127.0.0.1:3002';

function geometry(...locators) {
  return Promise.all(locators.map(async (locator) => {
    const box = await locator.boundingBox();
    assert.ok(box, 'Expected a visible layout box');
    return { y: box.y, height: box.height };
  }));
}

test('Board layout keeps uniform Card heights, zero-shift inline edits, and card-mimicking redacted skeletons', { timeout: 40_000 }, async (t) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(5000);

  const boardTitle = 'A retrospective with a deliberately long title that wraps across several lines';
  const longNote = 'Review deployment handoffs with the whole team.\n'.repeat(8).trim();
  await page.goto('/retro');
  await page.getByRole('textbox', { name: 'Board title (optional)' }).fill(boardTitle);
  await page.getByRole('button', { name: 'Create board', exact: true }).click();
  await page.waitForURL('**/b/*');

  // Classic fallback toggle is retired; Share has primary accent emphasis and Action Items aligns cleanly
  assert.equal(await page.getByRole('button', { name: /Switch to (Classic|Folio) board layout/ }).count(), 0);
  const shareButton = page.getByRole('button', { name: 'Share', exact: true });
  assert.equal(await shareButton.getAttribute('data-cta-emphasis'), 'primary');

  // Online presence badge uses outlined Users icon + count with live status attribute
  const status = page.getByRole('group', { name: 'Board status' });
  await status.locator('.board-presence-count[data-live]').waitFor();

  const actionItemsBtn = page.getByRole('button', { name: /^Action Items \d+ open$/ });
  const markBounds = await actionItemsBtn.locator('.board-action-items-mark').evaluate((element) => {
    const [flag, count] = Array.from(element.children, (child) => child.getBoundingClientRect());
    return {
      gap: count.left - flag.right,
      centerDifference: Math.abs(flag.top + flag.height / 2 - count.top - count.height / 2),
    };
  });
  assert.ok(markBounds.gap > 0 && markBounds.centerDifference < 1, 'Action Items flag and count align horizontally');

  for (const [column, note] of [
    ['Went Well', longNote],
    ['Went Well', 'Release went smoothly'],
    ['To Improve', 'Write down the review process'],
    ['Action Items', 'Schedule the next handoff'],
  ]) {
    const composer = page.getByRole('textbox', { name: `Add card to ${column}`, exact: true });
    await composer.fill(note);
    await composer.press('Enter');
    await composer.and(page.locator(':placeholder-shown')).waitFor();
    await page.locator('[data-card-id]').filter({ hasText: note.split('\n')[0] }).first().waitFor();
  }

  // Cards share uniform heights across columns so horizontal hairlines align (short, long, action, and reacted)
  const card = (text) => page.locator('[data-card-id]').filter({ hasText: text });
  const shortCard = card('Release went smoothly');
  const longCard = card('Review deployment').first();
  const improveCard = card('Write down the review process');
  const actionCard = card('Schedule the next handoff');

  // Add a reaction to improveCard and verify its height still matches every other card
  await improveCard.getByRole('button', { name: 'Add reaction', exact: true }).click();
  await page.getByRole('group', { name: 'Choose a reaction' }).locator('button').first().click();
  await improveCard.locator('.board-note-reactions button[aria-pressed="true"]').waitFor();

  const [shortSize, longSize, reactedSize, actionSize] = await geometry(shortCard, longCard, improveCard, actionCard);
  assert.equal(shortSize.height, longSize.height, 'Short and long Cards share uniform height');
  assert.equal(shortSize.height, reactedSize.height, 'Reacted Card shares uniform height');
  assert.equal(shortSize.height, actionSize.height, 'Action Item Card shares uniform height');
  assert.equal(shortSize.y, reactedSize.y, 'Top-row Cards across columns align horizontally');
  assert.equal(shortSize.y, actionSize.y, 'Action Column top Card aligns horizontally');

  // Action Item inside dedicated Action Column omits the redundant per-card flag icon
  assert.equal(await actionCard.locator('[title="Action Item"]').count(), 0);

  // Double-clicking a Card into edit mode causes zero layout shift
  const beforeEdit = await geometry(shortCard, longCard);
  const noteCopy = shortCard.getByText('Release went smoothly');
  await noteCopy.dblclick();
  const cardEditor = page.getByRole('textbox', { name: 'Edit card text' });
  await cardEditor.waitFor();
  assert.deepEqual(await geometry(shortCard, longCard), beforeEdit, 'Inline Card edit causes zero layout shift');
  await cardEditor.press('Escape');
  await cardEditor.waitFor({ state: 'hidden' });
  assert.deepEqual(await geometry(shortCard, longCard), beforeEdit, 'Closing inline Card edit restores exact geometry');

  // Board title inline edit stays zero-layout-shift on desktop and mobile
  const boardHeading = page.getByRole('heading', { name: boardTitle, exact: true });
  const filter = page.getByRole('region', { name: 'Search, filter, and sort Board' });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.getByRole('button', { name: 'Rename Board', exact: true }).count(), 0);
    const before = await geometry(filter, shortCard);
    await boardHeading.dblclick();
    const titleEditor = page.getByRole('textbox', { name: 'Board title', exact: true });
    await titleEditor.waitFor();
    assert.deepEqual(await geometry(filter, shortCard), before);
    await titleEditor.press('Escape');
    await boardHeading.waitFor();
    assert.deepEqual(await geometry(filter, shortCard), before);
  }

  // Column & Card Group inline title edits stay zero-layout-shift
  await page.setViewportSize({ width: 1280, height: 900 });
  const columnName = page.getByRole('button', { name: 'Went Well', exact: true });
  const beforeCol = await geometry(shortCard);
  await columnName.click();
  const columnEditor = page.getByRole('textbox', { name: 'Column title', exact: true });
  await columnEditor.waitFor();
  assert.deepEqual(await geometry(shortCard), beforeCol);
  await columnEditor.press('Escape');
  await columnName.waitFor();

  await shortCard.getByRole('button', { name: 'Card actions' }).click();
  await page.getByRole('menuitem', { name: /Group with/ }).press('ArrowRight');
  await page.getByRole('menuitem', { name: /Review deployment/ }).click();
  const group = page.locator('[data-group-id]');
  await group.waitFor();
  const groupedPositions = await geometry(group, shortCard, longCard);
  await group.getByRole('button', { name: 'Rename Card Group', exact: true }).click();
  const groupEditor = group.getByRole('textbox', { name: 'Card Group title', exact: true });
  await groupEditor.waitFor();
  assert.deepEqual(await geometry(group, shortCard, longCard), groupedPositions);
  await groupEditor.press('Escape');

  // Private Mode swaps primary CTA emphasis to Reveal All and shows full card-mimicking redacted skeletons with uniform height
  const privacy = page.locator('[data-board-privacy-toggle]');
  await privacy.click();
  await page.getByRole('button', { name: 'Reveal All', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Reveal All', exact: true }).getAttribute('data-cta-emphasis'), 'primary');
  assert.equal(await shareButton.getAttribute('data-cta-emphasis'), 'secondary');

  const participantContext = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  try {
    const participantPage = await participantContext.newPage();
    participantPage.setDefaultTimeout(5000);
    await participantPage.goto(page.url());
    const redactedCard = participantPage.locator('[data-card-id][data-private-mode]').first();
    await redactedCard.waitFor();
    assert.ok(await redactedCard.locator('.board-redacted-lines > span').count() >= 2, 'Redacted skeleton renders multiple text lines');
    assert.equal(await redactedCard.locator('.board-redacted-tools').count(), 1, 'Redacted skeleton mirrors card footer controls');
    const [redactedSize] = await geometry(redactedCard);
    assert.equal(redactedSize.height, shortSize.height, 'Redacted skeleton matches standard Card height');
  } finally {
    await participantContext.close();
  }

  await page.getByRole('button', { name: 'Reveal All', exact: true }).click();
  await page.getByRole('button', { name: 'Private Mode', exact: true }).waitFor();

  // Filter summary and Clear filters return focus to searchbox
  const search = page.getByRole('searchbox');
  const clear = page.getByRole('button', { name: 'Clear filters', exact: true });
  await search.fill('review process');
  await filter.getByText(/1 of 4 cards/).waitFor();
  await clear.press('Enter');
  await clear.waitFor({ state: 'hidden' });
  assert.equal(await search.inputValue(), '');
  assert.ok(await search.evaluate((input) => document.activeElement === input));
});
