import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const baseURL = process.env.RETROCKS_TEST_URL ?? 'http://127.0.0.1:3002';

test('a Participant sees the closed summary then rejoins a reopened Poker Room', { timeout: 40_000 }, async (t) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const facilitator = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  const participant = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  for (const page of [facilitator, participant]) page.setDefaultTimeout(5000);
  await participant.clock.install();

  const roomName = 'Release Planning';
  const story = 'Verify the release candidate';
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const displayName = (page) => page.getByRole('textbox', { name: 'Display Name' });
  const focused = (locator) => locator.evaluate((element) => element === document.activeElement);

  await facilitator.goto('/pointing-poker');
  await displayName(facilitator).fill('Facilitator Alex');
  await facilitator.getByRole('textbox', { name: /Room name/ }).fill(roomName);
  await button(facilitator, 'Create Room').click();
  await facilitator.waitForURL('**/p/*');
  await participant.goto(facilitator.url());
  await displayName(participant).fill('Participant Casey');
  await button(participant, 'Join Room').click();
  await participant.getByText('2 online', { exact: true }).waitFor({ state: 'attached' });

  await facilitator.getByRole('textbox', { name: 'Story title', exact: true }).fill(story);
  await button(facilitator, 'Publish').click();
  const stage = facilitator.getByRole('region', { name: 'Active Story' });
  await stage.getByRole('radiogroup', { name: 'Cast your vote' }).getByRole('radio', { name: '5', exact: true }).click();
  await stage.getByText('Your vote is 5.', { exact: true }).waitFor();
  await button(facilitator, 'Reveal votes').click();
  await stage.getByRole('radiogroup', { name: 'Accepted Estimate' }).getByRole('radio', { name: '5', exact: true }).click();
  await button(facilitator, 'Confirm estimate').click();
  await stage.getByText('Estimate recorded', { exact: true }).waitFor();

  await button(facilitator, 'Close Room').click();
  const confirmation = facilitator.getByRole('alertdialog', { name: 'Close Room?' });
  await confirmation.getByRole('button', { name: 'Close Room', exact: true }).click();
  await participant.getByText('Closed', { exact: true }).waitFor();
  const summaryHeading = participant.getByRole('heading', { level: 1, name: roomName });
  assert.equal(await focused(summaryHeading), true);
  const summaryStory = participant.getByRole('listitem').filter({ hasText: story });
  assert.equal(await summaryStory.getByText('5', { exact: true }).isVisible(), true);
  assert.equal(await participant.getByText(/Participant Casey|Facilitator Alex/).count(), 0);
  assert.equal(await button(participant, 'Reopen Room').count(), 0);

  await button(facilitator, 'Reopen Room').click();
  await displayName(facilitator).waitFor();
  await participant.clock.fastForward(30_000);
  const joinHeading = participant.getByRole('heading', { level: 1, name: `Join ${roomName}` });
  await joinHeading.waitFor();
  assert.equal(await focused(joinHeading), true);
  assert.equal(await displayName(participant).inputValue(), '');
  await displayName(participant).fill('Casey returns');
  await button(participant, 'Join Room').click();
  await participant.getByText(story, { exact: true }).waitFor();
  assert.equal(await participant.getByText('Locked', { exact: true }).count(), 1);
  assert.equal(await participant.getByText('Participant Casey', { exact: true }).count(), 0);
});
