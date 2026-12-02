import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

import { wrapDatabaseSync } from '../adapters/node/sqlite';
import { SqlBoardOperations } from '../db/sql-board-operations';
import { projectBoardForViewer, projectMutationEventsForViewer } from '../domain/projection';
import {
  formatBoardFanoutReport,
  runBoardFanoutCase,
  runBoardFanoutSuite,
} from './board-fanout';

describe('Board mutation and fan-out benchmark harness', () => {
  it('captures repeatable small and near-limit baseline metrics across operations and viewer counts', () => {
    const results = runBoardFanoutSuite({ iterations: 5, viewerCounts: [1, 10, 30] });
    if (process.env.RETROCKS_BENCHMARK_REPORT === '1') {
      console.log(`\n${formatBoardFanoutReport(results)}\n`);
    }
    expect(results).toHaveLength(18);

    for (const entry of results) {
      expect(entry.mutationMs).toBeGreaterThanOrEqual(0);
      expect(entry.sqlQueries).toBeGreaterThan(0);
      expect(entry.sqlRowsRead).toBeGreaterThan(0);
      expect(entry.fanOutProjectionMs).toBeGreaterThanOrEqual(0);
      expect(entry.bytesSent).toBeGreaterThan(0);
      expect(entry.bytesPerViewer).toBeGreaterThan(0);
    }

    const nearLimit30 = results.find(
      (entry) =>
        entry.scale === 'near-limit' &&
        entry.operation === 'card:update' &&
        entry.viewerCount === 30,
    );
    const small1 = results.find(
      (entry) =>
        entry.scale === 'small' &&
        entry.operation === 'card:update' &&
        entry.viewerCount === 1,
    );
    expect(nearLimit30).toBeDefined();
    expect(small1).toBeDefined();
    expect(nearLimit30!.sqlRowsRead).toBeGreaterThan(small1!.sqlRowsRead);
    expect(nearLimit30!.bytesSent).toBeGreaterThan(small1!.bytesSent);
  });

  it('produces valid projected messages for every connected viewer', () => {
    const { sampleMessages } = runBoardFanoutCase({
      scale: 'small',
      operation: 'comment:create',
      viewerCount: 5,
      iterations: 1,
    });
    expect(sampleMessages).toHaveLength(5);
    for (const message of sampleMessages) {
      expect(message.type).toBe('board:mutation');
      if (message.type === 'board:mutation') {
        expect(message.events).toHaveLength(1);
        expect(message.events[0]?.type).toBe('comment:created');
      }
    }
  });

  it('produces equivalent viewer messages to full-Board projection across normal, Private Mode, and Blind Voting states', () => {
    const db = new DatabaseSync(':memory:');
    try {
      const ops = new SqlBoardOperations(wrapDatabaseSync(db));
      const now = 1_760_000_000_000;
      const boardId = 'board_equiv_check';
      ops.createBoard({
        id: boardId,
        title: 'Equivalence Board',
        subtitle: '',
        templateId: 'standard',
        facilitatorTokenHash: 'fac',
        facilitatorTokenEncrypted: 'v1.enc',
        tokenSalt: 'salt',
        isBlurred: false,
        voteLimit: 5,
        maxVotesPerCard: 3,
        retentionDays: 30,
        createdAt: now,
        columns: [
          { id: 'col_1', title: 'Went Well', accent: 'sage', position: 0, isActionColumn: false },
        ],
      });

      const created = ops.mutateBoard(
        boardId,
        { participantHash: 'author', isFacilitator: false },
        { type: 'card:create', id: 'card_1', columnId: 'col_1', content: 'Initial note' },
        now + 1,
      );
      expect(created.ok).toBe(true);

      const viewers = [
        { hash: 'author', isFacilitator: false },
        { hash: 'fac', isFacilitator: true },
        { hash: 'peer', isFacilitator: false },
        { hash: null, isFacilitator: false },
      ];

      for (const [isBlurred, blindVoting] of [[false, false], [true, false], [false, true], [true, true]] as const) {
        ops.mutateBoard(boardId, { participantHash: 'fac', isFacilitator: true }, { type: 'board:set-private-mode', isBlurred }, now + 2);
        ops.mutateBoard(boardId, { participantHash: 'fac', isFacilitator: true }, { type: 'voting:configure', voteLimit: 5, maxVotesPerCard: 1, blindVoting }, now + 3);

        const edited = ops.mutateBoard(
          boardId,
          { participantHash: 'author', isFacilitator: false },
          { type: 'card:update', cardId: 'card_1', content: `Edited ${isBlurred}-${blindVoting}` },
          now + 4,
        );
        expect(edited.ok).toBe(true);
        if (!edited.ok) continue;

        for (const viewer of viewers) {
          const fast = projectMutationEventsForViewer(edited.snapshot, edited.rawEvents, viewer.hash, viewer.isFacilitator);
          const fullBoard = projectBoardForViewer(edited.snapshot, viewer.hash, viewer.isFacilitator);
          const expectedCard = fullBoard.cards.find((c) => c.id === 'card_1');
          expect(fast).toEqual([
            { type: 'card:upserted', version: edited.version, card: expectedCard },
          ]);
        }

        const voted = ops.mutateBoard(
          boardId,
          { participantHash: 'author', isFacilitator: false },
          { type: 'vote:change', targetType: 'card', targetId: 'card_1', delta: 1 },
          now + 5,
        );
        expect(voted.ok).toBe(true);
        if (!voted.ok) continue;

        for (const viewer of viewers) {
          const fast = projectMutationEventsForViewer(voted.snapshot, voted.rawEvents, viewer.hash, viewer.isFacilitator);
          const fullBoard = projectBoardForViewer(voted.snapshot, viewer.hash, viewer.isFacilitator);
          const expectedCard = fullBoard.cards.find((c) => c.id === 'card_1')!;
          expect(fast).toEqual([
            {
              type: 'vote:updated',
              version: voted.version,
              targetType: 'card',
              targetId: 'card_1',
              totalVotes: expectedCard.votes,
              myVotes: expectedCard.myVotes,
              remainingVotes: fullBoard.remainingVotes,
            },
          ]);
        }

        const commented = ops.mutateBoard(
          boardId,
          { participantHash: 'author', isFacilitator: false },
          { type: 'comment:create', cardId: 'card_1', id: `cm_${isBlurred}_${blindVoting}`, content: 'Comment text' },
          now + 6,
        );
        expect(commented.ok).toBe(true);
        if (!commented.ok) continue;

        for (const viewer of viewers) {
          const fast = projectMutationEventsForViewer(commented.snapshot, commented.rawEvents, viewer.hash, viewer.isFacilitator);
          const fullBoard = projectBoardForViewer(commented.snapshot, viewer.hash, viewer.isFacilitator);
          const expectedCard = fullBoard.cards.find((c) => c.id === 'card_1')!;
          const expectedComment = expectedCard.comments.find((c) => c.id === `cm_${isBlurred}_${blindVoting}`);
          expect(fast).toEqual(
            expectedCard.redacted || !expectedComment
              ? []
              : [{ type: 'comment:created', version: commented.version, cardId: 'card_1', comment: expectedComment }],
          );
        }

        // Remove the vote so the next loop iteration stays within maxVotesPerCard
        ops.mutateBoard(
          boardId,
          { participantHash: 'author', isFacilitator: false },
          { type: 'vote:change', targetType: 'card', targetId: 'card_1', delta: -1 },
          now + 7,
        );
      }
    } finally {
      db.close();
    }
  });
});
