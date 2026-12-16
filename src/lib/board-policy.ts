/**
 * Pure, runtime-agnostic shared Board authorization policy.
 *
 * Consumed by both authoritative server operations (deriving plain-data facts
 * from SQLite rows and the authenticated actor) and client adapters/controls
 * (deriving facts from the viewer-projected Board snapshot). Contains zero
 * server-only imports and zero Solid reactivity.
 */

import { MAX_COLUMNS_PER_BOARD, type ActionItemPatch } from './board-types';

export type BoardPolicyDenialReason =
  | 'board-locked'
  | 'facilitator-required'
  | 'private-mode-restricted'
  | 'private-mode-comment-moderation'
  | 'not-card-author'
  | 'not-comment-author'
  | 'not-action-item'
  | 'column-limit-reached'
  | 'last-column'
  | 'column-has-hidden-cards'
  | 'target-vote-limit-reached'
  | 'board-vote-limit-reached'
  | 'no-votes-to-remove'
  | 'card-pending';

export type BoardPolicyDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: BoardPolicyDenialReason };

/** Minimal Board + actor role facts needed across authorization decisions. */
export interface BoardPolicyContext {
  readonly isFacilitator: boolean;
  readonly isLocked: boolean;
  readonly isPrivateMode: boolean;
}

export type BoardPolicyAction =
  | 'board:contribute'
  | 'board:rename'
  | 'timer:update'
  | 'board:set-private-mode'
  | 'voting:configure'
  | 'voting:reset'
  | 'ready:reset'
  | 'spotlight:set'
  | 'board:set-lock'
  | 'board:delete'
  | 'facilitator:view-link'
  | 'facilitator:rotate'
  | 'action-item:follow-up';

const ALLOWED: BoardPolicyDecision = { allowed: true };

function deny(reason: BoardPolicyDenialReason): BoardPolicyDecision {
  return { allowed: false, reason };
}

/**
 * Evaluates Board-level and Facilitation actions, encoding the exact Locked
 * exceptions and `BOARD_LOCKED` vs `FORBIDDEN` precedence distinctions:
 * - Co-Facilitator Link view/rotate: Facilitator-only; non-Facilitators fail
 *   with `facilitator-required` even when the Board is Locked.
 * - `board:set-lock` / `board:delete`: allowed for Facilitators while Locked;
 *   non-Facilitators fail with `board-locked` while Locked and
 *   `facilitator-required` while unlocked.
 * - `action-item:follow-up`: allowed for anyone while unlocked and for
 *   Facilitators while Locked.
 */
export function decideBoardAction(
  board: Pick<BoardPolicyContext, 'isFacilitator' | 'isLocked'>,
  action: BoardPolicyAction,
): BoardPolicyDecision {
  switch (action) {
    case 'facilitator:view-link':
    case 'facilitator:rotate':
      return board.isFacilitator ? ALLOWED : deny('facilitator-required');

    case 'board:set-lock':
    case 'board:delete':
      if (board.isFacilitator) return ALLOWED;
      return board.isLocked ? deny('board-locked') : deny('facilitator-required');

    case 'action-item:follow-up':
      if (!board.isLocked || board.isFacilitator) return ALLOWED;
      return deny('board-locked');

    case 'board:contribute':
      return board.isLocked ? deny('board-locked') : ALLOWED;

    case 'board:rename':
    case 'timer:update':
    case 'board:set-private-mode':
    case 'voting:configure':
    case 'voting:reset':
    case 'ready:reset':
    case 'spotlight:set':
      if (board.isLocked) return deny('board-locked');
      return board.isFacilitator ? ALLOWED : deny('facilitator-required');
  }
}

export function isReadySignalAvailable(board: {
  isLocked: boolean;
  isBlurred: boolean;
  blindVoting: boolean;
}): boolean {
  return !board.isLocked && (board.isBlurred || board.blindVoting);
}

export function isSpotlightAvailable(board: { isLocked: boolean; isBlurred: boolean }): boolean {
  return !board.isLocked && !board.isBlurred;
}

export function canControlSpotlight(board: { isFacilitator: boolean; isLocked: boolean; isBlurred: boolean }): boolean {
  return board.isFacilitator && isSpotlightAvailable(board);
}

export type ColumnPolicyAction =
  | { readonly type: 'column:add'; readonly columnCount: number }
  | { readonly type: 'column:update' }
  | { readonly type: 'column:reorder' }
  | {
      readonly type: 'column:delete';
      readonly columnCount: number;
      /** True when the Column holds at least one Card authored by another Participant. */
      readonly hasOtherParticipantCards?: boolean;
      /** Client-side projected fallback when only redacted Card flags are available. */
      readonly hasRedactedCards?: boolean;
    };

/**
 * Evaluates Column management actions. Enforces check precedence:
 * Locked -> Facilitator role -> Column cap/floor -> hidden Cards in Private Mode.
 */
export function decideColumnAction(
  board: Pick<BoardPolicyContext, 'isFacilitator' | 'isLocked' | 'isPrivateMode'>,
  action: ColumnPolicyAction,
): BoardPolicyDecision {
  if (board.isLocked) return deny('board-locked');
  if (!board.isFacilitator) return deny('facilitator-required');

  switch (action.type) {
    case 'column:add':
      return action.columnCount >= MAX_COLUMNS_PER_BOARD
        ? deny('column-limit-reached')
        : ALLOWED;

    case 'column:update':
    case 'column:reorder':
      return ALLOWED;

    case 'column:delete':
      if (action.columnCount <= 1) return deny('last-column');
      if (
        (board.isPrivateMode && Boolean(action.hasOtherParticipantCards)) ||
        Boolean(action.hasRedactedCards)
      ) {
        return deny('column-has-hidden-cards');
      }
      return ALLOWED;
  }
}

export interface CardPolicyFacts {
  readonly isMine: boolean;
  /** Client-projected redaction flag; treated as hidden even when isPrivateMode is false. */
  readonly isRedacted?: boolean;
  /** Client-only optimistic Card not yet confirmed by the server. */
  readonly isPending?: boolean;
}

export type CardPolicyAction =
  | 'card:interact'
  | 'card:update'
  | 'card:move'
  | 'card:delete';

function isCardHiddenByPrivateMode(
  board: Pick<BoardPolicyContext, 'isPrivateMode'>,
  card: Pick<CardPolicyFacts, 'isMine' | 'isRedacted'>,
): boolean {
  return (board.isPrivateMode && !card.isMine) || Boolean(card.isRedacted);
}

/**
 * Evaluates Card interaction (reactions, commenting) and management
 * (edit, move, delete). Enforces check precedence:
 * Locked -> client-only pending -> Private Mode (blocks Facilitators too) -> authorship/role.
 */
export function decideCardAction(
  board: Pick<BoardPolicyContext, 'isFacilitator' | 'isLocked' | 'isPrivateMode'>,
  action: CardPolicyAction,
  card: CardPolicyFacts,
): BoardPolicyDecision {
  if (board.isLocked) return deny('board-locked');
  if (card.isPending) return deny('card-pending');
  if (isCardHiddenByPrivateMode(board, card)) {
    return deny('private-mode-restricted');
  }
  if (action === 'card:interact' || action === 'card:move') return ALLOWED;
  return board.isFacilitator || card.isMine ? ALLOWED : deny('not-card-author');
}

export interface ActionItemCardFacts extends CardPolicyFacts {
  readonly isActionItem: boolean;
}

/**
 * Evaluates Action Item flagging and follow-up updates (`card:set-action`).
 *
 * Precedence matches the authoritative server contract:
 * 1. Global Locked gate: while Locked, only a Facilitator updating follow-up
 *    fields (`patch.isActionItem === undefined`) may proceed.
 * 2. Client-only optimistic pending guard.
 * 3. Private Mode check (even Facilitators on Locked Boards cannot touch
 *    another Participant's hidden Action Item).
 * 4. Locked existing-Action-Item requirement (`card.isActionItem` must be true).
 * 5. Follow-up fields (`actionDone`/`actionOwner`) require the resulting Card
 *    to be an Action Item.
 */
export function decideActionItemAction(
  board: Pick<BoardPolicyContext, 'isFacilitator' | 'isLocked' | 'isPrivateMode'>,
  card: ActionItemCardFacts,
  patch: ActionItemPatch,
): BoardPolicyDecision {
  if (board.isLocked && (!board.isFacilitator || patch.isActionItem !== undefined)) {
    return deny('board-locked');
  }
  if (card.isPending) return deny('card-pending');
  if (isCardHiddenByPrivateMode(board, card)) {
    return deny('private-mode-restricted');
  }
  if (board.isLocked && !card.isActionItem) {
    return deny('board-locked');
  }
  const nextIsActionItem = patch.isActionItem ?? card.isActionItem;
  if (
    !nextIsActionItem &&
    (patch.actionDone !== undefined || patch.actionOwner !== undefined)
  ) {
    return deny('not-action-item');
  }
  return ALLOWED;
}

export interface CommentPolicyFacts {
  readonly isMine: boolean;
}

export type CommentDeleteMode = 'authoritative' | 'client-conservative';

export interface CommentDeleteOptions {
  /**
   * Parent Card facts. Server operations and controller preflight supply the
   * parent Card so Private Mode and pending checks run before comment authorship.
   */
  readonly card?: CardPolicyFacts;
  /**
   * `'authoritative'` (default): server rule — once the parent Card passes
   * Private Mode, a Facilitator can delete any comment on it.
   * `'client-conservative'`: intentional client moderation safety — while
   * Private Mode is active, a Facilitator waits until Reveal All before
   * deleting another Participant's comment.
   */
  readonly mode?: CommentDeleteMode;
}

/**
 * Evaluates comment deletion (`comment:delete`), explicitly modeling both the
 * authoritative server rule and the intentional client-conservative Private
 * Mode moderation rule.
 */
export function decideCommentDelete(
  board: Pick<BoardPolicyContext, 'isFacilitator' | 'isLocked' | 'isPrivateMode'>,
  comment: CommentPolicyFacts,
  options: CommentDeleteOptions = {},
): BoardPolicyDecision {
  if (board.isLocked) return deny('board-locked');

  if (options.card !== undefined) {
    if (options.card.isPending) return deny('card-pending');
    if (isCardHiddenByPrivateMode(board, options.card)) {
      return deny('private-mode-restricted');
    }
  }

  if (comment.isMine) return ALLOWED;
  if (!board.isFacilitator) return deny('not-comment-author');

  const mode = options.mode ?? 'authoritative';
  if (mode === 'client-conservative' && board.isPrivateMode) {
    return deny('private-mode-comment-moderation');
  }
  return ALLOWED;
}

export type VoteDelta = 1 | -1;

export interface VoteTargetFacts extends CardPolicyFacts {
  readonly myVotes: number;
}

export interface VoteLimitFacts {
  readonly maxVotesPerCard: number | null;
  /**
   * Actor's remaining Board Vote balance, or `null` when the Board has no
   * Vote limit. Accepts a zero-arg getter so the server can defer querying
   * total cast Votes until a `+1` cast passes lock, privacy, and
   * per-Card cap checks.
   */
  readonly remainingVotes: number | null | (() => number | null);
}

// Blind Voting changes Vote visibility and sorting only.
export function decideVoteChange(
  board: Pick<BoardPolicyContext, 'isLocked' | 'isPrivateMode'>,
  card: VoteTargetFacts,
  limits: VoteLimitFacts,
  delta: VoteDelta,
): BoardPolicyDecision {
  if (board.isLocked) return deny('board-locked');

  if (card.isPending) return deny('card-pending');
  if (isCardHiddenByPrivateMode(board, card)) {
    return deny('private-mode-restricted');
  }

  if (delta === -1) {
    return card.myVotes > 0 ? ALLOWED : deny('no-votes-to-remove');
  }

  if (
    limits.maxVotesPerCard !== null &&
    card.myVotes >= limits.maxVotesPerCard
  ) {
    return deny('target-vote-limit-reached');
  }

  const remaining =
    typeof limits.remainingVotes === 'function'
      ? limits.remainingVotes()
      : limits.remainingVotes;
  if (remaining !== null && remaining <= 0) {
    return deny('board-vote-limit-reached');
  }

  return ALLOWED;
}
