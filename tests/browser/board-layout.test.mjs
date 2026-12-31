import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const baseURL = process.env.RETROCKS_TEST_URL ?? 'http://127.0.0.1:3002';

function geometry(...locators) {
  return Promise.all(locators.map(async (locator) => {
    const box = await locator.boundingBox();
    assert.ok(box, 'Expected a visible layout box');
    const scrollY = await locator.evaluate(() => window.scrollY);
    return { y: box.y + scrollY, height: box.height };
  }));
}

async function assertAlignedRenameControls(input, save, cancel) {
  const [field, saveButton, cancelButton] = await geometry(input, save, cancel);
  assert.deepEqual(saveButton, field, 'Save aligns with the input');
  assert.deepEqual(cancelButton, field, 'Cancel aligns with the input');
}

async function settledViewportPosition(locator) {
  return locator.evaluate(async (element) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const { y, height } = element.getBoundingClientRect();
    return { y, height, scrollY: window.scrollY };
  });
}

async function clickInViewport(page, locator) {
  const box = await locator.boundingBox();
  assert.ok(box);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test('Board layout sizes Cards to their row, keeps zero-shift inline edits, and renders redacted skeletons', { timeout: 40_000 }, async (t) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(5000);

  const boardTitle = 'A retrospective with a deliberately long title that wraps across several lines';
  const longNote = 'Review deployment handoffs with the whole team.\n'.repeat(8).trim();
  await page.goto('/retro');
  const preview = page.locator('[data-preview-private="true"]');
  await preview.getByText('Private Mode', { exact: true }).waitFor();
  await preview.getByText('Cards stay hidden until the Facilitator reveals them.').waitFor();
  await page.getByRole('textbox', { name: 'Board title (optional)' }).fill(boardTitle);
  await page.getByRole('button', { name: 'Create board', exact: true }).click();
  await page.waitForURL('**/b/*');

  // Classic fallback toggle is retired; new Boards start in Private Mode and Share stays quiet/secondary in the Brand Row
  assert.equal(await page.getByRole('button', { name: /Switch to (Classic|Folio) board layout/ }).count(), 0);
  const privacy = page.locator('[data-board-privacy-toggle]');
  const shareButton = page.getByRole('button', { name: 'Share', exact: true });
  await privacy.filter({ hasText: 'Reveal All' }).waitFor();
  assert.equal(await page.locator('.board-private-status:visible').count(), 0);
  assert.equal(await shareButton.getAttribute('data-cta-emphasis'), 'secondary');
  assert.equal(await page.getByRole('banner').getByRole('button', { name: 'Share', exact: true }).count(), 1);
  assert.equal(await page.getByRole('banner').getByRole('button', { name: /^Action Items \d+ open$/ }).count(), 1);
  assert.equal(await page.getByRole('banner').getByRole('button', { name: 'More board actions' }).count(), 1);
  await page.setViewportSize({ width: 375, height: 812 });
  await privacy.click();
  await privacy.filter({ hasText: 'Private Mode' }).waitFor();
  assert.equal(await shareButton.getAttribute('data-cta-emphasis'), 'secondary');
  await page.setViewportSize({ width: 1280, height: 900 });
  await privacy.filter({ hasText: 'Private Mode' }).waitFor();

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

  // Page chrome, Column header, composer, and the gap above the Column accent bar share one row height.
  const rhythm = await page.evaluate(() => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
    const strip = rect('.board-session-strip-inner');
    const filter = rect('.board-filter-bar > div');
    const accent = rect('[data-column-accent-bar="true"]');
    const cap = rect('.board-column-cap-row');
    const composer = rect('.board-column-composer > div');
    return {
      strip: strip.height,
      filter: filter.height,
      cap: cap.height,
      composer: composer.height,
      gap: accent.top - filter.bottom,
    };
  });
  for (const [label, value] of Object.entries(rhythm)) {
    assert.ok(
      Math.abs(value - rhythm.strip) < 1,
      `${label} matches the shared row height (${value} vs ${rhythm.strip})`,
    );
  }

  const actionNote = 'Schedule the next handoff\nConfirm the owner\nReview the checklist\nShare the timeline\nFollow up next week';
  for (const [column, note] of [
    ['Went Well', 'Release went smoothly'],
    ['Went Well', longNote],
    ['To Improve', 'Write down the review process'],
    ['Action Items', actionNote],
  ]) {
    const composer = page.getByRole('textbox', { name: `Add card to ${column}`, exact: true });
    await composer.fill(note);
    await composer.press('Enter');
    await composer.and(page.locator(':placeholder-shown')).waitFor();
    await page.locator('[data-card-id]').filter({ hasText: note.split('\n')[0] }).first().waitFor();
  }

  // Each row grows to its tallest Card; later rows keep their own natural height.
  const card = (text) => page.locator('[data-card-id]').filter({ hasText: text });
  const shortCard = card('Release went smoothly');
  const longCard = card('Review deployment').first();
  const improveCard = card('Write down the review process');
  const actionCard = card('Schedule the next handoff');

  // Reactions and Action Item controls contribute to the shared row height.
  await improveCard.getByRole('button', { name: 'Add reaction', exact: true }).click();
  await page.getByRole('group', { name: 'Choose a reaction' }).locator('button').first().click();
  await improveCard.getByRole('button', { name: 'Reactions: 1 total' }).waitFor();

  const [shortSize, longSize, reactedSize, actionSize] = await geometry(shortCard, longCard, improveCard, actionCard);
  assert.ok(longSize.height > shortSize.height, 'A long first row does not enlarge the second row');
  assert.equal(longSize.height, reactedSize.height, 'Reacted Card matches its tallest row sibling');
  assert.equal(longSize.height, actionSize.height, 'Action Item matches its tallest row sibling');
  assert.equal(longSize.y, reactedSize.y, 'Top-row Cards across columns align horizontally');
  assert.equal(longSize.y, actionSize.y, 'Action Column top Card aligns horizontally');
  for (const item of [shortCard, longCard, improveCard, actionCard]) {
    const reading = await item.locator('.board-note-copy').evaluate((element) => ({
      height: element.clientHeight,
      contentHeight: element.scrollHeight,
      lineHeight: parseFloat(getComputedStyle(element).lineHeight),
      overflow: getComputedStyle(element).overflowY,
    }));
    assert.ok(reading.height >= reading.lineHeight * 5, 'Every Card reserves at least five text lines');
    assert.equal(reading.height, reading.contentHeight, 'Card text is fully visible without scrolling');
    assert.equal(reading.overflow, 'visible', 'Card text is not a nested scroll area');
  }

  await page.setViewportSize({ width: 768, height: 900 });
  const [wrappedLong, wrappedReacted] = await geometry(longCard, improveCard);
  assert.deepEqual(wrappedLong, wrappedReacted, 'Cards keep shared row heights in the two-column layout');
  await page.setViewportSize({ width: 1280, height: 900 });

  // Action Item inside dedicated Action Column omits the redundant per-card flag icon
  assert.equal(await actionCard.locator('[title="Action Item"]').count(), 0);

  // Double-clicking a Card into edit mode causes zero layout shift
  const beforeEdit = await geometry(shortCard, longCard);
  const noteCopy = shortCard.getByText('Release went smoothly');
  await noteCopy.dblclick();
  const cardEditor = page.getByRole('textbox', { name: 'Edit card text' });
  await cardEditor.waitFor();
  const [saveCard, cancelCard] = await Promise.all([
    shortCard.getByRole('button', { name: 'Save', exact: true }).boundingBox(),
    shortCard.getByRole('button', { name: 'Cancel', exact: true }).boundingBox(),
  ]);
  assert.ok(saveCard && cancelCard, 'Card edit actions are visible');
  assert.deepEqual(
    { y: saveCard.y, width: saveCard.width, height: saveCard.height },
    { y: cancelCard.y, width: cancelCard.width, height: cancelCard.height },
    'Card edit actions share a size and align in the footer',
  );
  assert.deepEqual(await geometry(shortCard, longCard), beforeEdit, 'Inline Card edit causes zero layout shift');
  await cardEditor.press('Escape');
  await cardEditor.waitFor({ state: 'hidden' });
  assert.deepEqual(await geometry(shortCard, longCard), beforeEdit, 'Closing inline Card edit restores exact geometry');

  // Board title inline edit stays zero-layout-shift on desktop and mobile
  const boardHeading = page.getByRole('heading', { name: boardTitle, exact: true });
  const filter = page.getByRole('region', { name: 'Search, filter, and sort Board' });
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.getByRole('button', { name: 'Rename Board', exact: true }).count(), 0);
    const titleRow = page.locator('.board-masthead-title');
    const before = await geometry(titleRow, filter, shortCard);
    await boardHeading.dblclick();
    const titleEditor = page.getByRole('textbox', { name: 'Board title', exact: true });
    await titleEditor.waitFor();
    await assertAlignedRenameControls(
      titleEditor,
      page.getByRole('button', { name: 'Save Board title', exact: true }),
      page.getByRole('button', { name: 'Cancel Board rename', exact: true }),
    );
    assert.deepEqual(await geometry(titleRow, filter, shortCard), before);
    await titleEditor.press('Escape');
    await boardHeading.waitFor();
    assert.deepEqual(await geometry(titleRow, filter, shortCard), before);
  }

  // Column inline title edits stay zero-layout-shift
  const columnName = page.getByRole('button', { name: 'Went Well', exact: true });
  const columnEditor = page.getByRole('textbox', { name: 'Column title', exact: true });
  const columnOptions = page.getByRole('button', { name: 'Column options for Went Well', exact: true });
  const cancelColumnRename = page.getByRole('button', { name: 'Cancel column rename', exact: true });
  for (const width of [390, 1280]) {
    const mobile = width < 640;
    await page.setViewportSize({ width, height: mobile ? 620 : 900 });
    const opener = mobile ? columnOptions : columnName;
    if (mobile) await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await opener.scrollIntoViewIfNeeded();
    for (const cancelWithButton of [false, true]) {
      const beforeCol = await settledViewportPosition(shortCard);
      if (mobile) {
        await clickInViewport(page, opener);
        await page.getByRole('menuitem', { name: 'Rename column', exact: true }).click();
      } else {
        await opener.click();
      }
      await columnEditor.and(page.locator(':focus')).waitFor();
      await assertAlignedRenameControls(
        columnEditor,
        page.getByRole('button', { name: 'Save column title', exact: true }),
        cancelColumnRename,
      );
      assert.deepEqual(await settledViewportPosition(shortCard), beforeCol, 'Opening Column rename preserves Card and viewport position');
      await columnEditor.fill('Discarded rename');
      if (cancelWithButton && mobile) await clickInViewport(page, cancelColumnRename);
      else if (cancelWithButton) await cancelColumnRename.click();
      else await columnEditor.press('Escape');
      await columnEditor.waitFor({ state: 'hidden' });
      await opener.and(page.locator(':focus')).waitFor();
      assert.deepEqual(await settledViewportPosition(shortCard), beforeCol, 'Cancelling Column rename preserves Card and viewport position');
    }
  }

  // Sticky Session Strip sticks at y = 0 on desktop and mobile with .board-column-tabs flush beneath it
  const sessionStrip = page.locator('[data-board-session-strip]');
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const desktopStripRect = await settledViewportPosition(sessionStrip);
  assert.ok(desktopStripRect.scrollY > 0, 'Desktop page scrolls down');
  assert.ok(Math.abs(desktopStripRect.y) <= 1, `Desktop Session Strip sticks at top (got y=${desktopStripRect.y})`);
  assert.equal(await sessionStrip.getAttribute('data-stuck'), '');

  await page.setViewportSize({ width: 375, height: 620 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const mobileStripRect = await settledViewportPosition(sessionStrip);
  const mobileTabsRect = await settledViewportPosition(page.locator('.board-column-tabs'));
  assert.ok(mobileStripRect.scrollY > 0, 'Mobile page scrolls down');
  assert.ok(Math.abs(mobileStripRect.y) <= 1, `Mobile Session Strip sticks at top (got y=${mobileStripRect.y})`);
  assert.ok(
    Math.abs(mobileTabsRect.y - (mobileStripRect.y + mobileStripRect.height)) <= 1.5,
    `Mobile column tabs sit flush below Session Strip (tabs.y=${mobileTabsRect.y}, stripBottom=${mobileStripRect.y + mobileStripRect.height})`,
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));

  // Private Mode gives I’m ready primary emphasis initially, shifts primary emphasis to Reveal All once ready, and renders redacted skeletons with uniform height
  await privacy.click();
  await privacy.filter({ hasText: 'Reveal All' }).waitFor();
  const readyButton = page.getByRole('button', { name: 'I’m ready', exact: true });
  assert.equal(await readyButton.getAttribute('data-cta-emphasis'), 'primary');
  assert.equal(await privacy.getAttribute('data-cta-emphasis'), 'secondary');
  assert.equal(await shareButton.getAttribute('data-cta-emphasis'), 'secondary');
  await readyButton.click();
  await page.getByRole('button', { name: 'I’m ready', pressed: true }).waitFor();
  assert.equal(await privacy.getAttribute('data-cta-emphasis'), 'primary');
  assert.equal(await readyButton.getAttribute('data-cta-emphasis'), 'secondary');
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

  await privacy.click();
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

  for (const title of ['Questions', 'Risks']) {
    await page.getByRole('button', { name: 'Add column', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'New column title' }).fill(title);
    await dialog.getByRole('button', { name: 'Add column', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
  }
  const [cardRow, reactedRow, actionRow] = await geometry(longCard, improveCard, actionCard);
  assert.deepEqual(cardRow, reactedRow, 'Horizontal scrolling Columns align a Card with its row');
  assert.deepEqual(cardRow, actionRow, 'Horizontal scrolling Columns align Action Items with their row');
});
