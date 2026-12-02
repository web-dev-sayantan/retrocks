import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const baseURL = process.env.RETROCKS_TEST_URL ?? 'http://127.0.0.1:3002';

async function openPages(t) {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const owner = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  const peer = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  for (const page of [owner, peer]) page.setDefaultTimeout(5000);
  await peer.clock.install();
  return { owner, peer };
}

const button = (page, name) => page.getByRole('button', { name, exact: true });

async function shareLink(owner, dialogName) {
  await button(owner, 'Share').press('Enter');
  const dialog = owner.getByRole('dialog', { name: dialogName });
  await button(dialog, 'Show Co-Facilitator Link').press('Enter');
  const field = dialog.getByRole('textbox', { name: 'Co-Facilitator Link' });
  const link = await field.inputValue();
  assert.match(link, /#f=[\w-]{43}$/);
  await button(dialog, 'Close Share').press('Enter');
  return link;
}

async function interruptConnection(page, online) {
  await page.context().setOffline(true);
  await page.clock.fastForward(30_000);
  await online.waitFor({ state: 'hidden' });
  await page.context().setOffline(false);
  await online.waitFor();
}

test('a Board Co-Facilitator can use their claimed role after reconnecting', { timeout: 30_000 }, async (t) => {
  const { owner, peer } = await openPages(t);
  await owner.goto('/retro');
  const templates = button(owner, 'Change template');
  await templates.click();
  await templates.and(owner.locator('[aria-expanded="true"]')).waitFor();
  await button(owner, 'Create board').click();
  await owner.waitForURL('**/b/*');
  const link = await shareLink(owner, 'Share Board');

  await peer.goto(owner.url());
  const online = peer.locator('[data-live]');
  await online.waitFor();
  assert.equal(await button(peer, 'Private Mode').count(), 0);
  const reconnected = peer.waitForRequest((request) =>
    request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/live')
  );
  await peer.goto(link);
  await reconnected;
  await button(peer, 'Private Mode').waitFor();
  assert.equal(peer.url(), owner.url());

  await interruptConnection(peer, online);
  await button(peer, 'Private Mode').click();
  await button(owner, 'Reveal All').waitFor();
  await peer.reload();
  await button(peer, 'Reveal All').waitFor();
});

test('a joined Poker Co-Facilitator can publish after reconnecting', { timeout: 30_000 }, async (t) => {
  const { owner, peer } = await openPages(t);
  const displayName = (page) => page.getByRole('textbox', { name: 'Display Name' });
  await owner.goto('/pointing-poker');
  await displayName(owner).fill('Owner');
  await button(owner, 'Create Room').click();
  await owner.waitForURL('**/p/*');
  const link = await shareLink(owner, 'Share Room');

  await peer.goto(owner.url());
  await displayName(peer).fill('Co-Facilitator');
  await button(peer, 'Join Room').click();
  const online = peer.locator('.poker-online-pill[data-state="online"]');
  await online.waitFor();
  assert.equal(await button(peer, 'Publish').count(), 0);
  const reconnected = peer.waitForRequest((request) =>
    request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/live')
  );
  await peer.goto(link);
  await reconnected;
  await button(peer, 'Publish').waitFor();
  assert.equal(peer.url(), owner.url());

  await interruptConnection(peer, online);
  const title = 'Verify the Co-Facilitator can publish';
  await peer.getByRole('textbox', { name: 'Story title', exact: true }).fill(title);
  await button(peer, 'Publish').click();
  await owner.getByRole('region', { name: 'Active Story' }).getByText(title, { exact: true }).waitFor();
  await peer.reload();
  await button(peer, 'Close Room').waitFor();
});
