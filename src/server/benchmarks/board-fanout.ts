import 'server-only';

import { DatabaseSync } from 'node:sqlite';
import { performance } from 'node:perf_hooks';

import type { BoardLiveMessage } from '../../lib/board-live-protocol';
import { wrapDatabaseSync } from '../adapters/node/sqlite';
import type { BoardMutationCommand, CreateBoardRecord } from '../db/raw-types';
import { SqlBoardOperations } from '../db/sql-board-operations';
import type { SqlParam, SqlRunner } from '../db/sql-runner';
import { projectLivePublication } from '../domain/live-projection';
import type { BoardPublication, LiveViewerContext } from '../adapters/types';

export type BoardBenchmarkScale = 'small' | 'near-limit';
export type BoardBenchmarkOperation = 'card:update' | 'vote:change' | 'comment:create';

export interface BoardFanoutCaseResult {
  readonly scale: BoardBenchmarkScale;
  readonly operation: BoardBenchmarkOperation;
  readonly viewerCount: number;
  readonly mutationMs: number;
  readonly sqlQueries: number;
  readonly sqlRowsRead: number;
  readonly fanOutProjectionMs: number;
  readonly bytesSent: number;
  readonly bytesPerViewer: number;
}

interface SqlInstrumentation {
  readonly runner: SqlRunner;
  reset(): void;
  counts(): { queries: number; rowsRead: number };
}

function instrumentSqlRunner(inner: SqlRunner): SqlInstrumentation {
  let queries = 0;
  let rowsRead = 0;

  const runner: SqlRunner = {
    exec(sql) {
      queries += 1;
      return inner.exec(sql);
    },
    run(sql, ...params) {
      queries += 1;
      return inner.run(sql, ...params);
    },
    get<T extends Record<string, unknown>>(sql: string, ...params: SqlParam[]) {
      queries += 1;
      const row = inner.get<T>(sql, ...params);
      if (row !== undefined) rowsRead += 1;
      return row;
    },
    all<T extends Record<string, unknown>>(sql: string, ...params: SqlParam[]) {
      queries += 1;
      const rows = inner.all<T>(sql, ...params);
      rowsRead += rows.length;
      return rows;
    },
    transaction<T>(fn: () => T) {
      return inner.transaction(fn);
    },
  };

  return {
    runner,
    reset() {
      queries = 0;
      rowsRead = 0;
    },
    counts() {
      return { queries, rowsRead };
    },
  };
}

interface SeededBoardFixture {
  readonly db: DatabaseSync;
  readonly sql: SqlInstrumentation;
  readonly ops: SqlBoardOperations;
  readonly boardId: string;
  readonly targetCardId: string;
  readonly actorHash: string;
  readonly viewers: readonly LiveViewerContext[];
  readonly baseNow: number;
}

function seedBoardFixture(
  scale: BoardBenchmarkScale,
  viewerCount: number,
): SeededBoardFixture {
  const db = new DatabaseSync(':memory:');
  const sql = instrumentSqlRunner(wrapDatabaseSync(db));
  const ops = new SqlBoardOperations(sql.runner);

  const baseNow = 1_760_000_000_000;
  const boardId = `board_bench_${scale}_${viewerCount}`;
  const columnCount = scale === 'small' ? 3 : 6;
  const cardCount = scale === 'small' ? 12 : 180;
  const commentsPerCard = scale === 'small' ? 1 : 3;
  const reactionsPerCard = scale === 'small' ? 1 : 2;
  const votesTotal = scale === 'small' ? 20 : 400;

  const columns: CreateBoardRecord['columns'] = Array.from({ length: columnCount }, (_, i) => ({
    id: `col_${i}`,
    title: `Column ${i + 1}`,
    accent: (['sage', 'rose', 'sky', 'amber', 'violet', 'slate'] as const)[i % 6],
    position: i,
    isActionColumn: i === columnCount - 1,
  }));

  ops.createBoard({
    id: boardId,
    title: `${scale} benchmark board`,
    subtitle: 'Repeatable mutation and fan-out baseline',
    templateId: 'standard',
    facilitatorTokenHash: 'fac_hash_0',
    facilitatorTokenEncrypted: 'v1.bench.encrypted',
    tokenSalt: 'bench_salt',
    isBlurred: false,
    voteLimit: 50,
    maxVotesPerCard: 10,
    retentionDays: 30,
    createdAt: baseNow,
    columns,
  });

  const viewers: LiveViewerContext[] = Array.from({ length: viewerCount }, (_, i) => ({
    participantHash: `viewer_hash_${i}`,
    isFacilitator: i === 0,
  }));
  const actorHash = viewers[0].participantHash;

  const seedActorCount = Math.max(viewerCount, 10);
  const emojis = ['👍', '❤️', '🔥', '🎉'] as const;

  sql.runner.transaction(() => {
    for (let c = 0; c < cardCount; c += 1) {
      const cardId = `card_${c}`;
      const colId = `col_${c % columnCount}`;
      const authorHash = `viewer_hash_${c % seedActorCount}`;
      sql.runner.run(
        `INSERT INTO cards (
          id, board_id, column_id, group_id, content, author_token_hash,
          is_action_item, action_done, action_owner, created_at, updated_at
        ) VALUES (?, ?, ?, NULL, ?, ?, 0, 0, '', ?, ?)`,
        cardId,
        boardId,
        colId,
        `Card ${c}: detailed retrospective note covering sprint delivery and team workflow #${c}`,
        authorHash,
        baseNow + c,
        baseNow + c,
      );

      for (let cm = 0; cm < commentsPerCard; cm += 1) {
        sql.runner.run(
          `INSERT INTO comments (id, board_id, card_id, content, author_token_hash, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          `comment_${c}_${cm}`,
          boardId,
          cardId,
          `Follow-up comment ${cm} on card ${c}`,
          `viewer_hash_${(c + cm) % seedActorCount}`,
          baseNow + c * 10 + cm,
        );
      }

      for (let r = 0; r < reactionsPerCard; r += 1) {
        sql.runner.run(
          `INSERT INTO reactions (board_id, card_id, emoji, reactor_token_hash, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          boardId,
          cardId,
          emojis[r % emojis.length],
          `viewer_hash_${(c + r) % seedActorCount}`,
          baseNow + c * 10 + r,
        );
      }
    }

    for (let v = 0; v < votesTotal; v += 1) {
      const cardId = `card_${v % cardCount}`;
      const voterHash = `voter_seed_${Math.floor(v / cardCount)}_${v % seedActorCount}`;
      sql.runner.run(
        `INSERT OR REPLACE INTO votes (board_id, target_type, target_id, voter_token_hash, count, updated_at)
         VALUES (?, 'card', ?, ?, 1, ?)`,
        boardId,
        cardId,
        voterHash,
        baseNow + v,
      );
    }
  });

  return {
    db,
    sql,
    ops,
    boardId,
    targetCardId: 'card_0',
    actorHash,
    viewers,
    baseNow,
  };
}

function buildCommand(
  operation: BoardBenchmarkOperation,
  targetCardId: string,
  iteration: number,
): BoardMutationCommand {
  switch (operation) {
    case 'card:update':
      return {
        type: 'card:update',
        cardId: targetCardId,
        content: `Updated card text for iteration ${iteration}`,
      };
    case 'vote:change':
      return {
        type: 'vote:change',
        targetType: 'card',
        targetId: targetCardId,
        delta: iteration % 2 === 0 ? 1 : -1,
      };
    case 'comment:create':
      return {
        type: 'comment:create',
        id: `bench_comment_${iteration}`,
        cardId: targetCardId,
        content: `Benchmark comment payload #${iteration}`,
      };
  }
}

export function runBoardFanoutCase(options: {
  readonly scale: BoardBenchmarkScale;
  readonly operation: BoardBenchmarkOperation;
  readonly viewerCount: number;
  readonly iterations?: number;
  readonly projectForViewer?: (
    publication: BoardPublication,
    viewer: LiveViewerContext,
  ) => BoardLiveMessage;
}): {
  readonly metrics: BoardFanoutCaseResult;
  readonly sampleMessages: readonly BoardLiveMessage[];
} {
  const iterations = options.iterations ?? 3;
  const project = options.projectForViewer ?? projectLivePublication;
  const fixture = seedBoardFixture(options.scale, options.viewerCount);

  try {
    let totalMutationMs = 0;
    let totalQueries = 0;
    let totalRowsRead = 0;
    let totalFanOutMs = 0;
    let totalBytesSent = 0;
    let sampleMessages: BoardLiveMessage[] = [];

    for (let i = 0; i < iterations; i += 1) {
      const command = buildCommand(options.operation, fixture.targetCardId, i);
      fixture.sql.reset();
      const tMutStart = performance.now();
      const outcome = fixture.ops.mutateBoard(
        fixture.boardId,
        { participantHash: fixture.actorHash, isFacilitator: true },
        command,
        fixture.baseNow + 10_000 + i,
      );
      const tMutEnd = performance.now();
      if (!outcome.ok) {
        throw new Error(`Benchmark mutation ${options.operation} failed: ${outcome.code} ${outcome.message}`);
      }

      const counts = fixture.sql.counts();
      totalMutationMs += tMutEnd - tMutStart;
      totalQueries += counts.queries;
      totalRowsRead += counts.rowsRead;

      const publication: BoardPublication = {
        snapshot: outcome.snapshot,
        events: outcome.rawEvents,
      };

      const messages: BoardLiveMessage[] = [];
      let iterationBytes = 0;
      const tFanStart = performance.now();
      for (const viewer of fixture.viewers) {
        const message = project(publication, viewer);
        const serialized = JSON.stringify(message);
        iterationBytes += Buffer.byteLength(serialized, 'utf8');
        if (i === iterations - 1) {
          messages.push(message);
        }
      }
      const tFanEnd = performance.now();

      totalFanOutMs += tFanEnd - tFanStart;
      totalBytesSent += iterationBytes;
      if (i === iterations - 1) {
        sampleMessages = messages;
      }
    }

    const avgBytesSent = Math.round(totalBytesSent / iterations);
    return {
      metrics: {
        scale: options.scale,
        operation: options.operation,
        viewerCount: options.viewerCount,
        mutationMs: Number((totalMutationMs / iterations).toFixed(3)),
        sqlQueries: Math.round(totalQueries / iterations),
        sqlRowsRead: Math.round(totalRowsRead / iterations),
        fanOutProjectionMs: Number((totalFanOutMs / iterations).toFixed(3)),
        bytesSent: avgBytesSent,
        bytesPerViewer: Math.round(avgBytesSent / options.viewerCount),
      },
      sampleMessages,
    };
  } finally {
    fixture.db.close();
  }
}

export function runBoardFanoutSuite(options?: {
  readonly iterations?: number;
  readonly viewerCounts?: readonly number[];
  readonly projectForViewer?: (
    publication: BoardPublication,
    viewer: LiveViewerContext,
  ) => BoardLiveMessage;
}): BoardFanoutCaseResult[] {
  const scales: readonly BoardBenchmarkScale[] = ['small', 'near-limit'];
  const operations: readonly BoardBenchmarkOperation[] = [
    'card:update',
    'vote:change',
    'comment:create',
  ];
  const viewerCounts = options?.viewerCounts ?? [1, 10, 30];

  const results: BoardFanoutCaseResult[] = [];
  for (const scale of scales) {
    for (const operation of operations) {
      for (const viewerCount of viewerCounts) {
        const { metrics } = runBoardFanoutCase({
          scale,
          operation,
          viewerCount,
          iterations: options?.iterations,
          projectForViewer: options?.projectForViewer,
        });
        results.push(metrics);
      }
    }
  }
  return results;
}

export function formatBoardFanoutReport(results: readonly BoardFanoutCaseResult[]): string {
  const header = [
    '| Scale | Operation | Viewers | Mutation (ms) | SQL queries | SQL rows read | Fan-out projection (ms) | Bytes sent | Bytes / viewer |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  const rows = results.map((r) =>
    `| ${r.scale} | \`${r.operation}\` | ${r.viewerCount} | ${r.mutationMs.toFixed(3)} | ${r.sqlQueries} | ${r.sqlRowsRead} | ${r.fanOutProjectionMs.toFixed(3)} | ${r.bytesSent} | ${r.bytesPerViewer} |`,
  );
  return [...header, ...rows].join('\n');
}
