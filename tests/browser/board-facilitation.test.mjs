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
  const ready = (pressed) => participant.getByRole('button', { name: 'I’m ready', pressed });
  const count = (n) => facilitator.getByRole('status').getByText(`${n} ready`, { exact: true });

  await facilitator.getByRole('button', { name: 'Private Mode', exact: true }).click();
  await ready(false).press('Space');
  await ready(true).waitFor();
  await count(1).waitFor();
  assert.equal(await participant.getByText('1 ready', { exact: true }).count(), 0);

  await ready(true).click();
  await ready(false).waitFor();
  await count(0).waitFor();
  await ready(false).click();
  await count(1).waitFor();
  await participant.reload();
  await ready(true).waitFor();
  await count(1).waitFor();

  await facilitator.getByRole('button', { name: 'Reset readiness' }).click();
  await ready(false).waitFor();
  await count(0).waitFor();

  await ready(false).click();
  await count(1).waitFor();
  await facilitator.getByRole('button', { name: 'Reveal All', exact: true }).click();
  await ready(true).waitFor({ state: 'hidden' });
  await facilitator.getByRole('button', { name: 'Private Mode', exact: true }).click();
  await ready(false).waitFor();
});

test('Spotlight follows the shared topic while Participants can browse locally', { timeout: 35_000 }, async (t) => {
  const { facilitator, participant } = await openBoard(t);
  const composer = facilitator.getByRole('textbox', { name: 'Add card to Went Well' });
  const card = (text) => facilitator.locator('[data-card-id]').filter({ hasText: text });
  const stage = (page) => page.getByRole('region', { name: 'Spotlight', exact: true });
  for (const note of ['Deployment worked', 'Slow reviews', 'Unclear review ownership']) {
    await composer.fill(note);
    await composer.press('Enter');
    await card(note).waitFor();
    await composer.and(facilitator.locator(':placeholder-shown')).waitFor();
  }

  await card('Unclear review ownership').getByRole('button', { name: 'Card actions' }).click();
  await facilitator.getByRole('menuitem', { name: 'Group with…' }).press('ArrowRight');
  await facilitator.getByRole('menuitem', { name: 'Slow reviews', exact: true }).click();
  await facilitator.getByRole('button', { name: 'Spotlight Card Group' }).waitFor();
  await card('Deployment worked').getByRole('button', { name: 'Card actions' }).click();
  await facilitator.getByRole('menuitem', { name: 'Spotlight Card', exact: true }).press('Enter');
  await stage(participant).getByText('Deployment worked').waitFor();
  assert.equal(await stage(participant).getByRole('button', { name: 'End spotlight' }).count(), 0);

  await stage(participant).getByRole('button', { name: 'Browse board' }).click();
  await participant.getByRole('heading', { name: 'Went Well', exact: true }).waitFor();
  await stage(facilitator).getByRole('button', { name: 'Browse board' }).click();
  await facilitator.getByRole('button', { name: 'Spotlight Card Group' }).click();
  await stage(facilitator).getByText('Unclear review ownership').waitFor();
  await stage(participant).getByRole('button', { name: 'Return to spotlight' }).click();
  await stage(participant).getByRole('listitem').filter({ hasText: 'Slow reviews' }).waitFor();
  await stage(participant).getByRole('listitem').filter({ hasText: 'Unclear review ownership' }).waitFor();
  await participant.reload();
  await stage(participant).getByRole('listitem').filter({ hasText: 'Slow reviews' }).waitFor();

  await stage(facilitator).getByRole('button', { name: 'End spotlight' }).click();
  await stage(participant).waitFor({ state: 'hidden' });
  await facilitator.getByRole('button', { name: 'Spotlight Card Group' }).click();
  await stage(participant).getByText('Unclear review ownership').waitFor();
  await stage(facilitator).getByRole('button', { name: 'Browse board' }).click();
  await facilitator.getByRole('button', { name: 'Dissolve Card Group' }).click();
  await stage(participant).waitFor({ state: 'hidden' });
});
