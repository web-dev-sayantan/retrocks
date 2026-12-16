import { describe, expect, it } from 'vitest';

import { makeBoardView, makeCard } from './board-fixtures';
import { acceptsBoardDrop, buildBoardTransferLists, canGrabTransferItem } from './board-transfer';
import { projectBoardView } from './board-view';

describe('Card transfers', () => {
  const card = makeCard({ id: 'mine' });
  const peer = makeCard({ id: 'peer', isMine: false });
  const board = makeBoardView({ isFacilitator: false, cards: [card, peer] });

  it('allows moving your own Card between Columns and returning it to its source', () => {
    expect(canGrabTransferItem(board, 'mine')).toBe(true);
    expect(acceptsBoardDrop(board, 'mine', 'col_2')).toBe(true);
    expect(acceptsBoardDrop(board, 'mine', 'col_1')).toBe(true);
    expect(acceptsBoardDrop(board, 'mine', 'peer')).toBe(false);
    expect(acceptsBoardDrop(board, 'mine', 'missing')).toBe(false);
    expect(acceptsBoardDrop(board, 'missing', 'col_1')).toBe(false);
    expect(canGrabTransferItem(null, 'mine')).toBe(false);
  });

  it('checks authorship, Private Mode, and Locked state at pickup and release', () => {
    const facilitator = { ...board, isFacilitator: true };
    expect(canGrabTransferItem(board, 'peer')).toBe(true);
    expect(canGrabTransferItem({ ...board, columns: board.columns.slice(0, 1) }, 'peer')).toBe(true);
    expect(acceptsBoardDrop(board, 'peer', 'col_2')).toBe(true);
    expect(canGrabTransferItem(facilitator, 'peer')).toBe(true);
    expect(acceptsBoardDrop(facilitator, 'peer', 'col_2')).toBe(true);
    for (const changed of [
      { ...facilitator, isBlurred: true },
      { ...facilitator, isLocked: true },
      { ...facilitator, cards: [{ ...peer, redacted: true }] },
      { ...facilitator, cards: [{ ...peer, pending: true }] },
      { ...facilitator, cards: [] },
    ]) {
      expect(canGrabTransferItem(changed, 'peer')).toBe(false);
      expect(acceptsBoardDrop(changed, 'peer', 'col_2')).toBe(false);
    }
  });

  it('lists only visible Cards in display order and keeps empty Columns available', () => {
    const view = projectBoardView({
      ...board, cards: [card, peer, makeCard({ id: 'older', createdAt: 1 })],
    }, { query: '', filter: 'mine', sortMode: 'oldest' });
    expect(buildBoardTransferLists(view)).toEqual({
      col_1: ['older', 'mine'], col_2: [], col_3: [],
    });
    expect(buildBoardTransferLists(null)).toEqual({});
  });
});
