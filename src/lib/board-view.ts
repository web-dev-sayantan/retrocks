import { createMemo, createProjection, mapArray, type Store } from 'solid-js';

import type { BoardViewDTO, CardViewDTO, ColumnDTO } from './board-types';
import { cloneCardView, compareCustomOrder } from './board-types';

export type BoardSortMode = 'custom' | 'newest' | 'oldest' | 'most-voted';
export type BoardQuickFilter = 'all' | 'mine' | 'voted' | 'action-items';

export const BOARD_SORT_OPTIONS: readonly {
  value: BoardSortMode;
  label: string;
}[] = [
  { value: 'custom', label: 'Custom' },
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'most-voted', label: 'Most Voted' },
];

export const BOARD_QUICK_FILTERS: readonly {
  value: BoardQuickFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All' },
  { value: 'mine', label: 'Mine' },
  { value: 'voted', label: 'Voted' },
  { value: 'action-items', label: 'Action Items' },
];

export interface BoardViewFilterOptions {
  query: string;
  filter: BoardQuickFilter;
  sortMode: BoardSortMode;
}

export interface ColumnViewProjection {
  /** Column id — the reconcile key for this bucket. */
  id: string;
  column: ColumnDTO;
  /** Column deletion must account for Cards hidden by the current filter. */
  allCards: CardViewDTO[];
  cards: CardViewDTO[];
  visibleCardCount: number;
  totalCardCount: number;
}

export interface BoardViewProjection {
  /** Every Column DTO in board order — Column/Card move menus read these. */
  columns: ColumnDTO[];
  columnViews: ColumnViewProjection[];
  /** Every Card in board order — Action Items and open-detail lookups read these. */
  cards: CardViewDTO[];
  effectiveSortMode: BoardSortMode;
  hasActiveFilter: boolean;
  hasSearchQuery: boolean;
  normalizedQuery: string;
  totalCardCount: number;
  matchedCardCount: number;
}

export function normalizeSearchQuery(query: string): string {
  return query.trim().toLowerCase();
}

export function resolveEffectiveSortMode(
  sortMode: BoardSortMode,
  blindVoting: boolean,
): BoardSortMode {
  return sortMode === 'most-voted' && blindVoting ? 'newest' : sortMode;
}

export function cardMatchesSearch(
  card: CardViewDTO,
  normalizedQuery: string,
): boolean {
  if (normalizedQuery.length === 0) return true;
  if (card.redacted) return false;
  if (card.content.toLowerCase().includes(normalizedQuery)) return true;
  return card.comments.some((comment) =>
    comment.content.toLowerCase().includes(normalizedQuery),
  );
}

export function cardMatchesQuickFilter(
  card: CardViewDTO,
  filter: BoardQuickFilter,
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'mine':
      return card.isMine;
    case 'voted':
      return !card.redacted && card.myVotes > 0;
    case 'action-items':
      return !card.redacted && card.isActionItem;
  }
}

function compareCardsForSortMode(
  a: CardViewDTO,
  b: CardViewDTO,
  effectiveSortMode: BoardSortMode,
): number {
  if (effectiveSortMode === 'custom') return compareCustomOrder(a, b);
  if (effectiveSortMode === 'most-voted') {
    const voteDiff = (b.votes ?? 0) - (a.votes ?? 0);
    if (voteDiff !== 0) return voteDiff;
  }
  if (effectiveSortMode === 'oldest') {
    return a.createdAt - b.createdAt;
  }
  return b.createdAt - a.createdAt;
}

export function resolveSpotlightColumnCards(
  view: Pick<BoardViewProjection, 'columnViews' | 'effectiveSortMode'>,
  activeCard: CardViewDTO | null,
): CardViewDTO[] {
  if (!activeCard) return [];
  const bucket = view.columnViews.find((col) => col.id === activeCard.columnId);
  if (!bucket) return [activeCard];
  const visibleCards = bucket.cards.filter((card) => !card.redacted);
  const allNonRedacted = bucket.allCards.filter((card) => !card.redacted);
  const includesActive = visibleCards.some((card) => card.id === activeCard.id);
  if (includesActive && (visibleCards.length > 1 || allNonRedacted.length <= 1)) {
    return visibleCards;
  }
  return [...allNonRedacted].sort((a, b) =>
    compareCardsForSortMode(a, b, view.effectiveSortMode),
  );
}

export function projectBoardView(
  board: Pick<BoardViewDTO, 'columns' | 'cards' | 'blindVoting'>,
  options: BoardViewFilterOptions,
): BoardViewProjection {
  const normalizedQuery = normalizeSearchQuery(options.query);
  const hasSearchQuery = normalizedQuery.length > 0;
  const hasActiveFilter = hasSearchQuery || options.filter !== 'all';
  const effectiveSortMode = resolveEffectiveSortMode(
    options.sortMode,
    board.blindVoting,
  );

  const { columns, cards } = board;

  const cardsByColumn = Map.groupBy(cards, (card) => card.columnId);

  const columnViews: ColumnViewProjection[] = [];
  let matchedCardCount = 0;

  for (const column of columns) {
    const columnCards = cardsByColumn.get(column.id) ?? [];
    const visibleCards = columnCards.filter((card) =>
      cardMatchesQuickFilter(card, options.filter) && cardMatchesSearch(card, normalizedQuery),
    );
    visibleCards.sort((a, b) => compareCardsForSortMode(a, b, effectiveSortMode));

    const visibleCardCount = visibleCards.length;
    matchedCardCount += visibleCardCount;
    columnViews.push({
      id: column.id,
      column,
      allCards: columnCards,
      cards: visibleCards,
      visibleCardCount,
      totalCardCount: columnCards.length,
    });
  }

  return {
    columns,
    columnViews,
    cards,
    effectiveSortMode,
    hasActiveFilter,
    hasSearchQuery,
    normalizedQuery,
    totalCardCount: cards.length,
    matchedCardCount,
  };
}

/** Viewer-local reactive inputs to the Board projection. */
export interface BoardProjectionInputs {
  query: () => string;
  filter: () => BoardQuickFilter;
  sortMode: () => BoardSortMode;
}

const EMPTY_BOARD_VIEW: BoardViewProjection = {
  columns: [],
  columnViews: [],
  cards: [],
  effectiveSortMode: 'custom',
  hasActiveFilter: false,
  hasSearchQuery: false,
  normalizedQuery: '',
  totalCardCount: 0,
  matchedCardCount: 0,
};

/**
 * The single keyed projection over the Board store (#51): reads the Board and
 * the viewer-local filter inputs, then reconciles the rebuilt view by key so
 * surviving Cards keep their store identity across upserts, reorders, and filters.
 *
 * The defensive copies are produced by per-item `mapArray` rows, not in the
 * derive: each Card's clone re-runs only when that Card changes, so no single
 * scope tracks every field of every Card.
 */
export function createBoardProjection(
  board: () => BoardViewDTO | null,
  inputs: BoardProjectionInputs,
): Store<BoardViewProjection> {
  const clonedCards = mapArray(
    () => board()?.cards,
    (card) => createMemo(() => cloneCardView(card)),
    { name: 'board-projection-cards' },
  );
  const clonedColumns = mapArray(
    () => board()?.columns,
    (column) => createMemo(() => ({ ...column })),
    { name: 'board-projection-columns' },
  );

  return createProjection(
    () => {
      const current = board();
      if (current === null) return EMPTY_BOARD_VIEW;
      return projectBoardView(
        {
          columns: clonedColumns().map((column) => column()),
          cards: clonedCards().map((card) => card()),
          blindVoting: current.blindVoting,
        },
        {
          query: inputs.query(),
          filter: inputs.filter(),
          sortMode: inputs.sortMode(),
        },
      );
    },
    null,
    { key: 'id' },
  );
}

export function formatMatchCountSummary(
  matchedCardCount: number,
  totalCardCount: number,
  hasSearchQuery: boolean,
): string {
  const cardUnit = totalCardCount === 1 ? 'card' : 'cards';
  if (hasSearchQuery) {
    const matchUnit = matchedCardCount === 1 ? 'match' : 'matches';
    return `${matchedCardCount} ${matchUnit} (${matchedCardCount} of ${totalCardCount} ${cardUnit})`;
  }
  return `${matchedCardCount} of ${totalCardCount} ${cardUnit}`;
}
