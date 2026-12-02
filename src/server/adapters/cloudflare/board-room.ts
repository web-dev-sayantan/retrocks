import { DurableObject } from 'cloudflare:workers';

import type { BoardLiveMessage } from '../../../lib/board-live-protocol';

import type {
  BoardMutationActor,
  BoardMutationCommand,
  BoardMutationOutcome,
  CreateBoardRecord,
  FacilitatorCapability,
  RawBoardSnapshot,
} from '../../db/raw-types';
import {
  SqlBoardOperations,
  computeBoardExpiryAt,
} from '../../db/sql-board-operations';
import {
  createBoardWriteRateLimiter,
  type BoardWriteRateLimiter,
} from '../../rate-limit';
import { reportOperationalFailure } from '../../operational-log';

import { projectLivePublication, projectLiveSnapshot } from '../../domain/live-projection';
import {
  createDurableObjectWebSocketHub,
  type DurableObjectWebSocketHub,
} from '../../live/cloudflare-ws-hub';
import { LIVE_FACILITATOR_HEADER, LIVE_PARTICIPANT_HEADER } from '../../live/headers';
import type { BoardPublication, LiveViewerContext } from '../types';

import { wrapDurableObjectSql } from './sqlite';

/**
 * SQLite-backed Cloudflare Durable Object managing one Board's serialized state,
 * automatic inactivity expiry alarm, and Hibernatable WebSockets.
 */
export class BoardRoom extends DurableObject<Cloudflare.Env> {
  private readonly ops: SqlBoardOperations;
  private readonly writeLimiter: BoardWriteRateLimiter;
  private readonly live: DurableObjectWebSocketHub<LiveViewerContext, BoardLiveMessage>;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    this.ops = new SqlBoardOperations(wrapDurableObjectSql(ctx.storage));
    this.writeLimiter = createBoardWriteRateLimiter();
    this.live = createDurableObjectWebSocketHub<
      LiveViewerContext,
      LiveViewerContext,
      BoardLiveMessage
    >(ctx, {
      parseIdentity(request) {
        // The Worker seals identity at the cookie-authenticated public entry point.
        const participantHash = request.headers.get(LIVE_PARTICIPANT_HEADER)?.trim();
        if (!participantHash) return null;
        return {
          participantHash,
          isFacilitator: request.headers.get(LIVE_FACILITATOR_HEADER) === 'true',
        };
      },
      onConnect: (viewer, now) => {
        const boardId = this.ctx.id.name;
        const snapshot = boardId ? this.ops.getBoardSnapshot(boardId, now) : null;
        if (!snapshot) return { type: 'reject', status: 404 };
        return {
          type: 'accept',
          viewer,
          initialMessage: projectLiveSnapshot(snapshot, viewer),
        };
      },
      createPresenceMessage(viewers) {
        return {
          type: 'presence:count',
          count: new Set(viewers.map((viewer) => viewer.participantHash)).size,
        };
      },
      onPing: (now) => {
        const id = this.ctx.id.name;
        const board = id ? this.ops.getBoardLifecycle(id) : null;
        if (id && board) {
          return board.expiresAt > now ? board.version : this.retireBoard(id, board.version, 'Board expired');
        }
        this.live.closeAll({ type: 'board:deleted', version: 0 }, 'Board unavailable');
        return false;
      },
    });
  }

  private async wipeStorage(): Promise<void> {
    try {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.ops.resetSchemaState();
    } catch (error) {
      reportOperationalFailure({
        scope: 'board',
        category: 'expiry-cleanup',
        operation: 'board:wipe',
        error,
      });
      throw error;
    }
  }

  private retireBoard(boardId: string, version: number, reason: string): Promise<void> {
    this.ops.deleteBoard(boardId);
    this.live.closeAll({ type: 'board:deleted', version: version + 1 }, reason);
    return this.wipeStorage();
  }

  private expireBoard(boardId: string, now: number): Promise<void> | undefined {
    const board = this.ops.getBoardLifecycle(boardId);
    if (board && board.expiresAt <= now) {
      return this.retireBoard(boardId, board.version, 'Board expired');
    }
  }

  async createBoard(record: CreateBoardRecord): Promise<RawBoardSnapshot> {
    try {
      await this.ctx.storage.setAlarm(computeBoardExpiryAt(record.createdAt, record.retentionDays));
    } catch (error) {
      reportOperationalFailure({
        scope: 'board',
        category: 'expiry-schedule',
        operation: 'board:create',
        error,
      });
      throw error;
    }
    return this.ops.createBoard(record);
  }

  async getBoardSnapshot(boardId: string, now = Date.now()): Promise<RawBoardSnapshot | null> {
    const expiry = this.expireBoard(boardId, now);
    if (expiry) {
      await expiry;
      return null;
    }
    return this.ops.getBoardSnapshot(boardId, now);
  }

  async getBoardTokenSalt(boardId: string, now = Date.now()): Promise<string | null> {
    const expiry = this.expireBoard(boardId, now);
    if (expiry) {
      await expiry;
      return null;
    }
    return this.ops.getBoardTokenSalt(boardId, now);
  }

  async getBoardLiveVersion(boardId: string, now = Date.now()): Promise<number | null> {
    const board = this.ops.getBoardLifecycle(boardId);
    if (!board || board.expiresAt > now) return board?.version ?? null;
    await this.retireBoard(boardId, board.version, 'Board expired');
    return null;
  }

  async getFacilitatorCapability(boardId: string, now = Date.now()): Promise<FacilitatorCapability | null> {
    const expiry = this.expireBoard(boardId, now);
    if (expiry) {
      await expiry;
      return null;
    }
    return this.ops.getFacilitatorCapability(boardId, now);
  }

  async mutateBoard(
    boardId: string,
    actor: BoardMutationActor,
    command: BoardMutationCommand,
    now: number = Date.now(),
  ): Promise<BoardMutationOutcome> {
    const limit = this.writeLimiter.check(boardId, actor.participantHash, now);
    if (!limit.allowed) {
      return {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Too many changes in a short period. Please slow down.',
      };
    }

    const expiry = this.expireBoard(boardId, now);
    if (expiry) {
      await expiry;
      return { ok: false, code: 'BOARD_NOT_FOUND', message: 'Board not found or expired.' };
    }

    const outcome = this.ops.mutateBoard(boardId, actor, command, now);
    if (outcome.ok) {
      try {
        await this.ctx.storage.setAlarm(
          computeBoardExpiryAt(outcome.lastActiveAt, outcome.retentionDays),
        );
      } catch (error) {
        reportOperationalFailure({
          scope: 'board',
          category: 'expiry-schedule',
          operation: command.type,
          error,
        });
      }
    }
    return outcome;
  }

  async deleteBoard(boardId: string): Promise<boolean> {
    const board = this.ops.getBoardLifecycle(boardId);
    if (!board) return false;
    await this.retireBoard(boardId, board.version, 'Board deleted');
    return true;
  }

  async updateFacilitatorTokenEncryption(
    boardId: string,
    encryptedToken: string,
  ): Promise<void> {
    this.ops.updateFacilitatorTokenEncryption(boardId, encryptedToken);
  }

  async alarm(): Promise<void> {
    const boardId = this.ctx.id.name;
    const board = boardId ? this.ops.getBoardLifecycle(boardId) : null;
    if (!boardId || !board) {
      if (this.ops.hasBoardsTable()) await this.wipeStorage();
      return;
    }
    if (board.expiresAt <= Date.now()) {
      await this.retireBoard(boardId, board.version, 'Board expired');
    } else {
      try {
        await this.ctx.storage.setAlarm(board.expiresAt);
      } catch (error) {
        reportOperationalFailure({
          scope: 'board',
          category: 'expiry-schedule',
          operation: 'board:alarm',
          error,
        });
        throw error;
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const boardId = this.ctx.id.name;
    if (boardId && request.headers.get('upgrade')?.toLowerCase() === 'websocket'
        && request.headers.get(LIVE_PARTICIPANT_HEADER)?.trim()) {
      const expiry = this.expireBoard(boardId, Date.now());
      if (expiry) await expiry;
    }
    return this.live.fetch(request);
  }

  async publishLive(publication: BoardPublication): Promise<void> {
    const isDeleted = !('snapshot' in publication) && publication.type === 'board:deleted';
    this.live.publish(
      (viewer) => projectLivePublication(publication, viewer),
      {
        shouldPublish: 'snapshot' in publication
          ? () => {
              const { id, version } = publication.snapshot.board;
              // Concurrent RPCs can arrive after a newer write, including a privacy change.
              return this.ops.getBoardVersion(id) === version;
            }
          : undefined,
        closeReason: isDeleted ? 'Board deleted' : undefined,
      },
    );
  }

  async getPresenceCount(): Promise<number> {
    return new Set(this.live.getActiveViewers().map((viewer) => viewer.participantHash)).size;
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void | Promise<void> {
    return this.live.webSocketMessage(socket, message);
  }

  webSocketClose(socket: WebSocket): void {
    this.live.webSocketClose(socket);
  }

  webSocketError(socket: WebSocket): void {
    this.live.webSocketError(socket);
  }
}
