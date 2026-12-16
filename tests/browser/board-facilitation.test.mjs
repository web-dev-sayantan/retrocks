import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const baseURL = process.env.RETROCKS_TEST_URL ?? 'http://127.0.0.1:3002';

async function openBoard(t) {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const facilitator = await browser.newPage({ baseURL });
  facilitator.setDefaultTimeout(5000);
  await facilitator.goto('/retro');
  await facilitator.getByRole('button', { name: 'Create board', exact: true }).click();
  await facilitator.waitForURL('**/b/*');
  const participant = await browser.newPage({ baseURL });
  participant.setDefaultTimeout(5000);
  await participant.goto(facilitator.url());
  return { facilitator, participant };
}

test('Participants signal readiness anonymously and the Facilitator can reset it', { timeout: 30_000 }, async (t) => {
  const { facilitator, participant } = await openBoard(t);
  const ready = (page, pressed) => page.getByRole('button', { name: 'I’m ready', pressed });
  const readinessTrigger = (n) => facilitator.getByRole('button', { name: `${n} of 2 ready`, exact: true });
  const revealAll = facilitator.getByRole('button', { name: 'Reveal All', exact: true });

  await facilitator.locator('.board-presence-count[data-live]').waitFor();
  await participant.locator('.board-presence-count[data-live]').waitFor();
  await revealAll.waitFor();
  await readinessTrigger(0).waitFor();
  assert.equal(await ready(facilitator, false).getAttribute('data-cta-emphasis'), 'primary');
  assert.equal(await revealAll.getAttribute('data-cta-emphasis'), 'secondary');

  await ready(participant, false).press('Space');
  await ready(participant, true).waitFor();
  await readinessTrigger(1).waitFor();
  assert.equal(await participant.locator('[data-board-readiness-trigger]').count(), 0);
  assert.equal(await participant.getByText(/1 (of 2 )?ready/).count(), 0);

  // When both online users are ready, Reveal All takes primary emphasis without auto-revealing
  await ready(facilitator, false).click();
  await ready(facilitator, true).waitFor();
  await readinessTrigger(2).waitFor();
  assert.equal(await revealAll.getAttribute('data-cta-emphasis'), 'primary');
  assert.equal(await ready(facilitator, true).getAttribute('data-cta-emphasis'), 'secondary');

  await ready(facilitator, true).click();
  await ready(facilitator, false).waitFor();
  await readinessTrigger(1).waitFor();
  assert.equal(await revealAll.getAttribute('data-cta-emphasis'), 'secondary');

  await ready(participant, true).click();
  await ready(participant, false).waitFor();
  await readinessTrigger(0).waitFor();
  await ready(participant, false).click();
  await readinessTrigger(1).waitFor();
  await participant.reload();
  await ready(participant, true).waitFor();
  await readinessTrigger(1).waitFor();

  // Facilitator opens consolidated presence/readiness popover to Reset readiness
  await readinessTrigger(1).click();
  const popover = facilitator.getByRole('dialog', { name: 'Team readiness' });
  await popover.getByText('1 ready', { exact: true }).waitFor();
  await popover.getByRole('button', { name: 'Reset readiness' }).click();
  await ready(participant, false).waitFor();
  await readinessTrigger(0).waitFor();
  await popover.press('Escape');
  await popover.waitFor({ state: 'hidden' });

  await ready(participant, false).click();
  await readinessTrigger(1).waitFor();
  await revealAll.click();
  await participant.getByRole('button', { name: 'I’m ready' }).waitFor({ state: 'hidden' });
  await facilitator.getByRole('button', { name: 'Private Mode', exact: true }).click();
  await ready(participant, false).waitFor();
  await readinessTrigger(0).waitFor();
});

test('Board documents and recovery streams carry only the viewer’s Private Mode and Blind Voting view', { timeout: 35_000 }, async (t) => {
  const { facilitator, participant } = await openBoard(t);
  const facilitatorText = 'Keep the release checklist short';
  const participantText = 'Pair on the next rollout';
  const card = (page, text) => page.locator('[data-card-id]').filter({ hasText: text });
  const voting = (page, text) => card(page, text).getByRole('group', { name: 'Voting' });

  for (const [page, text] of [[facilitator, facilitatorText], [participant, participantText]]) {
    const composer = page.getByRole('textbox', { name: 'Add card to Went Well' });
    await composer.fill(text);
    await composer.press('Enter');
    await composer.and(page.locator(':placeholder-shown')).waitFor();
  }
  await facilitator.getByRole('button', { name: 'Reveal All', exact: true }).click();
  for (const page of [facilitator, participant]) {
    for (const text of [facilitatorText, participantText]) {
      await voting(page, text).getByRole('button', { name: 'Cast Vote' }).click();
      await voting(page, text).getByTitle(/1 yours$/).waitFor();
    }
  }
  // Leave the SSE connection open so a heartbeat can detect the missed updates.
  await participant.addInitScript(() => {
    const listen = EventSource.prototype.addEventListener;
    EventSource.prototype.addEventListener = function (type, listener, options) {
      if (type !== 'message') return listen.call(this, type, listener, options);
      listen.call(this, type, (event) => {
        if (window.skipBoardSnapshots && JSON.parse(event.data).type === 'board:snapshot') return;
        listener.call(this, event);
      }, options);
    };
  });
  await participant.clock.install();
  await participant.reload();
  await participant.locator('[data-live]').waitFor();
  await voting(participant, participantText).getByTitle('2 total Votes · 1 yours').waitFor();

  const devtools = await participant.context().newCDPSession(participant);
  const snapshots = [];
  await devtools.send('Network.enable');
  devtools.on('Network.eventSourceMessageReceived', ({ data }) => {
    const message = JSON.parse(data);
    if (message.type === 'board:snapshot' && message.connectionId) snapshots.push(message);
  });

  await participant.evaluate(() => { window.skipBoardSnapshots = true; });
  await facilitator.getByRole('button', { name: 'More board actions' }).click();
  await facilitator.getByRole('menuitem', { name: 'Board Settings' }).press('Enter');
  const settings = facilitator.getByRole('dialog', { name: 'Board Settings' });
  await settings.getByRole('checkbox', { name: 'Blind Voting' }).check();
  await settings.getByRole('button', { name: 'Save Settings' }).click();
  await settings.waitFor({ state: 'hidden' });
  await facilitator.getByRole('button', { name: 'Private Mode', exact: true }).click();
  await facilitator.getByRole('button', { name: 'Reveal All', exact: true }).waitFor();
  assert.equal(await card(participant, facilitatorText).count(), 1);

  await participant.evaluate(() => { window.skipBoardSnapshots = false; });
  await participant.clock.fastForward(30_000);
  await participant.getByRole('button', { name: 'I’m ready' }).waitFor();
  await voting(participant, participantText).getByText('1 yours', { exact: true }).waitFor();
  await card(participant, facilitatorText).waitFor({ state: 'hidden' });

  const recovered = snapshots.find(({ board }) => board.isBlurred && board.blindVoting);
  assert.ok(recovered, 'the Participant received a recovery snapshot with both privacy modes');
  assert.equal(recovered.board.isFacilitator, false);
  assert.equal(recovered.board.remainingVotes, 3);
  const cards = recovered.board.cards.map(({ content, isMine, redacted, votes, myVotes }) => ({
    content, isMine, redacted, votes, myVotes,
  }));
  assert.equal(cards.length, 2);
  assert.deepEqual(cards.find((card) => card.isMine), {
    content: participantText, isMine: true, redacted: false, votes: null, myVotes: 1,
  });
  assert.deepEqual(cards.find((card) => !card.isMine), {
    content: '', isMine: false, redacted: true, votes: null, myVotes: 0,
  });
  assert.ok(!JSON.stringify(recovered).includes(facilitatorText));

  for (const [page, ownText, privateText] of [
    [facilitator, facilitatorText, participantText],
    [participant, participantText, facilitatorText],
  ]) {
    const response = await page.request.get(page.url());
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['cache-control'], 'no-store');
    const html = await response.text();
    assert.ok(html.includes(ownText));
    assert.ok(html.includes('1 yours'));
    assert.ok(!html.includes(privateText), 'the SSR document never serializes the other viewer’s Card');
    assert.ok(!html.includes('total Votes'));
  }
});

test('an unavailable Board document cannot be cached', async () => {
  const response = await fetch(new URL('/b/missing-board-for-release-test', baseURL));
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(await response.text(), /Board not found or expired/);
});

test('Spotlight renders an Elevated Stage Overlay over the blurred Board with Prev/Next stepping, reactions, and comments', { timeout: 45_000 }, async (t) => {
  const { facilitator, participant } = await openBoard(t);
  await facilitator.setViewportSize({ width: 1280, height: 900 });
  await participant.setViewportSize({ width: 1280, height: 900 });
  const composer = facilitator.getByRole('textbox', { name: 'Add card to Went Well' });
  const card = (page, text) => page.locator('[data-card-id]').filter({ hasText: text });
  const stage = (page) => page.getByRole('dialog', { name: 'Spotlight', exact: true });
  const banner = (page) => page.getByRole('region', { name: 'Spotlight', exact: true });
  for (const note of ['Deployment worked', 'Unclear review ownership']) {
    await composer.fill(note);
    await composer.press('Enter');
    await card(facilitator, note).waitFor();
    await composer.and(facilitator.locator(':placeholder-shown')).waitFor();
  }

  await card(facilitator, 'Deployment worked').getByRole('button', { name: 'Card actions' }).click();
  await facilitator.getByRole('menu', { name: 'Card actions' }).waitFor();
  assert.equal(await facilitator.getByRole('menuitem', { name: 'Spotlight Card', exact: true }).count(), 0);
  await facilitator.keyboard.press('Escape');

  await facilitator.getByRole('button', { name: 'Reveal All', exact: true }).click();
  await facilitator.getByRole('button', { name: 'Private Mode', exact: true }).waitFor();

  await card(facilitator, 'Unclear review ownership').getByRole('button', { name: 'Card actions' }).click();
  await facilitator.getByRole('menuitem', { name: 'Spotlight Card', exact: true }).press('Enter');
  await stage(facilitator).getByText('Unclear review ownership').waitFor();
  await stage(participant).getByText('Unclear review ownership').waitFor();

  assert.equal(await stage(participant).getByRole('button', { name: 'End spotlight' }).count(), 0);
  assert.equal(await stage(participant).getByRole('button', { name: /Previous/i }).count(), 0);
  assert.equal(await stage(participant).getByRole('button', { name: /Next/i }).count(), 0);

  const visualState = await facilitator.evaluate(() => {
    const bg = document.querySelector('[data-board-background="true"]');
    const backdrop = document.querySelector('.board-spotlight-backdrop');
    const bgStyle = bg ? getComputedStyle(bg) : null;
    const backdropStyle = backdrop ? getComputedStyle(backdrop) : null;
    return {
      dimmed: bg?.getAttribute('data-spotlight-dimmed'),
      inert: bg?.hasAttribute('inert'),
      ariaHidden: bg?.getAttribute('aria-hidden'),
      filter: bgStyle?.filter ?? '',
      backdropImage: backdropStyle?.backgroundImage ?? '',
    };
  });
  assert.equal(visualState.dimmed, 'true');
  assert.equal(visualState.inert, true);
  assert.equal(visualState.ariaHidden, 'true');
  assert.match(visualState.filter, /blur\(/);
  assert.equal(visualState.backdropImage, 'none');

  const desktopBox = await stage(facilitator).boundingBox();
  assert.ok(desktopBox && desktopBox.width > 400 && desktopBox.width <= 700, 'desktop stage is centered card width');
  assert.ok(desktopBox.x > 100 && desktopBox.x + desktopBox.width < 1180, 'desktop stage sits centered inside viewport');
  assert.ok(desktopBox.y >= 0 && desktopBox.y + desktopBox.height <= 900, 'desktop stage fits within viewport height');

  await stage(facilitator).getByText('1 of 2').waitFor();
  assert.equal(await stage(facilitator).getByRole('button', { name: /Previous/i }).isDisabled(), true);
  await stage(facilitator).getByRole('button', { name: /Next/i }).click();
  await stage(facilitator).getByText('Deployment worked').waitFor();
  await stage(participant).getByText('Deployment worked').waitFor();
  await stage(facilitator).getByText('2 of 2').waitFor();
  assert.equal(await stage(facilitator).getByRole('button', { name: /Next/i }).isDisabled(), true);

  await facilitator.keyboard.press('ArrowLeft');
  await stage(facilitator).getByText('Unclear review ownership').waitFor();
  await stage(participant).getByText('Unclear review ownership').waitFor();

  await stage(participant).getByRole('button', { name: 'Add reaction' }).click();
  await stage(participant).getByRole('button', { name: '👍' }).click();
  await stage(facilitator).getByRole('button', { name: 'Reactions: 1 total' }).waitFor();

  const commentInput = stage(participant).getByLabel('Comment');
  await commentInput.fill('Let us assign a reviewer rotation');
  await commentInput.press('Enter');
  await stage(facilitator).getByText('Let us assign a reviewer rotation').waitFor();
  await stage(participant).getByText('Let us assign a reviewer rotation').waitFor();

  await participant.setViewportSize({ width: 375, height: 812 });
  const mobileBox = await stage(participant).boundingBox();
  assert.ok(mobileBox && mobileBox.width > 300 && mobileBox.width <= 375, 'mobile stage fits horizontally');
  assert.ok(mobileBox.x >= 0 && mobileBox.x + mobileBox.width <= 375, 'mobile stage has no horizontal overflow');
  assert.ok(mobileBox.y >= 0 && mobileBox.y + mobileBox.height <= 812, 'mobile stage fits vertically');
  await participant.setViewportSize({ width: 1280, height: 900 });

  await stage(participant).press('Escape');
  await stage(participant).waitFor({ state: 'hidden' });
  await banner(participant).getByRole('button', { name: 'Return to spotlight' }).waitFor();
  assert.equal(
    await card(participant, 'Unclear review ownership').getAttribute('data-spotlight-active'),
    'true',
  );
  const unblurred = await participant.evaluate(() => {
    const bg = document.querySelector('[data-board-background="true"]');
    return { dimmed: bg?.getAttribute('data-spotlight-dimmed'), inert: bg?.hasAttribute('inert') };
  });
  assert.equal(unblurred.dimmed, null);
  assert.equal(unblurred.inert, false);

  await stage(facilitator).getByRole('button', { name: 'Browse board' }).click();
  await card(facilitator, 'Deployment worked').getByRole('button', { name: 'Card actions' }).click();
  await facilitator.getByRole('menuitem', { name: 'Spotlight Card', exact: true }).press('Enter');
  await stage(facilitator).getByText('Deployment worked').waitFor();
  await banner(participant).getByRole('button', { name: 'Return to spotlight' }).click();
  await stage(participant).getByText('Deployment worked').waitFor();
  await participant.reload();
  await stage(participant).getByText('Deployment worked').waitFor();

  await stage(facilitator).getByRole('button', { name: 'End spotlight' }).click();
  await stage(participant).waitFor({ state: 'hidden' });
  await banner(participant).waitFor({ state: 'hidden' });

  await card(facilitator, 'Deployment worked').getByRole('button', { name: 'Card actions' }).click();
  await facilitator.getByRole('menuitem', { name: 'Spotlight Card', exact: true }).press('Enter');
  await stage(participant).getByText('Deployment worked').waitFor();
  await stage(facilitator).getByRole('button', { name: 'Browse board' }).click();
  await card(facilitator, 'Deployment worked').getByRole('button', { name: 'Card actions' }).click();
  await facilitator.getByRole('menuitem', { name: 'Delete Card' }).click();
  await facilitator.getByRole('alertdialog').getByRole('button', { name: 'Delete Card' }).click();
  await stage(participant).waitFor({ state: 'hidden' });
  await banner(participant).waitFor({ state: 'hidden' });
});

test('a peer can arrange revealed Cards within and across Columns for both viewers', { timeout: 35_000 }, async (t) => {
  const { facilitator, participant } = await openBoard(t);
  for (const [column, text] of [['Went Well', 'Alpha'], ['Went Well', 'Beta'], ['To Improve', 'Gamma'], ['To Improve', 'Delta']]) {
    const input = facilitator.getByRole('textbox', { name: 'Add card to ' + column });
    await input.fill(text);
    await input.press('Enter');
    await input.and(facilitator.locator(':placeholder-shown')).waitFor();
  }
  await facilitator.getByRole('button', { name: 'Reveal All', exact: true }).click();
  const card = text => participant.locator('article[data-card-id]').filter({ hasText: text });
  async function dragBefore(text, anchor) {
    await card(text).waitFor();
    const from = await card(text).boundingBox();
    const to = await card(anchor).boundingBox();
    await participant.mouse.move(from.x + 16, from.y + 16);
    await participant.mouse.down();
    await participant.mouse.move(to.x + 16, to.y + 8, { steps: 16 });
    await participant.mouse.up();
  }
  async function check(page, column, order) {
    const cards = page.getByRole('region', { name: column, exact: true }).locator('article[data-card-id]');
    for (const [index, text] of order.entries()) await cards.nth(index).filter({ hasText: text }).waitFor();
    assert.equal(await cards.count(), order.length);
  }
  await dragBefore('Alpha', 'Beta');
  await check(facilitator, 'Went Well', ['Alpha', 'Beta']);
  await dragBefore('Beta', 'Gamma');
  for (const page of [facilitator, participant]) await check(page, 'To Improve', ['Delta', 'Beta', 'Gamma']);
  await participant.reload();
  await check(participant, 'To Improve', ['Delta', 'Beta', 'Gamma']);
  await card('Beta').focus();
  for (const key of ['Space', 'ArrowUp', 'Enter']) await participant.keyboard.press(key);
  await check(facilitator, 'To Improve', ['Beta', 'Delta', 'Gamma']);
});
