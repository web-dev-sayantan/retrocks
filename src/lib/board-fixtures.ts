import { vi } from 'vitest';

import type { BoardCommandDispatcher } from './board-controller';
import type {
  BoardMutationResponse,
  BoardViewDTO,
  CardViewDTO,
  ColumnDTO,
} from './board-types';
import type { BoardCommand } from './schemas';

/**
 * In-memory Board fixtures shared by the workspace component tests and the
 * Board session controller tests: DTO factories plus `createFakeBoardDispatcher`,
 * an in-memory `BoardCommandDispatcher` double that bumps `version`, mirrors the
 * Card and Column maps, and emits Board events.
 */

/** Fixture lookups receive ids the fixture itself created; fail loudly otherwise. */
function must<T>(value: T | undefined, id: string): T {
  if (value === undefined) throw new Error(`Fixture entity not found: ${id}`);
  return value;
}

function makeCard(overrides?: Partial<CardViewDTO>): CardViewDTO {
  const now = Date.now() - 120_000; // 2m ago
  return {
    id: 'card_1',
    columnId: 'col_1',
    position: 0,
    content: 'Fast deploy pipeline',
    redacted: false,
    isMine: true,
    isActionItem: false,
    actionDone: false,
    actionOwner: '',
    votes: 0,
    myVotes: 0,
    reactions: {},
    myReactions: [],
    commentCount: 0,
    comments: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeBoardView(overrides?: Partial<BoardViewDTO>): BoardViewDTO {
  const now = Date.now();
  return {
    id: 'board_0123456789abcdef',
    title: 'Sprint 42 Retro',
    subtitle: 'Checkout Team',
    templateId: 'standard',
    isBlurred: false,
    blindVoting: false,
    isLocked: false,
    voteLimit: 5,
    maxVotesPerCard: null,
    remainingVotes: 5,
    isFacilitator: true,
    facilitation: { myReady: false, readyCount: null, spotlight: null },
    timer: { endsAt: null, remainingMs: null, durationMs: null },
    version: 1,
    retentionDays: 90,
    createdAt: now,
    lastActiveAt: now,
    columns: [
      {
        id: 'col_1',
        title: 'Went Well',
        accent: 'sage',
        position: 0,
        isActionColumn: false,
        cardCount: 3,
      },
      {
        id: 'col_2',
        title: 'To Improve',
        accent: 'rose',
        position: 1,
        isActionColumn: false,
        cardCount: 1,
      },
      {
        id: 'col_3',
        title: 'Action Items',
        accent: 'sky',
        position: 2,
        isActionColumn: true,
        cardCount: 0,
      },
    ],
    cards: [],
    ...overrides,
  };
}

function createFakeBoardDispatcher(initialBoard: BoardViewDTO): {
  dispatchCommand: ReturnType<typeof vi.fn<BoardCommandDispatcher>>;
} {
  let version = initialBoard.version;
  let seq = 1;
  const cards = new Map<string, CardViewDTO>(
    initialBoard.cards.map((c) => [c.id, { ...c }]),
  );
  const columns = new Map<string, ColumnDTO>(
    initialBoard.columns.map((c) => [c.id, { ...c }]),
  );
  let facilitation = { ...initialBoard.facilitation };

  const dispatchCommand = vi.fn<BoardCommandDispatcher>(
    async (_boardId: string, command: BoardCommand): Promise<BoardMutationResponse> => {
      switch (command.type) {
        case 'board:rename': {
          version += 1;
          return {
            ok: true,
            version,
            events: [
              {
                type: 'board:updated',
                version,
                patch: { title: command.title.trim() },
              },
            ],
          };
        }
        case 'board:set-lock': {
          version += 1;
          return {
            ok: true,
            version,
            events: [
              {
                type: 'board:updated',
                version,
                patch: { isLocked: command.isLocked },
              },
            ],
          };
        }
        case 'board:delete': {
          version += 1;
          return {
            ok: true,
            version,
            events: [{ type: 'board:deleted', version }],
          };
        }
        case 'card:create': {
          version += 1;
          seq += 1;
          const col = columns.get(command.columnId);
          const card = makeCard({
            id: `card_new_${seq}`,
            columnId: command.columnId,
            content: command.content.trim(),
            isMine: true,
            isActionItem: Boolean(col?.isActionColumn),
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
          cards.set(card.id, card);
          return {
            ok: true,
            version,
            events: [{ type: 'card:upserted', version, card }],
          };
        }
        case 'card:update': {
          version += 1;
          const existing = must(cards.get(command.cardId), command.cardId);
          const updated: CardViewDTO = {
            ...existing,
            content: command.content.trim(),
            updatedAt: Date.now(),
          };
          cards.set(updated.id, updated);
          return {
            ok: true,
            version,
            events: [{ type: 'card:upserted', version, card: updated }],
          };
        }
        case 'card:set-action': {
          version += 1;
          const existing = must(cards.get(command.cardId), command.cardId);
          const updated: CardViewDTO = {
            ...existing,
            ...(command.isActionItem !== undefined
              ? {
                  isActionItem: command.isActionItem,
                  ...(command.isActionItem
                    ? {}
                    : { actionDone: false, actionOwner: '' }),
                }
              : {}),
            ...(command.actionDone !== undefined
              ? { actionDone: command.actionDone }
              : {}),
            ...(command.actionOwner !== undefined
              ? { actionOwner: command.actionOwner }
              : {}),
            updatedAt: Date.now(),
          };
          cards.set(updated.id, updated);
          return {
            ok: true,
            version,
            events: [{ type: 'card:upserted', version, card: updated }],
          };
        }
        case 'card:move': {
          version += 1;
          const existing = must(cards.get(command.cardId), command.cardId);
          const moved: CardViewDTO = {
            ...existing,
            columnId: command.targetColumnId,
            updatedAt: Date.now(),
          };
          cards.set(moved.id, moved);
          return {
            ok: true,
            version,
            events: [{ type: 'card:upserted', version, card: moved }],
          };
        }
        case 'card:delete': {
          version += 1;
          cards.delete(command.cardId);
          return {
            ok: true,
            version,
            events: [{ type: 'card:deleted', version, cardId: command.cardId }],
          };
        }
        case 'column:add': {
          version += 1;
          seq += 1;
          const column: ColumnDTO = {
            id: `col_new_${seq}`,
            title: command.title.trim(),
            accent: command.accent ?? 'slate',
            position: columns.size,
            isActionColumn: Boolean(command.isActionColumn),
            cardCount: 0,
          };
          columns.set(column.id, column);
          return {
            ok: true,
            version,
            events: [{ type: 'column:upserted', version, column }],
          };
        }
        case 'column:update': {
          version += 1;
          const existing = must(columns.get(command.columnId), command.columnId);
          const updated: ColumnDTO = {
            ...existing,
            ...(command.title !== undefined ? { title: command.title.trim() } : {}),
            ...(command.accent !== undefined ? { accent: command.accent } : {}),
            ...(command.isActionColumn !== undefined
              ? { isActionColumn: command.isActionColumn }
              : {}),
          };
          columns.set(updated.id, updated);
          return {
            ok: true,
            version,
            events: [{ type: 'column:upserted', version, column: updated }],
          };
        }
        case 'column:reorder': {
          version += 1;
          return {
            ok: true,
            version,
            events: [
              {
                type: 'columns:reordered',
                version,
                columnIds: command.columnIds,
              },
            ],
          };
        }
        case 'column:delete': {
          version += 1;
          columns.delete(command.columnId);
          return {
            ok: true,
            version,
            events: [
              {
                type: 'column:deleted',
                version,
                columnId: command.columnId,
              },
            ],
          };
        }
        case 'spotlight:set': {
          version += 1;
          facilitation = { ...facilitation, spotlight: command.cardId };
          return {
            ok: true,
            version,
            events: [
              {
                type: 'facilitation:updated',
                version,
                facilitation: { ...facilitation },
              },
            ],
          };
        }
        case 'timer:update':
        case 'board:set-private-mode':
        case 'reaction:toggle':
        case 'comment:create':
        case 'comment:delete':
        case 'vote:change':
        case 'voting:configure':
        case 'ready:set':
        case 'ready:reset':
        case 'voting:reset':
          throw new Error(`Unhandled fake command: ${command.type}`);
      }
    },
  );

  return { dispatchCommand };
}

export { createFakeBoardDispatcher, makeBoardView, makeCard };
