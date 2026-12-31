import { captureArtifact, expectNoDiagnostics } from '@solidjs/diagnostics';
import { cleanup, fireEvent, render, waitFor, within } from '@solidjs/testing-library';
import { settle } from '@ui-sdk/core/testing';
import { createSignal, flush } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { BoardMutationResult } from '../lib/board-controller';
import { makeBoardView, makeCard } from '../lib/board-fixtures';
import type { ColumnDTO, CommentViewDTO } from '../lib/board-types';
import {
  TestBoardWorkspace,
  createTestBoardMutations,
} from '../lib/board-workspace-test-helper';
import BoardConfirmDialog from './BoardConfirmDialog';
import CardDetailDrawer from './CardDetailDrawer';

afterEach(() => {
  cleanup();
});

describe('<CardDetailDrawer />', () => {
  it('reads ambient workspace state and emits Action Item, reaction, and comment mutations through narrowed props', async () => {
    const nowMs = Date.UTC(2026, 0, 1, 12, 10, 0);
    const myComment: CommentViewDTO = {
      id: 'comment_1',
      cardId: 'card_1',
      content: 'Let us automate this check.',
      isMine: true,
      createdAt: nowMs - 2 * 60_000,
    };
    const card = makeCard({
      id: 'card_1',
      columnId: 'col_1',
      content: 'Automate release checklist',
      isMine: true,
      isActionItem: true,
      actionDone: false,
      actionOwner: 'Platform',
      reactions: { '👍': 1 },
      myReactions: [],
      commentCount: 1,
      comments: [myComment],
      createdAt: nowMs - 10 * 60_000,
      updatedAt: nowMs - 10 * 60_000,
    });
    const board = makeBoardView({ isFacilitator: true, cards: [card] });
    const actions = createTestBoardMutations();

    const { getByLabelText, getByRole, getByText } = render(() => (
      <TestBoardWorkspace board={board} nowMs={nowMs} actions={actions}>
        <CardDetailDrawer
          card={card}
          isOpen={true}
          side="right"
          onClose={() => {}}
          onExit={() => {}}
          restoreFocusTarget={() => undefined}
        />
        <BoardConfirmDialog />
      </TestBoardWorkspace>
    ));
    flush();

    expect(getByRole('heading', { name: 'Went Well' })).toBeInTheDocument();
    expect(getByText('Automate release checklist')).toBeInTheDocument();
    expect(getByText('10m ago')).toBeInTheDocument();
    expect(getByText('Let us automate this check.')).toBeInTheDocument();

    // Toggle reaction via workspace action
    fireEvent.click(getByRole('button', { name: 'Reactions: 1 total' }));
    flush();
    fireEvent.click(getByRole('button', { name: '👍 1 reaction' }));
    await Promise.resolve();
    expect(actions.toggleReaction).toHaveBeenCalledWith('card_1', '👍');

    // Toggle Action Item Done
    fireEvent.click(getByRole('checkbox', { name: 'Done' }));
    await Promise.resolve();
    expect(actions.updateActionItem).toHaveBeenCalledWith('card_1', { actionDone: true });

    // Post a new comment
    const commentBox = getByLabelText('Comment') as HTMLTextAreaElement;
    commentBox.value = 'Added to sprint backlog';
    fireEvent.input(commentBox);
    flush();
    fireEvent.click(getByRole('button', { name: 'Post comment' }));
    await Promise.resolve();
    expect(actions.createComment).toHaveBeenCalledWith('card_1', 'Added to sprint backlog');

    // Delete comment via confirmation dialog
    fireEvent.click(getByRole('button', { name: 'Delete' }));
    flush();
    const alertDialog = getByRole('alertdialog');
    fireEvent.click(within(alertDialog).getByRole('button', { name: 'Delete comment' }));
    await waitFor(() => {
      expect(actions.deleteComment).toHaveBeenCalledWith('card_1', 'comment_1');
    });
  });

  it.each(['right', 'bottom'] as const)(
    'keeps the reaction picker in the %s drawer and restores focus on Escape',
    async (side) => {
      const card = makeCard({ id: 'card_1' });
      const board = makeBoardView({ cards: [card] });
      const onClose = vi.fn();
      const view = render(() => (
        <TestBoardWorkspace board={board}>
          <CardDetailDrawer
            card={card}
            isOpen={true}
            side={side}
            onClose={onClose}
            onExit={() => {}}
            restoreFocusTarget={() => undefined}
          />
        </TestBoardWorkspace>
      ));
      flush();
      await settle();

      const drawer = view.getByRole('dialog', { name: 'Card details' });
      const trigger = within(drawer).getByRole('button', { name: 'Add reaction' });
      fireEvent.click(trigger);
      flush();

      const picker = within(drawer).getByRole('group', { name: 'Choose a reaction' });
      expect(drawer).not.toContainElement(picker.closest('[popover]'));
      const reaction = within(picker).getByRole('button', { name: '🎉' });
      reaction.focus();
      expect(reaction).toHaveFocus();

      fireEvent.keyDown(reaction, { key: 'Escape' });
      await settle();
      flush();
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(trigger).toHaveFocus();
      expect(onClose).not.toHaveBeenCalled();
    },
  );

  it('posts once on plain Enter and leaves IME confirmation and Shift+Enter unsubmitted', async () => {
    const card = makeCard({ id: 'card_1' });
    const board = makeBoardView({ cards: [card] });
    const actions = createTestBoardMutations();
    const { getByLabelText } = render(() => (
      <TestBoardWorkspace board={board} actions={actions}>
        <CardDetailDrawer
          card={card}
          isOpen={true}
          side="right"
          onClose={() => {}}
          onExit={() => {}}
          restoreFocusTarget={() => undefined}
        />
      </TestBoardWorkspace>
    ));
    flush();

    const composer = getByLabelText<HTMLTextAreaElement>('Comment');
    fireEvent.input(composer, { target: { value: '確認済み' } });
    flush();

    expect(fireEvent.keyDown(composer, { key: 'Enter', shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(composer, { key: 'Enter', isComposing: true })).toBe(true);
    expect(actions.createComment).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(composer, { key: 'Enter', keyCode: 229 })).toBe(true);
    expect(actions.createComment).not.toHaveBeenCalled();

    expect(fireEvent.keyDown(composer, { key: 'Enter' })).toBe(false);
    await waitFor(() => expect(composer).toHaveValue(''));
    expect(actions.createComment).toHaveBeenCalledExactlyOnceWith('card_1', '確認済み');
  });

  it('reacts to Locked, Facilitator, Private Mode, and column updates without remounting', () => {
    const nowMs = Date.UTC(2026, 0, 1, 12, 10, 0);
    const initialBoard = makeBoardView({ isFacilitator: true });
    const peerComment: CommentViewDTO = {
      id: 'comment_peer',
      cardId: 'card_1',
      content: 'Peer observation',
      isMine: false,
      createdAt: nowMs - 60_000,
    };
    const card = makeCard({
      id: 'card_1',
      columnId: 'col_1',
      content: 'Follow up on flaky test',
      isMine: true,
      isActionItem: true,
      actionDone: false,
      actionOwner: 'QA',
      commentCount: 1,
      comments: [peerComment],
      createdAt: nowMs - 5 * 60_000,
      updatedAt: nowMs - 5 * 60_000,
    });

    const [isLocked, setIsLocked] = createSignal(false);
    const [isFacilitator, setIsFacilitator] = createSignal(true);
    const [isBlurred, setIsBlurred] = createSignal(false);
    const [columns, setColumns] = createSignal<readonly ColumnDTO[]>(initialBoard.columns);

    const { getByLabelText, getByRole, queryByLabelText, queryByRole } = render(() => (
      <TestBoardWorkspace
        columns={columns}
        isFacilitator={isFacilitator}
        isLocked={isLocked}
        isBlurred={isBlurred}
        nowMs={nowMs}
      >
        <CardDetailDrawer
          card={card}
          isOpen={true}
          side="right"
          onClose={() => {}}
          onExit={() => {}}
          restoreFocusTarget={() => undefined}
        />
      </TestBoardWorkspace>
    ));
    flush();

    const drawer = getByRole('dialog', { name: 'Card details' });
    expect(getByRole('heading', { name: 'Went Well' })).toBeInTheDocument();
    expect(queryByLabelText('Comment')).toBeInTheDocument();
    expect(queryByRole('button', { name: 'Delete' })).toBeInTheDocument();

    // Renaming the column in workspace context updates the drawer header reactively
    setColumns([
      { ...initialBoard.columns[0], title: 'Highlights' },
      ...initialBoard.columns.slice(1),
    ]);
    flush();
    expect(getByRole('heading', { name: 'Highlights' })).toBeInTheDocument();
    expect(getByRole('dialog', { name: 'Card details' })).toBe(drawer);

    // Private Mode revokes Facilitator delete on another participant's comment
    setIsBlurred(true);
    flush();
    expect(queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();

    // Revealing restores Facilitator delete
    setIsBlurred(false);
    flush();
    expect(queryByRole('button', { name: 'Delete' })).toBeInTheDocument();

    // Locking hides comment composer and disables Action Item flag toggle,
    // while Facilitator can still follow up on Done and Owner
    setIsLocked(true);
    flush();
    expect(queryByLabelText('Comment')).not.toBeInTheDocument();
    expect(getByRole('checkbox', { name: 'Action Item' })).toBeDisabled();
    expect(getByRole('checkbox', { name: 'Done' })).not.toBeDisabled();
    expect(getByLabelText('Action owner')).not.toBeDisabled();
    expect(getByRole('dialog', { name: 'Card details' })).toBe(drawer);

    // Non-facilitator cannot edit Action Item follow-up while Locked
    setIsFacilitator(false);
    flush();
    expect(getByRole('checkbox', { name: 'Done' })).toBeDisabled();
    expect(getByLabelText('Action owner')).toBeDisabled();
    expect(getByRole('dialog', { name: 'Card details' })).toBe(drawer);
  });

  it('disables reactions, Action Item controls, and comment composer for optimistic pending Cards', () => {
    const pendingCard = makeCard({
      id: 'card_pending',
      columnId: 'col_1',
      content: 'Pending card details',
      isMine: true,
      pending: true,
      isActionItem: true,
      actionDone: false,
      actionOwner: 'Ops',
      reactions: { '👍': 1 },
      myReactions: ['👍'],
    });

    const { getByLabelText, getByRole, queryByLabelText, queryByRole } = render(() => (
      <TestBoardWorkspace isFacilitator={true}>
        <CardDetailDrawer
          card={pendingCard}
          isOpen={true}
          side="right"
          onClose={() => {}}
          onExit={() => {}}
          restoreFocusTarget={() => undefined}
        />
      </TestBoardWorkspace>
    ));
    flush();

    expect(queryByRole('button', { name: 'Add reaction' })).not.toBeInTheDocument();
    fireEvent.click(getByRole('button', { name: 'Reactions: 1 total' }));
    flush();
    expect(getByRole('button', { name: '👍 1 reaction' })).toBeDisabled();
    expect(getByRole('checkbox', { name: 'Action Item' })).toBeDisabled();
    expect(getByRole('checkbox', { name: 'Done' })).toBeDisabled();
    expect(getByLabelText('Action owner')).toBeDisabled();
    expect(queryByLabelText('Comment')).not.toBeInTheDocument();
  });

  it('invalidates stale Action Item owner saves on Card switch or close and retains failed drafts for retry', async () => {
    const cardA = makeCard({
      id: 'card_a',
      columnId: 'col_1',
      content: 'Card A',
      isActionItem: true,
      actionOwner: 'Platform',
    });
    const cardB = makeCard({
      id: 'card_b',
      columnId: 'col_1',
      content: 'Card B',
      isActionItem: true,
      actionOwner: 'Security',
    });
    const [activeCard, setActiveCard] = createSignal(cardA);
    const [isOpen, setIsOpen] = createSignal(true);
    const onClose = vi.fn(() => setIsOpen(false));
    const slowSaveA = Promise.withResolvers<BoardMutationResult>();
    const updateActionItem = vi
      .fn<() => Promise<BoardMutationResult>>()
      .mockImplementationOnce(() => slowSaveA.promise)
      .mockResolvedValueOnce({ ok: false, message: 'Could not update the Action Item.' })
      .mockResolvedValueOnce({ ok: true });
    const actions = createTestBoardMutations({ updateActionItem });

    const { getByLabelText, getByRole, queryByRole } = render(() => (
      <TestBoardWorkspace isFacilitator={true} actions={actions}>
        <CardDetailDrawer
          card={activeCard()}
          isOpen={isOpen()}
          side="right"
          onClose={onClose}
          onExit={() => {}}
          restoreFocusTarget={() => undefined}
        />
      </TestBoardWorkspace>
    ));
    flush();

    const ownerInput = getByLabelText('Action owner') as HTMLInputElement;
    expect(ownerInput).toHaveValue('Platform');

    // IME Enter does not commit
    fireEvent.input(ownerInput, { target: { value: 'Infra' } });
    flush();
    fireEvent.keyDown(ownerInput, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(ownerInput, { key: 'Enter', keyCode: 229 });
    flush();
    expect(updateActionItem).not.toHaveBeenCalled();

    // Start saving Card A's owner, then switch to Card B before it settles
    fireEvent.keyDown(ownerInput, { key: 'Enter' });
    expect(updateActionItem).toHaveBeenCalledWith('card_a', { actionOwner: 'Infra' });
    flush();
    const done = getByRole('checkbox', { name: 'Done' });
    expect(done).toBeEnabled();
    fireEvent.click(done);
    expect(updateActionItem).toHaveBeenCalledTimes(1);

    setActiveCard(cardB);
    flush();
    expect(ownerInput).toHaveValue('Security');

    // Stale failure from Card A must not show an error or overwrite Card B's owner
    slowSaveA.resolve({ ok: false, message: 'Stale error' });
    await slowSaveA.promise;
    await Promise.resolve();
    flush();
    expect(queryByRole('alert')).toBeNull();
    expect(ownerInput).toHaveValue('Security');
    expect(updateActionItem).toHaveBeenCalledTimes(1);

    // Failed save on Card B retains draft + shows alert, and retry succeeds
    fireEvent.input(ownerInput, { target: { value: '  AppSec  ' } });
    flush();
    fireEvent.keyDown(ownerInput, { key: 'Enter' });
    await waitFor(() => expect(getByRole('alert')).toHaveTextContent('Could not update the Action Item'));
    expect(ownerInput).toHaveValue('  AppSec  ');

    fireEvent.keyDown(ownerInput, { key: 'Enter' });
    await waitFor(() => expect(queryByRole('alert')).toBeNull());
    expect(updateActionItem).toHaveBeenLastCalledWith('card_b', { actionOwner: 'AppSec' });
    expect(ownerInput).toHaveValue('AppSec');

    // Escape on unchanged input still closes the drawer
    fireEvent.keyDown(ownerInput, { key: 'Escape' });
    flush();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('surfaces real server rejection messages for comment deletion and Action Item updates after pending clears with zero diagnostics', async () => {
    const { artifact } = await captureArtifact(async () => {
      const nowMs = Date.UTC(2026, 0, 1, 12, 10, 0);
      const comment1: CommentViewDTO = {
        id: 'comment_1',
        cardId: 'card_1',
        content: 'First comment',
        isMine: true,
        createdAt: nowMs - 2 * 60_000,
      };
      const comment2: CommentViewDTO = {
        id: 'comment_2',
        cardId: 'card_1',
        content: 'Second comment',
        isMine: true,
        createdAt: nowMs - 60_000,
      };
      const card = makeCard({
        id: 'card_1',
        columnId: 'col_1',
        content: 'Investigate latency',
        isMine: true,
        isActionItem: true,
        actionDone: false,
        actionOwner: 'Infra',
        commentCount: 2,
        comments: [comment1, comment2],
      });
      const board = makeBoardView({ isFacilitator: true, cards: [card] });
      const [commentPending, setCommentPending] = createSignal(false);
      const deleteComment = vi.fn(async () => {
        setCommentPending(true);
        await Promise.resolve();
        setCommentPending(false);
        return { ok: false as const, message: 'Comment was already removed.' };
      });
      const updateActionItem = vi
        .fn<() => Promise<BoardMutationResult>>()
        .mockResolvedValueOnce({ ok: false, message: 'Board was locked by Facilitator.' })
        .mockResolvedValueOnce({ ok: false, message: 'Owner tag rejected by policy.' })
        .mockResolvedValueOnce({ ok: false, message: 'Cannot unflag while locked.' });
      const actions = createTestBoardMutations({
        deleteComment,
        updateActionItem,
        isCommentPending: () => commentPending(),
      });

      const view = render(() => (
        <TestBoardWorkspace board={board} nowMs={nowMs} actions={actions}>
          <CardDetailDrawer
            card={card}
            isOpen={true}
            side="right"
            onClose={() => {}}
            onExit={() => {}}
            restoreFocusTarget={() => undefined}
          />
          <BoardConfirmDialog />
        </TestBoardWorkspace>
      ));
      flush();

      // Failed comment delete keeps its alert rendered on the target comment after pending clears
      const firstRow = view.getByText('First comment').closest('li')!;
      const secondRow = view.getByText('Second comment').closest('li')!;
      fireEvent.click(within(firstRow).getByRole('button', { name: 'Delete' }));
      flush();
      fireEvent.click(
        within(view.getByRole('alertdialog')).getByRole('button', { name: 'Delete comment' }),
      );
      await waitFor(() => {
        expect(within(firstRow).getByRole('alert')).toHaveTextContent('Comment was already removed.');
      });
      expect(within(firstRow).getByRole('button', { name: 'Delete' })).toBeEnabled();
      expect(within(secondRow).queryByRole('alert')).toBeNull();

      // Action Item done, owner, and flag failures surface real server messages (at most one Action Item alert)
      fireEvent.click(view.getByRole('checkbox', { name: 'Done' }));
      await waitFor(() => {
        expect(view.getByText('Board was locked by Facilitator.')).toHaveAttribute('role', 'alert');
      });

      const ownerInput = view.getByLabelText('Action owner');
      fireEvent.input(ownerInput, { target: { value: 'SRE' } });
      flush();
      fireEvent.keyDown(ownerInput, { key: 'Enter' });
      await waitFor(() => {
        expect(view.getByText('Owner tag rejected by policy.')).toHaveAttribute('role', 'alert');
      });

      fireEvent.click(view.getByRole('checkbox', { name: 'Action Item' }));
      await waitFor(() => {
        expect(view.getByText('Cannot unflag while locked.')).toHaveAttribute('role', 'alert');
      });
    }, { scenario: 'card-detail-drawer-inline-server-errors' });
    expectNoDiagnostics(artifact);
  });
});
