import { captureArtifact, expectNoDiagnostics } from '@solidjs/diagnostics';
import { createRoot, createSignal, flush, untrack } from 'solid-js';
import { afterEach, describe, expect, it } from 'vitest';

import { createBoardController } from './board-controller';
import { createFakeBoardDispatcher, makeBoardView } from './board-fixtures';
import type { BoardLiveMessage } from './board-live-protocol';
import type { BoardEvent, BoardViewDTO, CardViewDTO, ColumnDTO } from './board-types';
import type { LiveTransport } from './live-stream';
import {
  createBoardProjection,
  formatMatchCountSummary,
  projectBoardView,
  type BoardProjectionInputs,
  type BoardQuickFilter,
  type BoardSortMode,
  type BoardViewProjection,
} from './board-view';

function makeColumn(overrides?: Partial<ColumnDTO>): ColumnDTO {
  return {
    id: 'col_1',
    title: 'Went Well',
    accent: 'sage',
    position: 0,
    isActionColumn: false,
    cardCount: 0,
    ...overrides,
  };
}

function makeCard(overrides?: Partial<CardViewDTO>): CardViewDTO {
  return {
    position: 0,
    id: 'card_1',
    columnId: 'col_1',
    content: 'Fast deploys',
    redacted: false,
    isMine: false,
    isActionItem: false,
    actionDone: false,
    actionOwner: '',
    votes: 0,
    myVotes: 0,
    reactions: {},
    myReactions: [],
    commentCount: 0,
    comments: [],
    createdAt: 1_000,
    updatedAt: 1_000,
    ...overrides,
  };
}

function makeBoard(overrides?: {
  columns?: ColumnDTO[];
  cards?: CardViewDTO[];
  blindVoting?: boolean;
}): Pick<BoardViewDTO, 'columns' | 'cards' | 'blindVoting'> {
  return {
    columns: overrides?.columns ?? [
      makeColumn({ id: 'col_1', title: 'Went Well', position: 0 }),
      makeColumn({ id: 'col_2', title: 'To Improve', position: 1 }),
    ],
    cards: overrides?.cards ?? [],
    blindVoting: overrides?.blindVoting ?? false,
  };
}

function columnView(view: BoardViewProjection, columnId: string) {
  return view.columnViews.find((entry) => entry.id === columnId);
}

describe('projectBoardView', () => {
  it('matches Card content and comments without changing the full Column list', () => {
    const board = makeBoard({
      cards: [
        makeCard({ id: 'a', content: 'Deploy faster' }),
        makeCard({ id: 'b', content: 'Release checklist', comments: [
          { id: 'comment', cardId: 'b', content: 'Deploy today', isMine: true, createdAt: 10 },
        ] }),
        makeCard({ id: 'c', content: 'Run tests' }),
      ],
    });
    const view = projectBoardView(board, { query: '  DEPLOY ', filter: 'all', sortMode: 'newest' });
    expect(view.normalizedQuery).toBe('deploy');
    expect(view.matchedCardCount).toBe(2);
    expect(view.totalCardCount).toBe(3);
    expect(view.columnViews[0].cards.map((card) => card.id)).toEqual(['a', 'b']);
    expect(view.columnViews[0].allCards.map((card) => card.id)).toEqual(['a', 'b', 'c']);
    expect(view.columnViews[1].cards).toEqual([]);
  });

  it('orders by shared position then newest creation time in Custom mode', () => {
    const board = makeBoard({ cards: [
      makeCard({ id: 'last', position: 1, createdAt: 300 }),
      makeCard({ id: 'second', position: 0, createdAt: 100 }),
      makeCard({ id: 'first', position: 0, createdAt: 200 }),
    ] });
    const view = projectBoardView(board, { sortMode: 'custom', query: '', filter: 'all' });
    expect(view.columnViews[0].cards.map(card => card.id)).toEqual(['first', 'second', 'last']);
  });

  it('never matches redacted Cards by hidden content or comments during Private Mode', () => {
    const board = makeBoard({
      cards: [
        makeCard({
          id: 'c_mine',
          content: 'My visible secret note',
          isMine: true,
          redacted: false,
        }),
        makeCard({
          id: 'c_redacted',
          content: 'secret leaked text',
          redacted: true,
          isMine: false,
          comments: [
            {
              id: 'cm_hidden',
              cardId: 'c_redacted',
              content: 'secret hidden comment',
              isMine: false,
              createdAt: 2_000,
            },
          ],
          commentCount: 1,
        }),
      ],
    });

    const result = projectBoardView(board, {
      query: 'secret',
      filter: 'all',
      sortMode: 'newest',
    });
    expect(result.matchedCardCount).toBe(1);
    expect(columnView(result, 'col_1')?.cards.map((item) => item.id)).toEqual(['c_mine']);
  });

  it('sorts by Votes with newest first on ties and falls back to newest during Blind Voting', () => {
    const board = makeBoard({ cards: [
      makeCard({ id: 'old', votes: 3, createdAt: 1 }),
      makeCard({ id: 'new', votes: 1, createdAt: 3 }),
      makeCard({ id: 'mid', votes: 3, createdAt: 2 }),
    ] });
    const ids = (sortMode: BoardSortMode) => projectBoardView(board, {
      query: '', filter: 'all', sortMode,
    }).columnViews[0].cards.map((card) => card.id);
    expect(ids('oldest')).toEqual(['old', 'mid', 'new']);
    expect(ids('newest')).toEqual(['new', 'mid', 'old']);
    expect(ids('most-voted')).toEqual(['mid', 'old', 'new']);
    board.blindVoting = true;
    expect(ids('most-voted')).toEqual(['new', 'mid', 'old']);
  });

  it('combines search and Quick Filters with the viewer’s own Votes', () => {
    const board = makeBoard({ blindVoting: true, cards: [
      makeCard({ id: 'mine', isMine: true, content: 'Review', votes: null }),
      makeCard({ id: 'voted', myVotes: 1, content: 'Review build', votes: null }),
      makeCard({ id: 'action', isActionItem: true, content: 'Review tasks', votes: null }),
      makeCard({ id: 'other', isActionItem: true, content: 'Build', votes: null }),
    ] });
    const ids = (filter: BoardQuickFilter) => projectBoardView(board, {
      query: 'review', filter, sortMode: 'newest',
    }).columnViews[0].cards.map((card) => card.id);
    expect(ids('mine')).toEqual(['mine']);
    expect(ids('voted')).toEqual(['voted']);
    expect(ids('action-items')).toEqual(['action']);
  });

  it('formats concise match count summaries', () => {
    expect(formatMatchCountSummary(1, 5, true)).toBe('1 match (1 of 5 cards)');
    expect(formatMatchCountSummary(0, 5, true)).toBe('0 matches (0 of 5 cards)');
    expect(formatMatchCountSummary(2, 1, false)).toBe('2 of 1 card');
    expect(formatMatchCountSummary(3, 8, false)).toBe('3 of 8 cards');
  });
});

describe('createBoardProjection (keyed projection)', () => {
  interface ProjectionHarness {
    emitMutation: (version: number, events: BoardEvent[]) => void;
    view: BoardViewProjection;
    setQuery: (query: string) => void;
    setFilter: (filter: BoardQuickFilter) => void;
    setSortMode: (mode: BoardSortMode) => void;
    dispose: () => void;
  }

  const mounted: Array<() => void> = [];

  afterEach(() => {
    while (mounted.length > 0) {
      mounted.pop()?.();
    }
  });

  /** Deliberate point-in-time reads: identity assertions ignore reactivity. */
  function read<T>(fn: () => T): T {
    return untrack(fn);
  }

  function setupProjection(initial: {
    cards?: CardViewDTO[];
  }): ProjectionHarness {
    const initialBoard = makeBoardView({
      cards: initial.cards ?? [],
    });
    let emitMessage: ((message: BoardLiveMessage) => void) | undefined;
    const liveTransport: LiveTransport = {
      connect(_path, handlers) {
        emitMessage = (message) => handlers.onMessage(JSON.stringify(message));
        return { ping() {}, close() {} };
      },
    };
    const { dispatchCommand } = createFakeBoardDispatcher(initialBoard);

    let harness!: ProjectionHarness;
    const dispose = createRoot((disposeRoot) => {
      const controller = createBoardController({
        board: () => initialBoard,
        dispatchCommand,
        liveTransport,
      });
      const [query, setQuery] = createSignal('');
      const [filter, setFilter] = createSignal<BoardQuickFilter>('all');
      const [sortMode, setSortMode] = createSignal<BoardSortMode>('newest');
      const inputs: BoardProjectionInputs = { query, filter, sortMode };
      const view = createBoardProjection(controller.board, inputs);
      harness = {
        emitMutation(version, events) {
          emitMessage?.({ type: 'board:mutation', version, events });
        },
        view,
        setQuery,
        setFilter,
        setSortMode,
        dispose: disposeRoot,
      };
      return disposeRoot;
    });
    flush();
    mounted.push(dispose);
    return harness;
  }

  function makeStoreCard(overrides?: Partial<CardViewDTO>): CardViewDTO {
    return makeCard({ isMine: true, ...overrides });
  }

  it('preserves Card identity across whole-Card upserts', () => {
    const card = makeStoreCard({ content: 'Initial' });
    const { emitMutation, view } = setupProjection({ cards: [card] });
    const before = read(() => view.columnViews[0].cards[0]);
    emitMutation(2, [{ type: 'card:upserted', version: 2, card: { ...card, content: 'Edited' } }]);
    flush();
    expect(read(() => view.columnViews[0].cards[0])).toBe(before);
    expect(read(() => view.columnViews[0].cards[0].content)).toBe('Edited');
  });

  it('reorders stream items by key on sort changes so surviving rows keep their proxies', () => {
    const cardOld = makeStoreCard({ id: 'card_old', content: 'A1', createdAt: 1_000, updatedAt: 1_000 });
    const cardMid = makeStoreCard({ id: 'card_mid', content: 'B1', createdAt: 2_000, updatedAt: 2_000 });
    const cardNew = makeStoreCard({ id: 'card_new', content: 'A2', createdAt: 3_000, updatedAt: 3_000 });
    const { emitMutation, view, setQuery, setSortMode } = setupProjection({
      cards: [cardOld, cardMid, cardNew],
    });

    const itemOld = read(() => view.columnViews[0].cards.find((item) => item.id === 'card_old'));
    const itemMid = read(() => view.columnViews[0].cards.find((item) => item.id === 'card_mid'));
    const itemNew = read(() => view.columnViews[0].cards.find((item) => item.id === 'card_new'));

    // Sort reorder: keyed matching moves the rows instead of re-creating them.
    setSortMode('oldest');
    flush();
    expect(read(() => view.columnViews[0].cards.map((item) => item.id))).toEqual([
      'card_old',
      'card_mid',
      'card_new',
    ]);
    setSortMode('newest');
    flush();
    expect(read(() => view.columnViews[0].cards.map((item) => item.id))).toEqual([
      'card_new',
      'card_mid',
      'card_old',
    ]);
    expect(read(() => view.columnViews[0].cards[0]) === itemNew).toBe(true);
    expect(read(() => view.columnViews[0].cards[1]) === itemMid).toBe(true);
    expect(read(() => view.columnViews[0].cards[2]) === itemOld).toBe(true);

    // Hide the middle Card: the survivors keep their item identity.
    setQuery('a');
    flush();
    expect(read(() => view.columnViews[0].cards.map((item) => item.id))).toEqual([
      'card_new',
      'card_old',
    ]);
    expect(
      read(() => view.columnViews[0].cards.find((item) => item.id === 'card_old')) === itemOld,
    ).toBe(true);
    expect(
      read(() => view.columnViews[0].cards.find((item) => item.id === 'card_new')) === itemNew,
    ).toBe(true);

    setQuery('');
    flush();
    expect(read(() => view.columnViews[0].cards.map((item) => item.id))).toEqual([
      'card_new',
      'card_mid',
      'card_old',
    ]);
    expect(
      read(() => view.columnViews[0].cards.find((item) => item.id === 'card_old')) === itemOld,
    ).toBe(true);
    expect(
      read(() => view.columnViews[0].cards.find((item) => item.id === 'card_new')) === itemNew,
    ).toBe(true);
    // Deleting the middle Card splices it out; its bucket slot is gone.
    emitMutation(2, [
      { type: 'card:deleted', version: 2, cardId: 'card_mid' },
    ]);
    flush();
    expect(read(() => view.columnViews[0].cards.map((item) => item.id))).toEqual([
      'card_new',
      'card_old',
    ]);
    expect(read(() => view.columnViews[0].totalCardCount)).toBe(2);
    expect(read(() => view.columnViews[0].cards[0]) === itemNew).toBe(true);
    expect(read(() => view.columnViews[0].cards[1]) === itemOld).toBe(true);
  });

  it('moves Cards between Column buckets on cross-Column upserts while Column buckets stay keyed', () => {
    const cardA = makeStoreCard({ id: 'card_a', content: 'Alpha', createdAt: 1_000, updatedAt: 1_000 });
    const cardB = makeStoreCard({ id: 'card_b', content: 'Beta', createdAt: 2_000, updatedAt: 2_000 });
    const { emitMutation, view } = setupProjection({ cards: [cardA, cardB] });

    const colView1 = read(() => view.columnViews[0]);
    const colView2 = read(() => view.columnViews[1]);

    emitMutation(2, [
      {
        type: 'card:upserted',
        version: 2,
        card: { ...cardA, columnId: 'col_2', content: 'Alpha moved' },
      },
    ]);
    flush();

    expect(read(() => view.columnViews[0]) === colView1).toBe(true);
    expect(read(() => view.columnViews[1]) === colView2).toBe(true);
    expect(read(() => view.columnViews[0].allCards.map((card) => card.id))).toEqual(['card_b']);
    expect(read(() => view.columnViews[1].cards.map((card) => card.id))).toEqual(['card_a']);
    expect(read(() => view.columnViews[0].totalCardCount)).toBe(1);
    expect(read(() => view.columnViews[1].totalCardCount)).toBe(1);
    // The flat Card list keeps every Card in board order.
    expect(read(() => view.cards.map((card) => card.id))).toEqual(['card_a', 'card_b']);
  });

  it('keeps totals and per-Column lists intact through mutations and filter changes', () => {
    const cardMine = makeStoreCard({ id: 'card_mine', content: 'My card', isMine: true, createdAt: 1_000, updatedAt: 1_000 });
    const cardOther = makeStoreCard({ id: 'card_other', position: 1, content: 'Their card', isMine: false, createdAt: 2_000, updatedAt: 2_000 });
    const { emitMutation, view, setFilter } = setupProjection({ cards: [cardMine, cardOther] });

    expect(read(() => view.matchedCardCount)).toBe(2);
    expect(read(() => view.totalCardCount)).toBe(2);
    expect(read(() => view.hasActiveFilter)).toBe(false);

    setFilter('mine');
    flush();
    expect(read(() => view.columnViews[0].cards.map((item) => item.id))).toEqual(['card_mine']);
    expect(read(() => view.columnViews[0].visibleCardCount)).toBe(1);
    expect(read(() => view.columnViews[0].totalCardCount)).toBe(2);
    // The per-Column Card list stays complete while filtered.
    expect(read(() => view.columnViews[0].allCards.map((card) => card.id))).toEqual([
      'card_mine',
      'card_other',
    ]);
    expect(read(() => view.matchedCardCount)).toBe(1);
    expect(read(() => view.hasActiveFilter)).toBe(true);

    // A new Card lands in the complete list and the stream while filtered.
    emitMutation(2, [
      {
        type: 'card:upserted',
        version: 2,
        card: makeStoreCard({ id: 'card_new', content: 'Fresh card', isMine: true, createdAt: 3_000, updatedAt: 3_000 }),
      },
    ]);
    flush();
    expect(read(() => view.columnViews[0].allCards.map((card) => card.id))).toEqual([
      'card_new',
      'card_mine',
      'card_other',
    ]);
    expect(read(() => view.columnViews[0].cards.map((item) => item.id))).toEqual([
      'card_new',
      'card_mine',
    ]);
    expect(read(() => view.totalCardCount)).toBe(3);
    expect(read(() => view.matchedCardCount)).toBe(2);
  });

  it('serves an empty view while no Board is mounted', () => {
    const view = createBoardProjection(() => null, {
      query: () => '',
      filter: () => 'all',
      sortMode: () => 'newest',
    });
    flush();
    expect(read(() => view.columnViews)).toEqual([]);
    expect(read(() => view.columns)).toEqual([]);
    expect(read(() => view.cards)).toEqual([]);
    expect(read(() => view.matchedCardCount)).toBe(0);
    expect(read(() => view.hasActiveFilter)).toBe(false);
  });

  it('runs whole-item upserts, filter, and sort changes with zero reactivity diagnostics', async () => {
    const { artifact } = await captureArtifact(
      () => {
        const cardA = makeStoreCard({ id: 'card_a', content: 'Alpha', createdAt: 1_000, updatedAt: 1_000 });
        const cardB = makeStoreCard({ id: 'card_b', content: 'Beta', createdAt: 2_000, updatedAt: 2_000 });
        const { emitMutation, view, setQuery, setFilter, setSortMode, dispose } = setupProjection({
          cards: [cardA, cardB],
        });

        try {
          expect(untrack(() => view.columnViews[0].cards.map((item) => item.id))).toEqual([
            'card_b',
            'card_a',
          ]);

          emitMutation(2, [
            { type: 'card:upserted', version: 2, card: { ...cardA, content: 'Alpha edited' } },
          ]);
          flush();
          setQuery('alph');
          flush();
          setFilter('mine');
          flush();
          setSortMode('oldest');
          flush();

          expect(untrack(() => view.columnViews[0].cards[0].content)).toBe('Alpha edited');
          expect(untrack(() => view.matchedCardCount)).toBe(1);
        } finally {
          dispose();
        }
      },
      { scenario: 'board-view-keyed-projection' },
    );
    expectNoDiagnostics(artifact);
  });
});
