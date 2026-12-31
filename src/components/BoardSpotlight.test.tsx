import { captureArtifact, expectNoDiagnostics } from '@solidjs/diagnostics';
import { cleanup, fireEvent, render, waitFor, within } from '@solidjs/testing-library';
import { settle } from '@ui-sdk/core/testing';
import { createSignal, flush } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeBoardView, makeCard } from '../lib/board-fixtures';
import type { CommentViewDTO } from '../lib/board-types';
import {
  TestBoardWorkspace,
  createTestBoardMutations,
} from '../lib/board-workspace-test-helper';
import BoardConfirmDialog from './BoardConfirmDialog';
import BoardSpotlight from './BoardSpotlight';

afterEach(() => {
  cleanup();
});

describe('<BoardSpotlight />', () => {
  it('renders an elevated Stage dialog with Card metadata, Blind Voting protection, and local Browse/Escape dismiss', async () => {
    const nowMs = Date.UTC(2026, 0, 1, 12, 10, 0);
    const cardA = makeCard({
      id: 'card_a',
      columnId: 'col_1',
      content: 'Check `deploy.sh` at https://example.com/runbook',
      isMine: true,
      isActionItem: true,
      actionDone: false,
      actionOwner: 'Platform',
      votes: 4,
      myVotes: 1,
      createdAt: nowMs - 5 * 60_000,
    });
    const cardB = makeCard({
      id: 'card_b',
      columnId: 'col_1',
      content: 'Second card in column',
      votes: 2,
      myVotes: 0,
      createdAt: nowMs - 2 * 60_000,
    });
    const board = makeBoardView({
      isFacilitator: true,
      isBlurred: false,
      blindVoting: false,
      cards: [cardA, cardB],
      facilitation: { myReady: false, readyCount: null, spotlight: cardA.id },
    });

    const [following, setFollowing] = createSignal(true);
    const onEnd = vi.fn();
    const onNavigateSpotlight = vi.fn();

    const { artifact } = await captureArtifact(async () => {
      const view = render(() => (
        <TestBoardWorkspace board={board} nowMs={nowMs}>
          <BoardSpotlight
            board={board}
            columnCards={[cardA, cardB]}
            following={following()}
            pending={false}
            onToggleFollowing={() => setFollowing((v) => !v)}
            onNavigateSpotlight={onNavigateSpotlight}
            onEnd={onEnd}
          />
        </TestBoardWorkspace>
      ));
      flush();

      const dialog = view.getByRole('dialog', { name: 'Spotlight' });
      expect(dialog).toHaveAttribute('aria-modal', 'true');
      expect(within(dialog).getByText('Went Well')).toBeInTheDocument();
      expect(within(dialog).getByText('1 of 2')).toBeInTheDocument();
      expect(within(dialog).getByRole('link', { name: 'https://example.com/runbook' })).toBeInTheDocument();
      expect(within(dialog).getByText('deploy.sh').tagName).toBe('CODE');
      expect(within(dialog).getByText('4 votes')).toBeInTheDocument();
      expect(within(dialog).getByText(/Action Item/)).toBeInTheDocument();
      expect(within(dialog).getByText('Platform')).toBeInTheDocument();
      expect(within(dialog).getByText('You')).toBeInTheDocument();
      expect(within(dialog).getByText('5m ago')).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'End spotlight' })).toBeInTheDocument();

      fireEvent.keyDown(dialog, { key: 'Escape' });
      await settle();
      flush();
      expect(onEnd).not.toHaveBeenCalled();
      expect(view.queryByRole('dialog', { name: 'Spotlight' })).toBeNull();

      const banner = view.getByRole('region', { name: 'Spotlight' });
      expect(within(banner).getByText(/Went Well/)).toBeInTheDocument();
      expect(within(banner).getByText(/deploy\.sh/)).toBeInTheDocument();
      fireEvent.click(within(banner).getByRole('button', { name: 'Return to spotlight' }));
      flush();
      expect(view.getByRole('dialog', { name: 'Spotlight' })).toBeInTheDocument();

      fireEvent.click(within(view.getByRole('dialog', { name: 'Spotlight' })).getByRole('button', { name: 'Browse board' }));
      await settle();
      flush();
      expect(view.queryByRole('dialog', { name: 'Spotlight' })).toBeNull();
      expect(view.getByRole('region', { name: 'Spotlight' })).toBeInTheDocument();
    }, { scenario: 'board-spotlight-stage-and-dismiss' });

    expectNoDiagnostics(artifact);
  });

  it('hides aggregate vote totals when Blind Voting is active', () => {
    const card = makeCard({
      id: 'card_blind',
      columnId: 'col_1',
      content: 'Blind voted topic',
      isActionItem: false,
      actionOwner: 'StaleOwner',
      votes: null,
      myVotes: 2,
    });
    const board = makeBoardView({
      isFacilitator: false,
      isBlurred: false,
      blindVoting: true,
      cards: [card],
      facilitation: { myReady: false, readyCount: null, spotlight: card.id },
    });

    const view = render(() => (
      <TestBoardWorkspace board={board}>
        <BoardSpotlight
          board={board}
          columnCards={[card]}
          following={true}
          pending={false}
          onToggleFollowing={() => {}}
          onNavigateSpotlight={() => {}}
          onEnd={() => {}}
        />
      </TestBoardWorkspace>
    ));
    flush();

    const dialog = view.getByRole('dialog', { name: 'Spotlight' });
    expect(within(dialog).queryByText(/\d+\s+votes?/i)).toBeNull();
    expect(within(dialog).queryByText('StaleOwner')).toBeNull();
    expect(within(dialog).getByText('2 yours')).toBeInTheDocument();
  });

  it('lets Facilitators step Previous/Next within the current Column via buttons and ArrowLeft/ArrowRight while ignoring arrows inside inputs', () => {
    const card1 = makeCard({ id: 'card_1', columnId: 'col_1', content: 'First card' });
    const card2 = makeCard({ id: 'card_2', columnId: 'col_1', content: 'Second card' });
    const card3 = makeCard({ id: 'card_3', columnId: 'col_1', content: 'Third card' });
    const [spotlightId, setSpotlightId] = createSignal(card1.id);
    const board = () => makeBoardView({
      isFacilitator: true,
      isBlurred: false,
      cards: [card1, card2, card3],
      facilitation: { myReady: false, readyCount: null, spotlight: spotlightId() },
    });
    const onNavigateSpotlight = vi.fn((cardId: string) => setSpotlightId(cardId));

    const view = render(() => (
      <TestBoardWorkspace board={board}>
        <BoardSpotlight
          board={board()}
          columnCards={[card1, card2, card3]}
          following={true}
          pending={false}
          onToggleFollowing={() => {}}
          onNavigateSpotlight={onNavigateSpotlight}
          onEnd={() => {}}
        />
      </TestBoardWorkspace>
    ));
    flush();

    const dialog = view.getByRole('dialog', { name: 'Spotlight' });
    const prevBtn = () => within(dialog).getByRole('button', { name: /Previous/i });
    const nextBtn = () => within(dialog).getByRole('button', { name: /Next/i });

    expect(prevBtn()).toBeDisabled();
    expect(nextBtn()).toBeEnabled();
    expect(within(dialog).getByText('1 of 3')).toBeInTheDocument();

    fireEvent.click(nextBtn());
    flush();
    expect(onNavigateSpotlight).toHaveBeenCalledWith('card_2');
    expect(within(dialog).getByText('Second card')).toBeInTheDocument();
    expect(within(dialog).getByText('2 of 3')).toBeInTheDocument();
    expect(prevBtn()).toBeEnabled();
    expect(nextBtn()).toBeEnabled();

    const commentBox = within(dialog).getByLabelText('Comment');
    fireEvent.keyDown(commentBox, { key: 'ArrowRight' });
    flush();
    expect(onNavigateSpotlight).toHaveBeenCalledTimes(1);

    nextBtn().focus();
    fireEvent.click(nextBtn());
    flush();
    expect(onNavigateSpotlight).toHaveBeenLastCalledWith('card_3');
    expect(within(dialog).getByText('Third card')).toBeInTheDocument();
    expect(within(dialog).getByText('3 of 3')).toBeInTheDocument();
    expect(nextBtn()).toBeDisabled();
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowLeft' });
    flush();
    expect(onNavigateSpotlight).toHaveBeenLastCalledWith('card_2');
    expect(within(dialog).getByText('2 of 3')).toBeInTheDocument();

    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    flush();
    expect(onNavigateSpotlight).toHaveBeenLastCalledWith('card_3');
  });

  it('hides Facilitator-only controls from Participants and supports live reactions and comments inside the Stage', async () => {
    const nowMs = Date.UTC(2026, 0, 1, 12, 10, 0);
    const myComment: CommentViewDTO = {
      id: 'comment_1',
      cardId: 'card_1',
      content: 'Great point!',
      isMine: true,
      createdAt: nowMs - 60_000,
    };
    const card1 = makeCard({
      id: 'card_1',
      columnId: 'col_1',
      content: 'Participant interactive stage',
      reactions: { '👍': 1 },
      myReactions: [],
      commentCount: 1,
      comments: [myComment],
    });
    const card2 = makeCard({ id: 'card_2', columnId: 'col_1', content: 'Another card' });
    const board = makeBoardView({
      isFacilitator: false,
      isBlurred: false,
      cards: [card1, card2],
      facilitation: { myReady: false, readyCount: null, spotlight: card1.id },
    });
    const actions = createTestBoardMutations();
    const onNavigateSpotlight = vi.fn();

    const { artifact } = await captureArtifact(async () => {
      const view = render(() => (
        <TestBoardWorkspace board={board} nowMs={nowMs} actions={actions}>
          <BoardSpotlight
            board={board}
            columnCards={[card1, card2]}
            following={true}
            pending={false}
            onToggleFollowing={() => {}}
            onNavigateSpotlight={onNavigateSpotlight}
            onEnd={() => {}}
          />
          <BoardConfirmDialog />
        </TestBoardWorkspace>
      ));
      flush();

      const dialog = view.getByRole('dialog', { name: 'Spotlight' });
      expect(within(dialog).queryByRole('button', { name: /Previous/i })).toBeNull();
      expect(within(dialog).queryByRole('button', { name: /Next/i })).toBeNull();
      expect(within(dialog).queryByRole('button', { name: 'End spotlight' })).toBeNull();

      fireEvent.keyDown(dialog, { key: 'ArrowRight' });
      flush();
      expect(onNavigateSpotlight).not.toHaveBeenCalled();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Reactions: 1 total' }));
      flush();
      fireEvent.click(within(dialog).getByRole('button', { name: '👍 1 reaction' }));
      await Promise.resolve();
      expect(actions.toggleReaction).toHaveBeenCalledWith('card_1', '👍');

      const commentBox = within(dialog).getByLabelText('Comment') as HTMLTextAreaElement;
      commentBox.value = 'Let us follow up tomorrow';
      fireEvent.input(commentBox);
      flush();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Post comment' }));
      await Promise.resolve();
      expect(actions.createComment).toHaveBeenCalledWith('card_1', 'Let us follow up tomorrow');

      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
      flush();
      const alertDialog = view.getByRole('alertdialog');
      fireEvent.click(within(alertDialog).getByRole('button', { name: 'Delete comment' }));
      await waitFor(() => {
        expect(actions.deleteComment).toHaveBeenCalledWith('card_1', 'comment_1');
      });
    }, { scenario: 'board-spotlight-participant-interactions' });

    expectNoDiagnostics(artifact);
  });

  it('deletes the original Card comment when the Spotlight switches Cards before confirmation', async () => {
    const nowMs = Date.UTC(2026, 0, 1, 12, 10, 0);
    const card1 = makeCard({
      id: 'card_1',
      columnId: 'col_1',
      content: 'First card',
      commentCount: 1,
      comments: [{
        id: 'comment_1',
        cardId: 'card_1',
        content: 'First comment',
        isMine: true,
        createdAt: nowMs - 60_000,
      }],
    });
    const card2 = makeCard({
      id: 'card_2',
      columnId: 'col_1',
      content: 'Second card',
      commentCount: 1,
      comments: [{
        id: 'comment_2',
        cardId: 'card_2',
        content: 'Second comment',
        isMine: true,
        createdAt: nowMs - 30_000,
      }],
    });
    const [spotlightId, setSpotlightId] = createSignal(card1.id);
    const board = () => makeBoardView({
      isFacilitator: false,
      isBlurred: false,
      cards: [card1, card2],
      facilitation: { myReady: false, readyCount: null, spotlight: spotlightId() },
    });
    const actions = createTestBoardMutations();

    const view = render(() => (
      <TestBoardWorkspace board={board} nowMs={nowMs} actions={actions}>
        <BoardSpotlight
          board={board()}
          columnCards={[card1, card2]}
          following={true}
          pending={false}
          onToggleFollowing={() => {}}
          onNavigateSpotlight={() => {}}
          onEnd={() => {}}
        />
        <BoardConfirmDialog />
      </TestBoardWorkspace>
    ));
    flush();

    const dialog = view.getByRole('dialog', { name: 'Spotlight' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    flush();
    const alertDialog = view.getByRole('alertdialog');

    setSpotlightId(card2.id);
    flush();
    expect(within(dialog).getByText('Second comment')).toBeInTheDocument();

    fireEvent.click(within(alertDialog).getByRole('button', { name: 'Delete comment' }));
    await waitFor(() => {
      expect(actions.deleteComment).toHaveBeenCalledWith('card_1', 'comment_1');
    });
  });

  it('disables navigation and End spotlight while pending, hides Prev/Next for single-card columns, and resets unsent comment drafts on card switch', async () => {
    const card1 = makeCard({ id: 'card_1', columnId: 'col_1', content: 'Card one' });
    const card2 = makeCard({ id: 'card_2', columnId: 'col_1', content: 'Card two' });
    const [spotlightId, setSpotlightId] = createSignal<string | null>(card1.id);
    const [pending, setPending] = createSignal(false);
    const [columnCards, setColumnCards] = createSignal([card1, card2]);
    const onNavigateSpotlight = vi.fn((id: string) => setSpotlightId(id));
    const onToggleFollowing = vi.fn();
    const onEnd = vi.fn();

    const board = () => makeBoardView({
      isFacilitator: true,
      isBlurred: false,
      cards: columnCards(),
      facilitation: { myReady: false, readyCount: null, spotlight: spotlightId() },
    });

    const { artifact } = await captureArtifact(async () => {
      const view = render(() => (
        <TestBoardWorkspace board={board}>
          <BoardSpotlight
            board={board()}
            columnCards={columnCards()}
            following={true}
            pending={pending()}
            onToggleFollowing={onToggleFollowing}
            onNavigateSpotlight={onNavigateSpotlight}
            onEnd={onEnd}
          />
        </TestBoardWorkspace>
      ));
      flush();

      const dialog = view.getByRole('dialog', { name: 'Spotlight' });
      const commentBox = within(dialog).getByLabelText('Comment') as HTMLTextAreaElement;
      commentBox.value = 'Unsent draft on card 1';
      fireEvent.input(commentBox);
      flush();
      expect(commentBox.value).toBe('Unsent draft on card 1');

      setPending(true);
      flush();
      expect(within(dialog).getByRole('button', { name: /Next/i })).toBeDisabled();
      expect(within(dialog).getByRole('button', { name: 'End spotlight' })).toBeDisabled();
      fireEvent.keyDown(dialog, { key: 'ArrowRight' });
      flush();
      expect(onNavigateSpotlight).not.toHaveBeenCalled();

      setPending(false);
      flush();
      fireEvent.click(within(dialog).getByRole('button', { name: /Next/i }));
      flush();
      expect(onNavigateSpotlight).toHaveBeenCalledWith('card_2');
      expect((within(dialog).getByLabelText('Comment') as HTMLTextAreaElement).value).toBe('');

      fireEvent.click(within(dialog).getByRole('button', { name: 'Close spotlight' }));
      flush();
      expect(onToggleFollowing).toHaveBeenCalledTimes(1);
      expect(onEnd).not.toHaveBeenCalled();

      setColumnCards([card1]);
      setSpotlightId(card1.id);
      flush();
      expect(within(dialog).queryByRole('button', { name: /Previous/i })).toBeNull();
      expect(within(dialog).queryByRole('button', { name: /Next/i })).toBeNull();

      setSpotlightId(null);
      await settle();
      flush();
      expect(view.queryByRole('dialog', { name: 'Spotlight' })).toBeNull();
      expect(view.queryByRole('region', { name: 'Spotlight' })).toBeNull();
    }, { scenario: 'board-spotlight-pending-single-and-clear' });

    expectNoDiagnostics(artifact);
  });
});
