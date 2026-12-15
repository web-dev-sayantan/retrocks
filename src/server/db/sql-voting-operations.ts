import 'server-only';

import {
  decideVoteChange,
  type BoardPolicyDenialReason,
  type VoteLimitFacts,
} from '../../lib/board-policy';
import {
  BOARD_LOCKED_ERROR,
  PRIVATE_MODE_ERROR,
  type BoardMutationActor,
  type BoardMutationCommand,
  type BoardMutationFailure,
  type RawBoardRow,
} from './raw-types';
import type { SqlRunner } from './sql-runner';

type ChangeVoteResult = { ok: true } | BoardMutationFailure;

function mapVotePolicyDenial(
  reason: BoardPolicyDenialReason,
): BoardMutationFailure {
  switch (reason) {
    case 'board-locked':
      return BOARD_LOCKED_ERROR;
    case 'private-mode-restricted':
      return PRIVATE_MODE_ERROR;
    case 'target-vote-limit-reached':
      return {
        ok: false,
        code: 'LIMIT_EXCEEDED',
        message: 'You reached the Vote limit for this Card.',
      };
    case 'board-vote-limit-reached':
      return {
        ok: false,
        code: 'LIMIT_EXCEEDED',
        message: 'You have no Votes left.',
      };
    case 'no-votes-to-remove':
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'You have no Votes to remove from this Card.',
      };
    default:
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: 'You do not have permission to vote here.',
      };
  }
}

function buildVoteLimits(
  sql: SqlRunner,
  board: RawBoardRow,
  participantHash: string,
): VoteLimitFacts {
  const { id: boardId, voteLimit, maxVotesPerCard } = board;
  return {
    maxVotesPerCard,
    remainingVotes:
      voteLimit === null
        ? null
        : () => {
            const cast =
              sql.get<{ total: number }>(
                'SELECT COALESCE(SUM(count), 0) AS total FROM votes WHERE board_id = ? AND voter_token_hash = ?',
                boardId,
                participantHash,
              )?.total ?? 0;
            return voteLimit - cast;
          },
  };
}

export function changeVote(
  sql: SqlRunner,
  board: RawBoardRow,
  actor: BoardMutationActor,
  command: Extract<BoardMutationCommand, { type: 'vote:change' }>,
  now: number,
): ChangeVoteResult {
  const { id: boardId } = board;
  const { participantHash } = actor;
  const { cardId, delta } = command;

  const card = sql.get<{ author_token_hash: string }>(
    'SELECT author_token_hash FROM cards WHERE board_id = ? AND id = ?',
    boardId,
    cardId,
  );
  if (!card) {
    return { ok: false, code: 'NOT_FOUND', message: 'Card not found.' };
  }

  const current = sql.get<{ count: number }>(
    'SELECT count FROM votes WHERE board_id = ? AND card_id = ? AND voter_token_hash = ?',
    boardId,
    cardId,
    participantHash,
  )?.count ?? 0;

  const decision = decideVoteChange(
    { isLocked: board.isLocked, isPrivateMode: board.isBlurred },
    {
      isMine: card.author_token_hash === participantHash,
      myVotes: current,
    },
    buildVoteLimits(sql, board, participantHash),
    delta,
  );
  if (!decision.allowed) {
    return mapVotePolicyDenial(decision.reason);
  }

  return writeVoteCount(sql, boardId, cardId, participantHash, current + delta, now);
}

function writeVoteCount(
  sql: SqlRunner,
  boardId: string,
  cardId: string,
  voterTokenHash: string,
  count: number,
  now: number,
): { ok: true } {
  if (count <= 0) {
    sql.run(
      'DELETE FROM votes WHERE board_id = ? AND card_id = ? AND voter_token_hash = ?',
      boardId,
      cardId,
      voterTokenHash,
    );
  } else {
    sql.run(
      `INSERT INTO votes (board_id, card_id, voter_token_hash, count, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (card_id, voter_token_hash) DO UPDATE
       SET count = excluded.count, updated_at = excluded.updated_at`,
      boardId,
      cardId,
      voterTokenHash,
      count,
      now,
    );
  }
  return { ok: true };
}

export function configureVoting(
  sql: SqlRunner,
  board: RawBoardRow,
  command: Extract<BoardMutationCommand, { type: 'voting:configure' }>,
): void {
  sql.run(
    `UPDATE boards SET vote_limit = ?, max_votes_per_card = ?, blind_voting = ? WHERE id = ?`,
    command.voteLimit === undefined ? board.voteLimit : command.voteLimit,
    command.maxVotesPerCard === undefined ? board.maxVotesPerCard : command.maxVotesPerCard,
    Number(command.blindVoting ?? board.blindVoting),
    board.id,
  );
}
