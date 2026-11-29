import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';

const baseURL = process.env.RETROCKS_TEST_URL ?? 'http://127.0.0.1:3002';
let browser;

before(async () => {
  browser = await chromium.launch({ channel: 'chrome' });
});

after(async () => browser?.close());

async function withPage(t, run) {
  const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 800 } });
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  await run(page, (name) => page.getByRole('button', { name, exact: true }));
}

async function rejectNextMutation(page, action) {
  await page.route(`**/_server/data/${action}-*`, (route) => route.abort(), { times: 1 });
}

test('Card Details handles failure and remains usable after confirming deletion', { timeout: 30_000 }, (t) =>
  withPage(t, async (page, button) => {
    await page.goto('/retro');
    await button('Create board').click();
    await page.waitForURL('**/b/*');
    const card = page.getByRole('textbox', { name: 'Add card to Went Well' });
    await card.fill('Confirmation test Card');
    await card.press('Enter');
    await button('Open Card details').click();
    const drawer = page.getByRole('dialog', { name: 'Card details' });
    const composer = drawer.getByRole('textbox', { name: 'Comment', exact: true });
    const comment = drawer.getByText('Comment to delete', { exact: true });
    await composer.fill('Comment to delete');
    await button('Post comment').click();
    await comment.waitFor();

    await button('Delete').click();
    await rejectNextMutation(page, 'dispatchBoardCommand');
    await button('Delete comment').click();
    await drawer.getByRole('alert').filter({ hasText: 'Could not delete comment' }).waitFor();
    await comment.waitFor();
    await page.getByRole('alertdialog').waitFor({ state: 'hidden' });
    await button('Delete').and(page.locator(':focus')).waitFor();

    await button('Delete').click();
    await button('Delete comment').click();
    await comment.waitFor({ state: 'detached' });
    await page.getByRole('alertdialog').waitFor({ state: 'hidden' });
    const close = button('Close Card details');
    assert.equal(await close.evaluate((element) => element === document.activeElement), true);
    await page.keyboard.press('Enter');
    await drawer.waitFor({ state: 'hidden' });
    await button('Open Card details').click();
    await drawer.waitFor();
    assert.equal(await comment.count(), 0);
  }),
);

test('publishing over a revealed round handles failure and then activates the new Story', { timeout: 30_000 }, (t) =>
  withPage(t, async (page, button) => {
    await page.goto('/pointing-poker');
    await page.getByRole('textbox', { name: 'Display Name' }).fill('Confirmation test Facilitator');
    await button('Create Room').click();
    await page.waitForURL('**/p/*');
    const title = page.getByRole('textbox', { name: 'Story title' });
    const active = page.getByRole('region', { name: 'Active Story' });
    await title.fill('First Story');
    await button('Publish').click();
    await active.getByText('First Story', { exact: true }).waitFor();
    await page.getByRole('radio', { name: '5', exact: true }).click();
    await button('Reveal votes').click();
    await button('Confirm estimate').waitFor();

    await title.fill('Replacement Story');
    await button('Publish').click();
    await rejectNextMutation(page, 'changePokerRoom');
    await button('Lock previous & make active').click();
    await page.getByRole('alert').filter({ hasText: /could not/i }).waitFor();
    await active.getByText('First Story', { exact: true }).waitFor();
    assert.equal(await title.inputValue(), 'Replacement Story');
    await page.getByRole('alertdialog').waitFor({ state: 'hidden' });
    await button('Publish').and(page.locator(':focus')).waitFor();

    await button('Publish').click();
    await button('Lock previous & make active').click();
    await active.getByText('Replacement Story', { exact: true }).waitFor();
    await page.getByRole('alertdialog').waitFor({ state: 'hidden' });
    assert.equal(await button('Publish').evaluate((element) => element === document.activeElement), true);
    await page.getByRole('radio', { name: '3', exact: true }).click();
    await button('Reveal votes').click();
    await button('Confirm estimate').waitFor();
  }),
);
