import { cleanup, fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library';
import { createAgent } from '@ui-sdk/solid/agent';
import { createSignal, flush, untrack } from 'solid-js';
import { afterEach, expect, test, vi } from 'vitest';

import { createPokerRoomController } from '../../lib/poker-controller';
import { FIBONACCI_DECK, type PokerResult, type PokerRoomChange, type PokerLiveRoomView, type PokerStory, type PokerStoryCommand } from '../../lib/poker-types';
import BoardConfirmDialog from '../BoardConfirmDialog';
import PokerStoryQueue from './PokerStoryQueue';
import PokerWorkspace from './PokerWorkspace';

function PokerSessionWorkspace(props: {
  room: PokerLiveRoomView;
  change: (command: PokerRoomChange) => Promise<PokerResult>;
  online?: string[];
  includeDialog?: boolean;
}) {
  const session = createPokerRoomController({
    room: () => props.room,
    changeRoom: (_id, command) => props.change(command),
    liveTransport: { connect: () => ({ ping() {}, close() {} }) },
  });
  return (
    <>
      <PokerWorkspace
        room={session.roomState().room as PokerLiveRoomView}
        online={props.online ?? []}
        status="live"
        busy={session.busy()}
        error={session.error()}
        onUnavailable={session.markUnavailable}
        onChange={session.changeRoom}
        onClearError={session.clearError}
      />
      {props.includeDialog !== false ? <BoardConfirmDialog /> : null}
    </>
  );
}

let approve = false;
const allow = vi.fn((step: { confirm?: string }) => !step.confirm || approve);
const agent = createAgent({ allow });
afterEach(() => {
  cleanup();
  allow.mockClear();
  approve = false;
});

function pressCloseRoomConfirmation(label: string) {
  const dialog = agent.snapshot().find((entry) =>
    entry.component === 'alert-dialog' && entry.open && entry.label === 'Close Room?');
  if (!dialog) throw new Error('Expected the open Close Room confirmation in the agent snapshot.');
  return agent.act({ steps: [{ ref: dialog.ref, action: 'press', args: [label] }] });
}

test('a Facilitator can add and move a Story by named controls while keeping its row and focus', async () => {
  const first = { id: 'first', title: 'Save checkout', status: 'pending' } satisfies PokerStory;
  const second = { id: 'second', title: 'Pay with gift card', status: 'pending' } satisfies PokerStory;
  const [stories, setStories] = createSignal([first]);
  const room: PokerLiveRoomView = {
    closed: false, id: 'room', name: 'Poker Room', version: 1, viewer: null, participants: [], stories: [], activeStoryId: null,
    deck: FIBONACCI_DECK, deckType: 'fibonacci', round: null,
  };

  async function change(command: PokerStoryCommand): Promise<PokerResult> {
    let next = stories();
    if (command.type === 'add-story' && command.title === second.title) next = [first, second];
    if (command.type === 'move-story' && command.storyId === second.id && command.targetId === first.id
      && command.placement === 'before') next = [{ ...second }, { ...first }];
    setStories(next);
    return { ok: true, room: { ...room, stories: next } };
  }
  render(() => <PokerStoryQueue stories={stories()} activeStoryId={null} deck={FIBONACCI_DECK} canManage onChange={change} />);

  const controls = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== 'more');
  expect(controls.every((entry) => Boolean(entry.label))).toBe(true);

  const added = await agent.act({ steps: [
    { ref: 'Story title', action: 'setValue', args: [second.title] },
    { ref: 'Queue', action: 'press' },
  ] });
  expect(added.ok, added.error?.message).toBe(true);
  await screen.findByText(second.title);

  const queue = screen.getByRole('list', { name: 'Story queue' });
  const row = within(queue).getAllByRole('listitem')[1];
  const moveUp = within(row).getByRole('button', { name: 'Move Pay with gift card up' });
  moveUp.focus();
  fireEvent.click(moveUp);

  await waitFor(() => expect(within(queue).getAllByRole('listitem')[0]).toBe(row));
  expect(moveUp).toHaveFocus();
  await waitFor(() => expect(screen.getByRole('status'))
    .toHaveTextContent('Pay with gift card moved to position 1 of 2.'));
});

test('a Participant can read Story statuses and the active Story without queue controls', () => {
  const pending = { id: 'pending', title: 'Restore cart', status: 'pending' } as const;
  const room: PokerLiveRoomView = {
    closed: false, id: 'room', name: 'Poker Room',
    version: 2,
    viewer: { id: 'sam', displayName: 'Sam', isFacilitator: false },
    participants: [],
    activeStoryId: pending.id,
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: null,
    stories: [
      pending,
      { id: 'estimated', title: 'Update billing', status: 'estimated', acceptedEstimate: '5' },
      { id: 'skipped', title: 'Send receipt', status: 'skipped' },
    ],
  };
  render(() => (
    <PokerWorkspace room={room} online={[]} status="live" onUnavailable={vi.fn()} onChange={() => {
      throw new Error('A Participant should have no Story mutation controls.');
    }} />
  ));

  const active = screen.getByRole('region', { name: 'Active Story' });
  expect(within(active).getByText('Restore cart')).toBeVisible();
  const queue = screen.getByRole('list', { name: 'Story queue' });
  const items = within(queue).getAllByRole('listitem');
  expect(items.map((item) => item.textContent)).toEqual([
    'Restore cartPending',
    'Update billingEstimated · 5',
    'Send receiptSkipped',
  ]);
  expect(items[0]).toHaveAttribute('aria-current', 'true');
  expect(within(screen.getByRole('region', { name: 'Story queue' })).queryByRole('button')).toBeNull();
});

test('A Facilitator can cancel a Story switch and confirmation stays tied to the reviewed empty round', async () => {
  const current = { id: 'checkout', title: 'Save checkout', status: 'pending' } as const;
  const target = { id: 'receipt', title: 'Send receipt', status: 'pending' } as const;
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false, id: 'room', name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    stories: [current, target],
    activeStoryId: current.id,
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: { id: 'checkout-round', phase: 'open', submittedParticipantIds: [], ownChoice: null },
  });
  const change = vi.fn(async (): Promise<PokerResult> => ({
    ok: false, code: 'ROUND_CHANGED', message: 'The Voting Round has changed. Check the active Story and try again.',
  }));
  render(() => <PokerSessionWorkspace room={room()} change={change} />);

  const select = screen.getByRole('button', { name: 'Select Send receipt' });
  fireEvent.click(select);
  const dialog = await screen.findByRole('alertdialog', { name: 'Switch Stories?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Stay with this Story' }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  expect(change).not.toHaveBeenCalled();

  await waitFor(() => expect(select).not.toHaveAttribute('aria-disabled', 'true'));
  fireEvent.click(select);
  const reopened = await screen.findByRole('alertdialog', { name: 'Switch Stories?' });
  setRoom((current) => ({
    ...current, version: 2,
    round: { id: 'replacement-round', phase: 'open', submittedParticipantIds: [], ownChoice: null },
  }));
  flush();
  fireEvent.click(within(reopened).getByRole('button', { name: 'Switch Story' }));
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'select-story', storyId: target.id, discardRoundId: 'checkout-round',
  }));
  expect(await screen.findByText('The Voting Round has changed. Check the active Story and try again.')).toBeVisible();
});

test('a Facilitator chooses an Accepted Estimate explicitly, then corrects it from the Story queue', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const current = { id: 'checkout', title: 'Save checkout', status: 'pending' } as const;
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false, id: 'room', name: 'Poker Room', version: 1, viewer: facilitator, participants: [facilitator], stories: [current],
    activeStoryId: current.id, deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: { id: 'round', phase: 'revealed', ballots: [{ participantId: 'alex', displayName: 'Alex', choice: '5' }] },
  });
  const change = vi.fn(async (command: PokerRoomChange): Promise<PokerResult> => {
    const r = untrack(room);
    if (command.type === 'confirm-estimate' && r.round?.phase === 'revealed') {
      const next: PokerLiveRoomView = {
        ...r, version: 2, round: { ...r.round, phase: 'accepted' },
        stories: [{ ...current, status: 'estimated', acceptedEstimate: command.choice }],
      };
      setRoom(next);
      return { ok: true, room: next };
    }
    if (command.type === 'correct-estimate') {
      const next: PokerLiveRoomView = {
        ...r, version: 3,
        stories: [{ ...r.stories[0], acceptedEstimate: command.choice }],
      };
      setRoom(next);
      return { ok: true, room: next };
    }
    throw new Error('Unexpected Room command.');
  });

  render(() => <PokerWorkspace room={room()} online={[]} status="live" onUnavailable={vi.fn()} onChange={change} />);
  const active = screen.getByRole('region', { name: 'Active Story' });
  const estimate = within(active).getByRole('radiogroup', { name: 'Accepted Estimate' });
  expect(within(estimate).queryByRole('radio', { checked: true })).toBeNull();
  expect(agent.snapshot().filter((entry) => !entry.offPage && entry.component !== 'more').every((entry) => entry.label)).toBe(true);
  const confirm = within(active).getByRole('button', { name: 'Confirm estimate' });
  fireEvent.click(confirm);
  expect(change).not.toHaveBeenCalled();

  const zero = within(estimate).getByRole('radio', { name: '0' });
  zero.focus();
  fireEvent.keyDown(zero, { key: 'ArrowRight' });
  await waitFor(() => expect(within(estimate).getByRole('radio', { name: '1' })).toHaveAttribute('aria-checked', 'true'));
  expect(change).not.toHaveBeenCalled();
  const confirmed = await agent.act({ steps: [
    { ref: 'Accepted Estimate', action: 'setValue', args: ['2'] },
    { ref: 'Confirm estimate', action: 'press' },
  ] });
  expect(confirmed.ok, confirmed.error?.message).toBe(true);
  await waitFor(() => expect(change).toHaveBeenLastCalledWith({ type: 'confirm-estimate', roundId: 'round', choice: '2' }));

  const edit = await agent.act({ steps: [{ ref: 'Edit estimate for Save checkout', action: 'press' }] });
  expect(edit.ok, edit.error?.message).toBe(true);
  const correcting = await screen.findByRole('radiogroup', { name: 'Correct Accepted Estimate' });
  expect(within(correcting).getByRole('radio', { name: '2' })).toHaveFocus();
  const saved = await agent.act({ steps: [
    { ref: 'Correct Accepted Estimate', action: 'setValue', args: ['0'] },
    { ref: 'Save estimate', action: 'press' },
  ] });
  expect(saved.ok, saved.error?.message).toBe(true);
  await waitFor(() => expect(change).toHaveBeenLastCalledWith({
    type: 'correct-estimate', storyId: current.id, expectedEstimate: '2', choice: '0',
  }));
  await waitFor(() => expect(within(screen.getByRole('list', { name: 'Story queue' })).getByRole('listitem'))
    .toHaveTextContent('Save checkoutEstimated · 0'));
  expect(screen.getByRole('button', { name: 'Edit estimate for Save checkout' })).toHaveFocus();
});

test('a Facilitator can save an ordered custom Deck through the labeled settings', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false, id: 'room', name: 'Poker Room', version: 1, viewer: facilitator, participants: [], stories: [], activeStoryId: null,
    deck: FIBONACCI_DECK, deckType: 'fibonacci', round: null,
  });
  const change = vi.fn(async (): Promise<PokerResult> => {
    const next = { ...untrack(room), deck: ['Under an hour', '0'], deckType: 'custom' as const };
    setRoom(next);
    return { ok: true, room: next };
  });
  render(() => <PokerWorkspace room={room()} online={[]} status="live" onUnavailable={vi.fn()} onChange={change} />);

  const opened = await agent.act({ steps: [{ ref: 'Deck settings', action: 'press' }] });
  expect(opened.ok, opened.error?.message).toBe(true);

  const settings = await screen.findByRole('form', { name: 'Deck settings' });
  for (const name of ['T-shirt', 'Fibonacci', 'Custom']) {
    const selected = await agent.act({ steps: [{ ref: 'Deck preset', action: 'setValue', args: [name] }] });
    expect(selected.ok, selected.error?.message).toBe(true);
    expect(within(settings).getByRole('radio', { name })).toHaveAttribute('aria-checked', 'true');
  }
  const choices = await within(settings).findByRole('textbox', { name: 'Custom choices' });
  expect(choices).toHaveAccessibleDescription('Enter one choice per line, in the order they should appear.');
  expect(within(settings).getByRole('button', { name: 'Save Deck' })).toBeEnabled();
  const entered = await agent.act({ steps: [
    { ref: 'Custom choices', action: 'setValue', args: ['Under an hour\n0'] },
    { ref: 'Save Deck', action: 'press' },
  ] });
  expect(entered.ok, entered.error?.message).toBe(true);
  expect(change).toHaveBeenCalledWith(
    { type: 'set-deck', deck: { type: 'custom', choices: ['Under an hour', '0'] } },
    expect.anything(),
  );
  await waitFor(() => expect(settings).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'Deck settings' })).toHaveTextContent('Custom');
});

test('Close Room focuses Cancel and a confirmation stays tied to the original Voting Round', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const initial: PokerLiveRoomView = {
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    stories: [{ id: 'checkout', title: 'Save checkout', status: 'estimated', acceptedEstimate: '5' }],
    activeStoryId: 'checkout',
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: { id: 'first-round', phase: 'open', ownChoice: null, submittedParticipantIds: [] },
  };
  const [room, setRoom] = createSignal(initial);
  const change = vi.fn(async (): Promise<PokerResult> => ({
    ok: false, code: 'ROUND_CHANGED', message: 'The Voting Round has changed. Check the active Story and try again.',
  }));

  render(() => <PokerSessionWorkspace room={room()} change={change} />);

  const close = screen.getByRole('button', { name: 'Close Room' });
  close.focus();
  fireEvent.click(close);
  const dialog = await screen.findByRole('alertdialog', { name: 'Close Room?' });
  expect(dialog).toHaveAccessibleDescription(
    'Closing discards the current Voting Round and its votes while keeping Accepted Estimates in the summary. A Facilitator can reopen the Room later.',
  );
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  await waitFor(() => expect(cancel).toHaveFocus());
  fireEvent.click(cancel);
  await waitFor(() => expect(dialog).not.toBeVisible());
  await waitFor(() => expect(close).toHaveFocus());
  expect(change).not.toHaveBeenCalled();

  expect(agent.snapshot().some((entry) => !entry.offPage && entry.label === 'Close Room')).toBe(true);
  const open = () => agent.act({ steps: [{ ref: 'Close Room', action: 'press' }] });
  const finish = () => pressCloseRoomConfirmation('Close and discard votes');
  const opened = await open();
  expect(opened.ok, opened.error?.message).toBe(true);
  const reopened = await screen.findByRole('alertdialog', { name: 'Close Room?' });
  expect((await finish()).ok).toBe(false);
  expect(allow).toHaveBeenCalledWith(expect.objectContaining({
    confirm: 'Closes the Room and discards the current Voting Round and its votes. Accepted Estimates stay in the summary, and a Facilitator can reopen the Room later.',
  }), expect.anything());
  expect(change).not.toHaveBeenCalled();
  expect(reopened).toBeVisible();

  setRoom({
    ...initial, version: 2,
    round: { id: 'new-round', phase: 'open', ownChoice: null, submittedParticipantIds: [] },
  });
  approve = true;
  const confirmed = await finish();
  expect(confirmed.ok, confirmed.error?.message).toBe(true);
  await waitFor(() => expect(change).toHaveBeenCalledWith({ type: 'close-room', discardRoundId: 'first-round' }));
  expect(await screen.findByText('The Voting Round has changed. Check the active Story and try again.')).toBeVisible();
});

test('a Facilitator can cast, clear, and reveal votes through named agent controls', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false, id: 'room', name: 'Poker Room', version: 1, viewer: facilitator, participants: [facilitator],
    stories: [{ id: 'checkout', title: 'Save checkout', status: 'pending' }], activeStoryId: 'checkout',
    deck: FIBONACCI_DECK, deckType: 'fibonacci',
    round: { id: 'round', phase: 'open', ownChoice: null, submittedParticipantIds: [] },
  });
  const change = vi.fn(async (command: PokerRoomChange): Promise<PokerResult> => {
    const current = untrack(room);
    const round = current.round;
    if (round?.phase !== 'open' || !('roundId' in command) || command.roundId !== round.id) {
      throw new Error('Expected a command for the open Voting Round.');
    }
    const next: PokerLiveRoomView = { ...current, version: current.version + 1 };
    if (command.type === 'vote') {
      next.round = {
        ...round, ownChoice: command.choice, submittedParticipantIds: command.choice === null ? [] : [facilitator.id],
      };
    } else if (command.type === 'reveal' && round.ownChoice !== null) {
      next.round = {
        id: round.id, phase: 'revealed',
        ballots: [{ participantId: facilitator.id, displayName: facilitator.displayName, choice: round.ownChoice }],
      };
    } else {
      throw new Error('Expected a vote or reveal.');
    }
    setRoom(next);
    return { ok: true, room: next };
  });
  render(() => <PokerWorkspace room={room()} online={[]} status="live" onUnavailable={vi.fn()} onChange={change} />);

  const active = screen.getByRole('region', { name: 'Active Story' });
  const cast = await agent.act({ steps: [{ ref: 'Cast your vote', action: 'setValue', args: ['5'] }] });
  expect(cast.ok, cast.error?.message).toBe(true);
  expect(await within(active).findByText('Your vote is 5.')).toBeVisible();

  const cleared = await agent.act({ steps: [{ ref: 'Clear vote', action: 'press' }] });
  expect(cleared.ok, cleared.error?.message).toBe(true);
  expect(await within(active).findByText('Your vote is private until reveal.')).toBeVisible();
  expect(within(active).getByRole('button', { name: 'Reveal votes' })).toHaveAttribute('aria-disabled', 'true');

  const reveal = await agent.act({ steps: [
    { ref: 'Cast your vote', action: 'setValue', args: ['8'] },
    { ref: 'Reveal votes', action: 'press' },
  ] });
  expect(reveal.ok, reveal.error?.message).toBe(true);
  const ballots = await within(active).findByRole('list', { name: 'Revealed votes' });
  const ballot = within(ballots).getByRole('listitem');
  expect(within(ballot).getByText('Alex (you)')).toBeVisible();
  expect(within(ballot).getByText('8', { exact: true })).toBeVisible();
});

test('Close Room always confirms when no unresolved Voting Round is active and requires agent approval', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const room: PokerLiveRoomView = {
    closed: false, id: 'room', name: 'Poker Room', version: 1, viewer: facilitator, participants: [facilitator],
    stories: [{ id: 'checkout', title: 'Save checkout', status: 'estimated', acceptedEstimate: '5' }],
    activeStoryId: 'checkout',
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: { id: 'accepted-round', phase: 'accepted', ballots: [{ participantId: 'alex', displayName: 'Alex', choice: '5' }] },
  };
  const change = vi.fn(async (): Promise<PokerResult> => ({ ok: true, room }));
  render(() => <PokerSessionWorkspace room={room} change={change} />);

  const close = screen.getByRole('button', { name: 'Close Room' });
  close.focus();
  fireEvent.click(close);
  const dialog = await screen.findByRole('alertdialog', { name: 'Close Room?' });
  expect(dialog).toHaveAccessibleDescription(
    'Closing moves the Room to a read-only summary of Stories and Accepted Estimates. A Facilitator can reopen the Room later.',
  );
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  await waitFor(() => expect(cancel).toHaveFocus());
  fireEvent.click(cancel);
  await waitFor(() => expect(dialog).not.toBeVisible());
  await waitFor(() => expect(close).toHaveFocus());
  expect(change).not.toHaveBeenCalled();

  const open = () => agent.act({ steps: [{ ref: 'Close Room', action: 'press' }] });
  const finish = () => pressCloseRoomConfirmation('Close Room');
  const opened = await open();
  expect(opened.ok, opened.error?.message).toBe(true);
  const reopened = await screen.findByRole('alertdialog', { name: 'Close Room?' });
  expect((await finish()).ok).toBe(false);
  expect(allow).toHaveBeenCalledWith(expect.objectContaining({
    confirm: 'Closes the Room and moves it to a read-only summary of Stories and Accepted Estimates. A Facilitator can reopen the Room later.',
  }), expect.anything());
  expect(change).not.toHaveBeenCalled();
  expect(reopened).toBeVisible();

  approve = true;
  const confirmed = await finish();
  expect(confirmed.ok, confirmed.error?.message).toBe(true);
  await waitFor(() => expect(change).toHaveBeenCalledExactlyOnceWith({ type: 'close-room' }));
});

test('Close Room confirms with summary copy when no Voting Round has started', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const room: PokerLiveRoomView = {
    closed: false, id: 'room', name: 'Poker Room', version: 1, viewer: facilitator, participants: [facilitator],
    stories: [], activeStoryId: null, deck: FIBONACCI_DECK, deckType: 'fibonacci', round: null,
  };
  const change = vi.fn(async (): Promise<PokerResult> => ({ ok: true, room }));
  render(() => <PokerSessionWorkspace room={room} change={change} />);

  fireEvent.click(screen.getByRole('button', { name: 'Close Room' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Close Room?' });
  expect(dialog).toHaveAccessibleDescription(
    'Closing moves the Room to a read-only summary of Stories and Accepted Estimates. A Facilitator can reopen the Room later.',
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close Room' }));
  await waitFor(() => expect(change).toHaveBeenCalledExactlyOnceWith({ type: 'close-room' }));
});

test('shows vote breakdown and non-voting participants after reveal', () => {
  const alex = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const priya = { id: 'priya', displayName: 'Priya', isFacilitator: false };
  const maya = { id: 'maya', displayName: 'Maya', isFacilitator: false };
  const room: PokerLiveRoomView = {
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 3,
    viewer: alex,
    participants: [alex, priya, maya],
    stories: [{ id: 's1', title: 'Add webhook retries', status: 'pending' }],
    activeStoryId: 's1',
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: {
      id: 'r1',
      phase: 'revealed',
      ballots: [
        { participantId: 'alex', displayName: 'Alex', choice: '5' },
        { participantId: 'priya', displayName: 'Priya', choice: '5' },
      ],
    },
  };
  render(() => <PokerWorkspace room={room} online={['alex', 'priya', 'maya']} status="live" onUnavailable={vi.fn()} onChange={vi.fn()} />);

  const active = screen.getByRole('region', { name: 'Active Story' });
  expect(within(active).getByLabelText('Vote breakdown')).toHaveTextContent('Unanimous 5');
  expect(within(active).getByText('Did not vote: Maya')).toBeVisible();
  const controls = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== 'more');
  expect(controls.every((entry) => Boolean(entry.label))).toBe(true);
});

test('Locked Stories show a lock cue for all Participants while preserving status and Accepted Estimate', () => {
  const room: PokerLiveRoomView = {
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 2,
    viewer: { id: 'sam', displayName: 'Sam', isFacilitator: false },
    participants: [{ id: 'sam', displayName: 'Sam', isFacilitator: false }],
    activeStoryId: null,
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: null,
    stories: [
      { id: 's1', title: 'Locked pending', status: 'pending', locked: true },
      { id: 's2', title: 'Locked estimated', status: 'estimated', acceptedEstimate: '8', locked: true },
      { id: 's3', title: 'Locked skipped', status: 'skipped', locked: true },
    ],
  };

  render(() => <PokerWorkspace room={room} online={['sam']} status="live" onUnavailable={vi.fn()} onChange={vi.fn()} />);

  const queue = screen.getByRole('list', { name: 'Story queue' });
  const items = within(queue).getAllByRole('listitem');
  for (const item of items) {
    expect(item).toHaveAttribute('data-locked', 'true');
    expect(within(item).getByText('Locked')).toBeInTheDocument();
  }
  expect(within(items[1]).getByText('8')).toBeVisible();
  expect(within(items[2]).getByText('Skipped')).toBeVisible();
});

test('a Facilitator can lock and unlock Stories from row actions, disabling select, title edit, and estimate edit while locked', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    activeStoryId: null,
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: null,
    stories: [
      { id: 's1', title: 'Checkout flow', status: 'estimated', acceptedEstimate: '5', locked: false },
      { id: 's2', title: 'Send receipt', status: 'skipped', locked: true },
    ],
  });

  const change = vi.fn(async (command: PokerRoomChange): Promise<PokerResult> => {
    const current = untrack(room);
    if (command.type === 'set-story-lock') {
      const next: PokerLiveRoomView = {
        ...current,
        version: current.version + 1,
        stories: current.stories.map((story) =>
          story.id === command.storyId ? { ...story, locked: command.locked } : story,
        ),
      };
      setRoom(next);
      return { ok: true, room: next };
    }
    throw new Error(`Unexpected command: ${command.type}`);
  });

  render(() => <PokerSessionWorkspace room={room()} change={change} online={['alex']} includeDialog={false} />);

  const queue = screen.getByRole('list', { name: 'Story queue' });
  const [firstRow, secondRow] = within(queue).getAllByRole('listitem');

  expect(within(secondRow).getByRole('button', { name: 'Return Send receipt to queue' })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.dblClick(within(secondRow).getByText('Send receipt'));
  flush();
  expect(within(secondRow).queryByRole('textbox', { name: 'Edit Story title' })).toBeNull();

  fireEvent.click(within(firstRow).getByRole('button', { name: 'Lock Checkout flow' }));
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'set-story-lock', storyId: 's1', locked: true,
  }));
  await waitFor(() => expect(firstRow).toHaveAttribute('data-locked', 'true'));
  expect(within(firstRow).getByRole('button', { name: 'Reconsider Checkout flow' })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.dblClick(within(firstRow).getByText('Checkout flow'));
  flush();
  expect(within(firstRow).queryByRole('textbox', { name: 'Edit Story title' })).toBeNull();
  expect(within(firstRow).getByRole('button', { name: 'Edit estimate for Checkout flow' })).toHaveAttribute('aria-disabled', 'true');

  fireEvent.click(within(firstRow).getByRole('button', { name: 'Unlock Checkout flow' }));
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'set-story-lock', storyId: 's1', locked: false,
  }));
  await waitFor(() => {
    expect(firstRow).not.toHaveAttribute('data-locked');
    expect(within(firstRow).getByRole('button', { name: 'Reconsider Checkout flow' })).not.toHaveAttribute('aria-disabled', 'true');
  });
  fireEvent.dblClick(within(firstRow).getByText('Checkout flow'));
  flush();
  const unlockedTitle = within(firstRow).getByRole('textbox', { name: 'Edit Story title' });
  fireEvent.keyDown(unlockedTitle, { key: 'Escape' });
  flush();
  expect(within(firstRow).getByRole('button', { name: 'Edit estimate for Checkout flow' })).not.toHaveAttribute('aria-disabled', 'true');

  const controls = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== 'more');
  expect(controls.every((entry) => Boolean(entry.label))).toBe(true);
});

test('locking the active Story confirms only when an unresolved Voting Round has cast votes, then clears the stage', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    stories: [{ id: 's1', title: 'Save checkout', status: 'pending', locked: false }],
    activeStoryId: 's1',
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: { id: 'round-empty', phase: 'open', submittedParticipantIds: [], ownChoice: null },
  });

  const change = vi.fn(async (command: PokerRoomChange): Promise<PokerResult> => {
    const current = untrack(room);
    if (command.type === 'set-story-lock') {
      const next: PokerLiveRoomView = {
        ...current,
        version: current.version + 1,
        activeStoryId: command.locked && current.activeStoryId === command.storyId ? null : current.activeStoryId,
        round: command.locked && current.activeStoryId === command.storyId ? null : current.round,
        stories: current.stories.map((story) =>
          story.id === command.storyId ? { ...story, locked: command.locked } : story,
        ),
      };
      setRoom(next);
      return { ok: true, room: next };
    }
    throw new Error(`Unexpected command: ${command.type}`);
  });

  render(() => <PokerSessionWorkspace room={room()} change={change} online={['alex']} />);

  fireEvent.click(screen.getByRole('button', { name: 'Lock Save checkout' }));
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'set-story-lock', storyId: 's1', locked: true,
  }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Unlock Save checkout' })).not.toHaveAttribute('aria-disabled', 'true'));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.getByText('Select a Story from the queue')).toBeVisible();

  setRoom({
    ...untrack(room),
    version: 3,
    activeStoryId: 's1',
    stories: [{ id: 's1', title: 'Save checkout', status: 'pending', locked: false }],
    round: { id: 'round-voted', phase: 'open', submittedParticipantIds: ['alex'], ownChoice: '5' },
  });
  flush();
  change.mockClear();

  fireEvent.click(screen.getByRole('button', { name: 'Lock Save checkout' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Lock active Story?' });
  const cancel = within(dialog).getByRole('button', { name: 'Keep voting' });
  await waitFor(() => expect(cancel).toHaveFocus());
  fireEvent.click(cancel);
  await waitFor(() => {
    expect(dialog).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Lock Save checkout' })).not.toHaveAttribute('aria-disabled', 'true');
  });
  expect(change).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Lock Save checkout' }));
  const reopened = await screen.findByRole('alertdialog', { name: 'Lock active Story?' });
  fireEvent.click(within(reopened).getByRole('button', { name: 'Lock and discard votes' }));
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'set-story-lock', storyId: 's1', locked: true, discardRoundId: 'round-voted',
  }));
  expect(screen.getByText('Select a Story from the queue')).toBeVisible();
});

test('a Facilitator can delete an unlocked Story with inline confirmation, resetting on Cancel, Escape, or interacting elsewhere, while Locked Stories block deletion', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    activeStoryId: null,
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: null,
    stories: [
      { id: 's1', title: 'Checkout flow', status: 'pending', locked: false },
      { id: 's2', title: 'Locked billing', status: 'estimated', acceptedEstimate: '5', locked: true },
    ],
  });

  const change = vi.fn(async (command: PokerRoomChange): Promise<PokerResult> => {
    const current = untrack(room);
    if (command.type === 'delete-story') {
      const next: PokerLiveRoomView = {
        ...current,
        version: current.version + 1,
        stories: current.stories.filter((story) => story.id !== command.storyId),
      };
      setRoom(next);
      return { ok: true, room: next };
    }
    throw new Error(`Unexpected command: ${command.type}`);
  });

  render(() => <PokerSessionWorkspace room={room()} change={change} online={['alex']} includeDialog={false} />);

  const queue = screen.getByRole('list', { name: 'Story queue' });
  const [firstRow, secondRow] = within(queue).getAllByRole('listitem');

  const lockedDelete = within(secondRow).getByRole('button', { name: 'Delete Locked billing' });
  expect(lockedDelete).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(lockedDelete);
  expect(within(secondRow).queryByRole('group', { name: 'Confirm deleting Locked billing' })).toBeNull();

  const deleteBtn = within(firstRow).getByRole('button', { name: 'Delete Checkout flow' });
  fireEvent.click(deleteBtn);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  const confirmGroup = await within(firstRow).findByRole('group', { name: 'Confirm deleting Checkout flow' });
  const cancelBtn = within(confirmGroup).getByRole('button', { name: 'Cancel deleting Checkout flow' });
  await waitFor(() => expect(cancelBtn).toHaveFocus());

  fireEvent.click(cancelBtn);
  await waitFor(() => expect(within(firstRow).queryByRole('group', { name: 'Confirm deleting Checkout flow' })).toBeNull());
  await waitFor(() => expect(within(firstRow).getByRole('button', { name: 'Delete Checkout flow' })).toHaveFocus());

  fireEvent.click(within(firstRow).getByRole('button', { name: 'Delete Checkout flow' }));
  await within(firstRow).findByRole('group', { name: 'Confirm deleting Checkout flow' });
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(within(firstRow).queryByRole('group', { name: 'Confirm deleting Checkout flow' })).toBeNull());
  await waitFor(() => expect(within(firstRow).getByRole('button', { name: 'Delete Checkout flow' })).toHaveFocus());

  fireEvent.click(within(firstRow).getByRole('button', { name: 'Delete Checkout flow' }));
  await within(firstRow).findByRole('group', { name: 'Confirm deleting Checkout flow' });
  fireEvent.pointerDown(secondRow);
  fireEvent.click(secondRow);
  await waitFor(() => expect(within(firstRow).queryByRole('group', { name: 'Confirm deleting Checkout flow' })).toBeNull());

  fireEvent.click(within(firstRow).getByRole('button', { name: 'Delete Checkout flow' }));
  await within(firstRow).findByRole('group', { name: 'Confirm deleting Checkout flow' });
  const outside = screen.getByRole('textbox', { name: 'Story title' });
  outside.focus();
  await waitFor(() => expect(within(firstRow).queryByRole('group')).toBeNull());
  expect(outside).toHaveFocus();

  const beforeLock = untrack(room);
  fireEvent.click(within(firstRow).getByRole('button', { name: 'Delete Checkout flow' }));
  await within(firstRow).findByRole('group', { name: 'Confirm deleting Checkout flow' });
  setRoom({ ...beforeLock, stories: beforeLock.stories.map((story) =>
    story.id === 's1' ? { ...story, locked: true } : story) });
  flush();
  expect(within(firstRow).queryByRole('group')).toBeNull();
  setRoom({ ...beforeLock });
  flush();
  expect(within(firstRow).queryByRole('group')).toBeNull();

  fireEvent.click(within(firstRow).getByRole('button', { name: 'Delete Checkout flow' }));
  await within(firstRow).findByRole('group', { name: 'Confirm deleting Checkout flow' });
  setRoom({ ...beforeLock, stories: beforeLock.stories.slice(1) });
  flush();
  expect(firstRow).not.toBeInTheDocument();
  setRoom({ ...beforeLock });
  flush();
  const restoredRow = within(queue).getAllByRole('listitem')[0];
  expect(within(restoredRow).queryByRole('group')).toBeNull();
  fireEvent.click(within(restoredRow).getByRole('button', { name: 'Delete Checkout flow' }));
  await within(restoredRow).findByRole('group', { name: 'Confirm deleting Checkout flow' });
  expect((await agent.act({ steps: [{ ref: 'Confirm delete Checkout flow', action: 'press' }] })).ok).toBe(false);
  expect(allow).toHaveBeenCalledWith(expect.objectContaining({
    confirm: 'Deletes this Story from the queue.',
  }), expect.anything());
  expect(change).not.toHaveBeenCalled();

  approve = true;
  const confirmed = await agent.act({ steps: [{ ref: 'Confirm delete Checkout flow', action: 'press' }] });
  expect(confirmed.ok, confirmed.error?.message).toBe(true);
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'delete-story', storyId: 's1',
  }));
  await waitFor(() => expect(within(queue).getAllByRole('listitem')).toHaveLength(1));
  expect(within(queue).queryByText('Checkout flow')).toBeNull();
});

test('deleting the active Story notes discarded votes when unresolved votes exist and clears the active stage', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    stories: [{ id: 's1', title: 'Save checkout', status: 'pending', locked: false }],
    activeStoryId: 's1',
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: { id: 'round-voted', phase: 'open', submittedParticipantIds: ['alex'], ownChoice: '5' },
  });

  const change = vi.fn(async (command: PokerRoomChange): Promise<PokerResult> => {
    const current = untrack(room);
    if (command.type === 'delete-story') {
      const next: PokerLiveRoomView = {
        ...current,
        version: current.version + 1,
        activeStoryId: current.activeStoryId === command.storyId ? null : current.activeStoryId,
        round: current.activeStoryId === command.storyId ? null : current.round,
        stories: current.stories.filter((story) => story.id !== command.storyId),
      };
      setRoom(next);
      return { ok: true, room: next };
    }
    throw new Error(`Unexpected command: ${command.type}`);
  });

  render(() => <PokerSessionWorkspace room={room()} change={change} online={['alex']} includeDialog={false} />);

  const queue = screen.getByRole('list', { name: 'Story queue' });
  const [row] = within(queue).getAllByRole('listitem');

  fireEvent.click(within(row).getByRole('button', { name: 'Delete Save checkout' }));
  const confirmGroup = await within(row).findByRole('group', { name: 'Confirm deleting Save checkout' });
  expect(within(confirmGroup).getByText(/active votes will be discarded/i)).toBeVisible();

  fireEvent.click(within(confirmGroup).getByRole('button', { name: 'Confirm delete Save checkout' }));
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'delete-story', storyId: 's1', discardRoundId: 'round-voted',
  }));
  expect(screen.getByText('Add a Story to begin estimating')).toBeVisible();
});

test('inline Delete confirmation updates its warning and discardRoundId reactively if a vote lands while open', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    stories: [{ id: 's1', title: 'Save checkout', status: 'pending', locked: false }],
    activeStoryId: 's1',
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: { id: 'round-live', phase: 'open', submittedParticipantIds: [], ownChoice: null },
  });

  const change = vi.fn(async (): Promise<PokerResult> => ({ ok: true, room: untrack(room) }));

  render(() => <PokerSessionWorkspace room={room()} change={change} online={['alex']} includeDialog={false} />);

  const queue = screen.getByRole('list', { name: 'Story queue' });
  const [row] = within(queue).getAllByRole('listitem');

  fireEvent.click(within(row).getByRole('button', { name: 'Delete Save checkout' }));
  const confirmGroup = await within(row).findByRole('group', { name: 'Confirm deleting Save checkout' });
  expect(within(confirmGroup).getByText('Delete Story?')).toBeVisible();

  setRoom({
    ...untrack(room),
    version: 2,
    round: { id: 'round-live', phase: 'open', submittedParticipantIds: ['alex'], ownChoice: '5' },
  });
  flush();

  expect(within(confirmGroup).getByText('Delete? Active votes will be discarded.')).toBeVisible();
  fireEvent.click(within(confirmGroup).getByRole('button', { name: 'Confirm delete Save checkout' }));
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'delete-story', storyId: 's1', discardRoundId: 'round-live',
  }));
});

test('quick-add provides Queue and Publish buttons with IME-safe Smart Enter', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    stories: [],
    activeStoryId: null,
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: null,
  });

  const change = vi.fn(async (): Promise<PokerResult> => ({ ok: true, room: untrack(room) }));

  render(() => <PokerSessionWorkspace room={room()} change={change} online={['alex']} />);
  flush();

  const input = screen.getByRole('textbox', { name: 'Story title' }) as HTMLInputElement;
  expect(screen.getByRole('button', { name: 'Queue' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Publish' })).toBeVisible();

  fireEvent.input(input, { target: { value: 'Composing title' } });
  flush();
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
  expect(change).not.toHaveBeenCalled();

  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'add-story', title: 'Composing title', makeActive: true,
  }));
  await waitFor(() => expect(input.value).toBe(''));

  setRoom({
    ...untrack(room),
    version: 2,
    stories: [{ id: 's1', title: 'Composing title', status: 'pending', locked: false }],
    activeStoryId: 's1',
    round: { id: 'round-zero', phase: 'open', submittedParticipantIds: [], ownChoice: null },
  });
  flush();
  change.mockClear();

  fireEvent.input(input, { target: { value: 'Queued by Enter' } });
  flush();
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'add-story', title: 'Queued by Enter',
  }));
  await waitFor(() => expect(input.value).toBe(''));

  change.mockClear();
  fireEvent.input(input, { target: { value: 'Active immediately' } });
  flush();
  fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'add-story', title: 'Active immediately', makeActive: true,
  }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await waitFor(() => expect(input.value).toBe(''));

  setRoom({
    ...untrack(room),
    version: 3,
    stories: [{ id: 's1', title: 'Composing title', status: 'estimated', acceptedEstimate: '5', locked: false }],
    activeStoryId: 's1',
    round: { id: 'round-accepted', phase: 'accepted', ballots: [{ participantId: 'alex', displayName: 'Alex', choice: '5' }] },
  });
  flush();
  change.mockClear();

  fireEvent.input(input, { target: { value: 'Next after accept' } });
  flush();
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'add-story', title: 'Next after accept', makeActive: true,
  }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await waitFor(() => expect(input.value).toBe(''));

  const controls = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== 'more');
  expect(controls.every((entry) => Boolean(entry.label))).toBe(true);
});

test('Publish confirms before discarding cast votes while Queue does not', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    stories: [{ id: 's1', title: 'Save checkout', status: 'pending', locked: false }],
    activeStoryId: 's1',
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: { id: 'round-voted', phase: 'open', submittedParticipantIds: ['alex'], ownChoice: '5' },
  });

  const change = vi.fn(async (): Promise<PokerResult> => ({ ok: true, room: untrack(room) }));

  render(() => <PokerSessionWorkspace room={room()} change={change} online={['alex']} />);
  flush();

  const input = screen.getByRole('textbox', { name: 'Story title' }) as HTMLInputElement;
  fireEvent.input(input, { target: { value: 'Urgent story' } });
  flush();

  fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Make new Story active?' });
  const cancel = within(dialog).getByRole('button', { name: 'Keep voting' });
  await waitFor(() => expect(cancel).toHaveFocus());
  fireEvent.click(cancel);
  await waitFor(() => {
    expect(dialog).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Publish' })).not.toHaveAttribute('aria-disabled', 'true');
  });
  expect(change).not.toHaveBeenCalled();
  expect(input.value).toBe('Urgent story');

  fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
  const reopened = await screen.findByRole('alertdialog', { name: 'Make new Story active?' });
  fireEvent.click(within(reopened).getByRole('button', { name: 'Lock previous & make active' }));
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'add-story', title: 'Urgent story', makeActive: true, discardRoundId: 'round-voted',
  }));
  await waitFor(() => expect(input.value).toBe(''));

  setRoom({
    ...untrack(room),
    version: 2,
    round: { id: 'round-revealed', phase: 'revealed', ballots: [{ participantId: 'alex', displayName: 'Alex', choice: '5' }] },
  });
  flush();
  change.mockClear();

  fireEvent.input(input, { target: { value: 'Queued during reveal' } });
  flush();
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'add-story', title: 'Queued during reveal',
  }));
  await waitFor(() => expect(input.value).toBe(''));
  expect(screen.queryByRole('alertdialog')).toBeNull();

  change.mockClear();
  fireEvent.input(input, { target: { value: 'Active after reveal' } });
  flush();
  fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
  const revealDialog = await screen.findByRole('alertdialog', { name: 'Make new Story active?' });
  fireEvent.click(within(revealDialog).getByRole('button', { name: 'Lock previous & make active' }));
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'add-story', title: 'Active after reveal', makeActive: true, discardRoundId: 'round-revealed',
  }));
});

function fireTap(target: Element) {
  const init = { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 20, clientY: 20, bubbles: true };
  fireEvent.pointerDown(target, init);
  fireEvent.pointerUp(target, init);
}

function fireDoubleTap(target: Element) {
  fireTap(target);
  fireTap(target);
}

test('a Facilitator can edit unlocked Story titles inplace from the sidebar via a focusable Edit button, double-click, and double-tap with IME-safe Enter, Escape, and blur', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    stories: [
      { id: 's1', title: 'Save checkout', status: 'pending', locked: false },
      { id: 's2', title: 'Send receipt', status: 'pending', locked: false },
    ],
    activeStoryId: null,
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: null,
  });

  const change = vi.fn(async (command: PokerRoomChange): Promise<PokerResult> => {
    const current = untrack(room);
    if (command.type === 'edit-story') {
      const next: PokerLiveRoomView = {
        ...current,
        version: current.version + 1,
        stories: current.stories.map((story) =>
          story.id === command.storyId ? { ...story, title: command.title } : story,
        ),
      };
      setRoom(next);
      return { ok: true, room: next };
    }
    throw new Error(`Unexpected command: ${command.type}`);
  });

  render(() => <PokerSessionWorkspace room={room()} change={change} online={['alex']} includeDialog={false} />);

  const queue = screen.getByRole('list', { name: 'Story queue' });
  const [firstRow, secondRow] = within(queue).getAllByRole('listitem');

  const edit = within(firstRow).getByText('Save checkout');
  edit.focus();
  expect(edit).toHaveFocus();
  fireEvent.keyDown(edit, { key: 'Enter' });
  const firstInput = await within(firstRow).findByRole('textbox', { name: 'Edit Story title' });
  expect(firstInput).toHaveValue('Save checkout');
  expect(within(firstRow).queryByRole('button', { name: 'Save title' })).toBeNull();

  fireEvent.input(firstInput, { target: { value: 'Save express checkout' } });
  fireEvent.keyDown(firstInput, { key: 'Enter', isComposing: true });
  expect(change).not.toHaveBeenCalled();
  expect(firstInput).toBeInTheDocument();

  fireEvent.keyDown(firstInput, { key: 'Enter', keyCode: 229 });
  expect(change).not.toHaveBeenCalled();
  expect(firstInput).toBeInTheDocument();

  change.mockResolvedValueOnce({ ok: false, code: 'INVALID_INPUT', message: 'Story title could not be saved.' });
  fireEvent.keyDown(firstInput, { key: 'Enter' });
  expect(await within(firstRow).findByRole('alert')).toHaveTextContent('Story title could not be saved.');
  expect(firstInput).toHaveValue('Save express checkout');
  expect(firstInput).toHaveFocus();

  fireEvent.keyDown(firstInput, { key: 'Enter' });
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'edit-story', storyId: 's1', title: 'Save express checkout',
  }));
  await waitFor(() => expect(within(firstRow).queryByRole('textbox', { name: 'Edit Story title' })).toBeNull());
  expect(change).toHaveBeenCalledTimes(2);
  expect(within(firstRow).getByText('Save express checkout')).toHaveFocus();
  expect(within(firstRow).getByText('Save express checkout')).toBeVisible();

  change.mockClear();
  fireEvent.dblClick(within(firstRow).getByText('Save express checkout'));
  const reopenedInput = await within(firstRow).findByRole('textbox', { name: 'Edit Story title' });
  expect(within(firstRow).queryByRole('button', { name: 'Save title' })).toBeNull();
  fireEvent.input(reopenedInput, { target: { value: 'Discarded draft' } });
  fireEvent.keyDown(reopenedInput, { key: 'Escape' });
  await waitFor(() => expect(within(firstRow).queryByRole('textbox', { name: 'Edit Story title' })).toBeNull());
  expect(change).not.toHaveBeenCalled();
  expect(within(firstRow).getByText('Save express checkout')).toBeVisible();

  fireDoubleTap(within(secondRow).getByText('Send receipt'));
  const secondInput = await within(secondRow).findByRole('textbox', { name: 'Edit Story title' });
  fireEvent.input(secondInput, { target: { value: 'Email receipt' } });
  fireEvent.focusOut(secondInput, { relatedTarget: document.body });
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'edit-story', storyId: 's2', title: 'Email receipt',
  }));
  await waitFor(() => expect(within(secondRow).queryByRole('textbox', { name: 'Edit Story title' })).toBeNull());
  expect(within(secondRow).getByText('Email receipt')).toBeVisible();
});

test('a Facilitator can edit the active Story title inplace on the stage heading via double-click or double-tap', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    stories: [{ id: 's1', title: 'Save checkout', status: 'pending', locked: false }],
    activeStoryId: 's1',
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: { id: 'r1', phase: 'open', submittedParticipantIds: [], ownChoice: null },
  });

  const change = vi.fn(async (command: PokerRoomChange): Promise<PokerResult> => {
    const current = untrack(room);
    if (command.type === 'edit-story') {
      const next: PokerLiveRoomView = {
        ...current,
        version: current.version + 1,
        stories: current.stories.map((story) =>
          story.id === command.storyId ? { ...story, title: command.title } : story,
        ),
      };
      setRoom(next);
      return { ok: true, room: next };
    }
    throw new Error(`Unexpected command: ${command.type}`);
  });

  render(() => <PokerSessionWorkspace room={room()} change={change} online={['alex']} />);

  const stage = screen.getByRole('region', { name: 'Active Story' });

  fireEvent.dblClick(within(stage).getByText('Save checkout'));
  const input = await within(stage).findByRole('textbox', { name: 'Edit Story title' });
  fireEvent.input(input, { target: { value: 'Save checkout v2' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'edit-story', storyId: 's1', title: 'Save checkout v2',
  }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(await within(stage).findByText('Save checkout v2')).toBeVisible();
  expect(within(stage).getByText('Save checkout v2')).toHaveFocus();

  change.mockClear();
  fireDoubleTap(within(stage).getByText('Save checkout v2'));
  const tapInput = await within(stage).findByRole('textbox', { name: 'Edit Story title' });
  fireEvent.input(tapInput, { target: { value: 'Cancelled title' } });
  fireEvent.keyDown(tapInput, { key: 'Escape' });
  await waitFor(() => expect(within(stage).queryByRole('textbox', { name: 'Edit Story title' })).toBeNull());
  expect(change).not.toHaveBeenCalled();
  expect(within(stage).getByText('Save checkout v2')).toBeVisible();
});

test('Locked Stories and non-Facilitator Participants cannot activate inplace title editing', () => {
  const alex = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const sam = { id: 'sam', displayName: 'Sam', isFacilitator: false };
  const [viewer, setViewer] = createSignal(alex);
  const room = (): PokerLiveRoomView => ({
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: viewer(),
    participants: [alex, sam],
    stories: [
      { id: 's1', title: 'Active unlocked', status: 'pending', locked: false },
      { id: 's2', title: 'Locked Story', status: 'pending', locked: true },
    ],
    activeStoryId: 's1',
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: { id: 'r1', phase: 'open', submittedParticipantIds: [], ownChoice: null },
  });

  render(() => <PokerWorkspace room={room()} online={['alex', 'sam']} status="live" onUnavailable={vi.fn()} onChange={vi.fn()} />);

  const queue = screen.getByRole('list', { name: 'Story queue' });
  expect(within(queue).queryByRole('button', { name: 'Edit title for Locked Story' })).toBeNull();
  const lockedTitle = within(queue).getByText('Locked Story');
  fireEvent.dblClick(lockedTitle);
  fireDoubleTap(lockedTitle);
  expect(screen.queryByRole('textbox', { name: 'Edit Story title' })).toBeNull();

  const unlockedTitle = within(queue).getByText('Active unlocked');
  fireTap(unlockedTitle);
  setViewer(sam);
  flush();
  setViewer(alex);
  flush();
  fireTap(unlockedTitle);
  flush();
  expect(screen.queryByRole('textbox', { name: 'Edit Story title' })).toBeNull();

  setViewer(sam);
  flush();
  expect(screen.queryByRole('button', { name: 'Edit title for Active unlocked' })).toBeNull();
  const sidebarTitle = within(queue).getByText('Active unlocked');
  fireEvent.dblClick(sidebarTitle);
  fireDoubleTap(sidebarTitle);
  const stage = screen.getByRole('region', { name: 'Active Story' });
  const stageTitle = within(stage).getByText('Active unlocked');
  fireEvent.dblClick(stageTitle);
  fireDoubleTap(stageTitle);
  expect(screen.queryByRole('textbox', { name: 'Edit Story title' })).toBeNull();
});

test('editing the active Story title during an unresolved Voting Round with cast votes requires confirmation', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const [room, setRoom] = createSignal<PokerLiveRoomView>({
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    stories: [{ id: 's1', title: 'Save checkout', status: 'pending', locked: false }],
    activeStoryId: 's1',
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: { id: 'round-voted', phase: 'open', submittedParticipantIds: ['alex'], ownChoice: '5' },
  });

  const change = vi.fn(async (command: PokerRoomChange): Promise<PokerResult> => {
    const current = untrack(room);
    if (command.type === 'edit-story') {
      const next: PokerLiveRoomView = {
        ...current,
        version: current.version + 1,
        stories: current.stories.map((story) =>
          story.id === command.storyId ? { ...story, title: command.title } : story,
        ),
        round: { id: 'round-restarted', phase: 'open', submittedParticipantIds: [], ownChoice: null },
      };
      setRoom(next);
      return { ok: true, room: next };
    }
    throw new Error(`Unexpected command: ${command.type}`);
  });

  render(() => <PokerSessionWorkspace room={room()} change={change} online={['alex']} />);

  const stage = screen.getByRole('region', { name: 'Active Story' });

  fireEvent.dblClick(within(stage).getByText('Save checkout'));
  const stageInput = await within(stage).findByRole('textbox', { name: 'Edit Story title' });
  fireEvent.input(stageInput, { target: { value: 'Renamed checkout' } });
  fireEvent.keyDown(stageInput, { key: 'Enter' });

  const dialog = await screen.findByRole('alertdialog', { name: 'Change active Story title?' });
  expect(dialog).toHaveAccessibleDescription(
    'Changing the title restarts the current Voting Round with empty ballots.',
  );
  const cancelBtn = within(dialog).getByRole('button', { name: 'Keep current title' });
  await waitFor(() => expect(cancelBtn).toHaveFocus());
  fireEvent.click(cancelBtn);
  await waitFor(() => expect(dialog).not.toBeVisible());
  expect(change).not.toHaveBeenCalled();
  expect(await within(stage).findByText('Save checkout')).toBeVisible();
  expect(within(stage).getByText('1 of 1 voted')).toBeVisible();

  fireEvent.dblClick(within(stage).getByText('Save checkout'));
  const staleInput = await within(stage).findByRole('textbox', { name: 'Edit Story title' });
  fireEvent.input(staleInput, { target: { value: 'Stale checkout title' } });
  fireEvent.keyDown(staleInput, { key: 'Enter' });
  const staleDialog = await screen.findByRole('alertdialog', { name: 'Change active Story title?' });
  const originalRoom = untrack(room);
  setRoom({
    ...originalRoom,
    stories: [...originalRoom.stories, { id: 's2', title: 'New checkout', status: 'pending', locked: false }],
    activeStoryId: 's2',
  });
  flush();
  expect(within(stage).getByText('New checkout')).toBeVisible();
  fireEvent.click(within(staleDialog).getByRole('button', { name: 'Save and restart voting' }));
  await waitFor(() => expect(staleDialog).not.toBeVisible());
  expect(change).not.toHaveBeenCalled();

  setRoom(originalRoom);
  flush();

  const queue = screen.getByRole('list', { name: 'Story queue' });
  fireEvent.dblClick(within(queue).getByText('Save checkout'));
  const queueInput = await within(queue).findByRole('textbox', { name: 'Edit Story title' });
  fireEvent.input(queueInput, { target: { value: 'Renamed checkout' } });
  fireEvent.keyDown(queueInput, { key: 'Enter' });

  const reopened = await screen.findByRole('alertdialog', { name: 'Change active Story title?' });
  fireEvent.click(within(reopened).getByRole('button', { name: 'Save and restart voting' }));
  await waitFor(() => expect(change).toHaveBeenCalledWith({
    type: 'edit-story', storyId: 's1', title: 'Renamed checkout', discardRoundId: 'round-voted',
  }));
  await waitFor(() => expect(within(stage).getByText('Renamed checkout')).toBeVisible());
  expect(within(stage).getByText('0 of 1 voted')).toBeVisible();
});

test.each(['lock', 'unmount'] as const)(
  'a queue title confirmation cannot submit after Story %s',
  async (invalidate) => {
    const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
    const originalRoom: PokerLiveRoomView = {
      closed: false, id: 'room', name: 'Poker Room', version: 1,
      viewer: facilitator, participants: [facilitator],
      stories: [{ id: 's1', title: 'Save checkout', status: 'pending', locked: false }],
      activeStoryId: 's1', deck: FIBONACCI_DECK, deckType: 'fibonacci',
      round: { id: 'round-voted', phase: 'open', submittedParticipantIds: ['alex'], ownChoice: '5' },
    };
    const [room, setRoom] = createSignal(originalRoom);
    const change = vi.fn();
    render(() => <BoardConfirmDialog />);
    const workspace = render(() => (
      <PokerSessionWorkspace room={room()} change={change} online={['alex']} includeDialog={false} />
    ));

    const queue = screen.getByRole('list', { name: 'Story queue' });
    fireEvent.dblClick(within(queue).getByText('Save checkout'));
    const input = await within(queue).findByRole('textbox', { name: 'Edit Story title' });
    fireEvent.input(input, { target: { value: 'Old draft' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    const dialog = await screen.findByRole('alertdialog', { name: 'Change active Story title?' });
    if (invalidate === 'lock') {
      setRoom({ ...originalRoom, stories: originalRoom.stories.map((story) => ({ ...story, locked: true })) });
      flush();
    } else {
      workspace.unmount();
    }

    expect(screen.queryByRole('textbox', { name: 'Edit Story title' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save and restart voting' }));
    await waitFor(() => expect(dialog).not.toBeVisible());
    expect(change).not.toHaveBeenCalled();
  },
);

test.each(['Story queue', 'Active Story'] as const)(
  'a late title save leaves the newer editor and its focus intact on %s',
  async (surface) => {
    const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
    const room: PokerLiveRoomView = {
      closed: false, id: 'room', name: 'Poker Room', version: 1,
      viewer: facilitator, participants: [facilitator],
      stories: [{ id: 's1', title: 'Save checkout', status: 'pending', locked: false }],
      activeStoryId: 's1', deck: FIBONACCI_DECK, deckType: 'fibonacci', round: null,
    };
    const pending = Promise.withResolvers<PokerResult>();
    const change = vi.fn<(command: PokerRoomChange) => Promise<PokerResult>>()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ ok: false, code: 'RATE_LIMITED', message: 'Try again.' })
      .mockResolvedValueOnce({ ok: true, room });
    render(() => (
      <PokerWorkspace room={room} online={['alex']} status="live" onUnavailable={vi.fn()} onChange={change} />
    ));

    const controls = within(screen.getByRole(surface === 'Story queue' ? 'list' : 'region', { name: surface }));
    fireEvent.dblClick(controls.getByText('Save checkout'));
    const input = await controls.findByRole('textbox', { name: 'Edit Story title' });
    fireEvent.input(input, { target: { value: 'Old draft' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(change).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(change).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(input).not.toBeInTheDocument());
    fireEvent.dblClick(controls.getByText('Save checkout'));
    const newerInput = await controls.findByRole('textbox', { name: 'Edit Story title' });
    await waitFor(() => expect(newerInput).toHaveFocus());
    pending.resolve({ ok: false, code: 'RATE_LIMITED', message: 'Old save failed.' });
    await waitFor(() => expect(newerInput).not.toHaveAttribute('readonly'));
    expect(controls.queryByText('Old save failed.')).toBeNull();
    expect(newerInput).toHaveFocus();
    expect(newerInput).toHaveValue('Save checkout');

    fireEvent.input(newerInput, { target: { value: 'New draft' } });
    fireEvent.keyDown(newerInput, { key: 'Enter' });
    expect(await controls.findByRole('alert')).toHaveTextContent('Try again.');
    expect(newerInput).toHaveValue('New draft');
    fireEvent.click(controls.getByRole('button', { name: 'Save Story title' }));
    await waitFor(() => expect(newerInput).not.toBeInTheDocument());
    expect(change).toHaveBeenCalledTimes(3);
    expect(change).toHaveBeenLastCalledWith({ type: 'edit-story', storyId: 's1', title: 'New draft' }, expect.anything());
  },
);

test('clicking Select on a locked Story subtly wiggles the Unlock button beside it', async () => {
  vi.useFakeTimers();
  try {
    const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
    const [room, setRoom] = createSignal<PokerLiveRoomView>({
      closed: false,
      id: 'room',
      name: 'Poker Room',
      version: 1,
      viewer: facilitator,
      participants: [facilitator],
      activeStoryId: null,
      deck: FIBONACCI_DECK,
      deckType: 'fibonacci',
      round: null,
      stories: [
        { id: 's1', title: 'Unlocked Story', status: 'pending', locked: false },
        { id: 's2', title: 'Locked Story', status: 'pending', locked: true },
      ],
    });
    const change = vi.fn(async (command: PokerRoomChange): Promise<PokerResult> => {
      const current = untrack(room);
      if (command.type === 'set-story-lock') {
        const next: PokerLiveRoomView = {
          ...current,
          version: current.version + 1,
          stories: current.stories.map((story) =>
            story.id === command.storyId ? { ...story, locked: command.locked } : story,
          ),
        };
        setRoom(next);
        return { ok: true, room: next };
      }
      return { ok: true, room: current };
    });

    render(() => <PokerWorkspace room={room()} online={['alex']} status="live" onUnavailable={vi.fn()} onChange={change} />);

    const queue = screen.getByRole('list', { name: 'Story queue' });
    const [unlockedRow, lockedRow] = within(queue).getAllByRole('listitem');
    const lockedSelect = within(lockedRow).getByRole('button', { name: 'Select Locked Story' });
    const unlockBtn = within(lockedRow).getByRole('button', { name: 'Unlock Locked Story' });
    const unlockedLockBtn = within(unlockedRow).getByRole('button', { name: 'Lock Unlocked Story' });

    expect(unlockBtn).not.toHaveAttribute('data-wiggling');

    // Clicking Select on the locked Story triggers the wiggle on its Unlock button without selecting.
    fireEvent.click(lockedSelect);
    flush();
    expect(change).not.toHaveBeenCalled();
    expect(unlockBtn).toHaveAttribute('data-wiggling', 'true');
    expect(unlockedLockBtn).not.toHaveAttribute('data-wiggling');

    // Clears after the fallback duration (covers prefers-reduced-motion where animationend does not fire).
    vi.advanceTimersByTime(400);
    flush();
    expect(unlockBtn).not.toHaveAttribute('data-wiggling');

    // Re-triggering and completing via animationend clears immediately.
    fireEvent.click(lockedSelect);
    flush();
    expect(unlockBtn).toHaveAttribute('data-wiggling', 'true');
    fireEvent.animationEnd(unlockBtn);
    flush();
    expect(unlockBtn).not.toHaveAttribute('data-wiggling');

    // Unlocking the Story while wiggling clears the wiggle state.
    fireEvent.click(lockedSelect);
    flush();
    expect(unlockBtn).toHaveAttribute('data-wiggling', 'true');
    fireEvent.click(unlockBtn);
    await vi.runAllTimersAsync();
    flush();
    expect(within(lockedRow).getByRole('button', { name: 'Lock Locked Story' })).not.toHaveAttribute('data-wiggling');
  } finally {
    vi.useRealTimers();
  }
});

test('clicking Cancel during an in-flight Story title save discards the pending session', async () => {
  const facilitator = { id: 'alex', displayName: 'Alex', isFacilitator: true };
  const room: PokerLiveRoomView = {
    closed: false,
    id: 'room',
    name: 'Poker Room',
    version: 1,
    viewer: facilitator,
    participants: [facilitator],
    stories: [{ id: 's1', title: 'Checkout flow', status: 'pending', locked: false }],
    activeStoryId: null,
    deck: FIBONACCI_DECK,
    deckType: 'fibonacci',
    round: null,
  };
  const pending = Promise.withResolvers<PokerResult>();
  const change = vi.fn(async () => pending.promise);

  render(() => (
    <PokerWorkspace
      room={room}
      online={['alex']}
      status="live"
      onUnavailable={vi.fn()}
      onChange={change}
    />
  ));

  const queue = screen.getByRole('list', { name: 'Story queue' });
  const row = within(queue).getAllByRole('listitem')[0];
  fireEvent.dblClick(within(row).getByText('Checkout flow'));
  flush();

  const input = await within(row).findByRole('textbox', { name: 'Edit Story title' }) as HTMLInputElement;
  fireEvent.input(input, { target: { value: 'Updated checkout' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  flush();
  expect(change).toHaveBeenCalledTimes(1);

  const cancelButton = within(row).getByRole('button', { name: 'Cancel Story title edit' });
  expect(cancelButton).not.toBeDisabled();
  fireEvent.click(cancelButton);
  flush();
  expect(within(row).queryByRole('textbox', { name: 'Edit Story title' })).toBeNull();

  // Reopen and resolve the earlier in-flight save with an error; the reopened session stays clean.
  fireEvent.dblClick(within(row).getByText('Checkout flow'));
  flush();
  pending.resolve({ ok: false, code: 'STORY_LOCKED', message: 'Stale error' });
  await Promise.resolve();
  flush();
  expect(within(row).getByRole('textbox', { name: 'Edit Story title' })).toBeInTheDocument();
  expect(within(row).queryByRole('alert')).toBeNull();
});
