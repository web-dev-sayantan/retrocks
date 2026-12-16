/**
 * Thin client-side DTO adapter over the shared pure Board authorization policy
 * (`src/lib/board-policy.ts`). Maps viewer-projected client state (`BoardViewDTO`,
 * `BoardWorkspaceContextValue`, `CardViewDTO`, `CommentViewDTO`)
 * into plain policy facts with zero Solid reactivity.
 */

import {
  decideActionItemAction,
  decideBoardAction,
  decideCardAction,
  decideColumnAction,
  decideCommentDelete,
  decideVoteChange,
  type BoardPolicyContext,
  type BoardPolicyDecision,
  type CardPolicyFacts,
  type VoteDelta,
} from './board-policy';
import type {
  ActionItemPatch,
  BoardViewDTO,
  CardViewDTO,
  CommentViewDTO,
} from './board-types';

type PolicyBoardInput = Pick<
  BoardViewDTO,
  'isFacilitator' | 'isLocked' | 'isBlurred'
>;

export function toBoardPolicyContext(
  board: PolicyBoardInput,
): BoardPolicyContext {
  return {
    isFacilitator: board.isFacilitator,
    isLocked: board.isLocked,
    isPrivateMode: board.isBlurred,
  };
}

function toCardPolicyFacts(
  card: Pick<CardViewDTO, 'isMine' | 'redacted' | 'pending'>,
): CardPolicyFacts {
  return {
    isMine: card.isMine,
    isRedacted: card.redacted,
    isPending: card.pending,
  };
}

// ── Facilitation gates ──────────────────────────────────────────────────────────

export function canFacilitate(
  board: Pick<BoardViewDTO, 'isFacilitator'> &
    Partial<Pick<BoardViewDTO, 'isLocked'>>,
): boolean {
  return decideBoardAction(
    { isFacilitator: board.isFacilitator, isLocked: board.isLocked ?? false },
    'board:set-lock',
  ).allowed;
}

export function canControlFacilitation(
  board: Pick<BoardViewDTO, 'isFacilitator' | 'isLocked'>,
): boolean {
  return decideBoardAction(board, 'board:rename').allowed;
}

export function canContribute(board: Pick<BoardViewDTO, 'isLocked'>): boolean {
  return decideBoardAction(
    { isFacilitator: false, isLocked: board.isLocked },
    'board:contribute',
  ).allowed;
}

export function canAddColumn(
  board: Pick<BoardViewDTO, 'isFacilitator' | 'isLocked' | 'columns'>,
): boolean {
  return decideColumnAction(
    {
      isFacilitator: board.isFacilitator,
      isLocked: board.isLocked,
      isPrivateMode: false,
    },
    { type: 'column:add', columnCount: board.columns.length },
  ).allowed;
}

// ── Card gates ──────────────────────────────────────────────────────────────────

type CardInteractBoard = Pick<BoardViewDTO, 'isLocked'> &
  Partial<Pick<BoardViewDTO, 'isBlurred'>>;
type CardInteractState = Pick<CardViewDTO, 'redacted' | 'pending'> &
  Partial<Pick<CardViewDTO, 'isMine'>>;

export function canInteractWithCard(
  board: CardInteractBoard,
  card: CardInteractState,
): boolean;
export function canInteractWithCard(
  board: CardInteractBoard & {
    readonly cards: readonly (CardInteractState & { readonly id: string })[];
  },
  cardId: string,
): boolean;
export function canInteractWithCard(
  board: CardInteractBoard & {
    readonly cards?: readonly (CardInteractState & { readonly id: string })[];
  },
  cardOrId: CardInteractState | string,
): boolean {
  const card =
    typeof cardOrId === 'string'
      ? board.cards?.find((item) => item.id === cardOrId)
      : cardOrId;
  if (!card) return false;
  return decideCardAction(
    {
      isFacilitator: false,
      isLocked: board.isLocked,
      isPrivateMode: board.isBlurred ?? false,
    },
    'card:interact',
    {
      isMine: card.isMine ?? true,
      isRedacted: card.redacted,
      isPending: card.pending,
    },
  ).allowed;
}

type CardManageBoard = Pick<
  BoardViewDTO,
  'isLocked' | 'isFacilitator' | 'isBlurred'
>;
export function canMoveCard(board: CardManageBoard, card: CardManageState | undefined): boolean {
  return !!card && decideCardAction({
    isFacilitator: board.isFacilitator,
    isLocked: board.isLocked,
    isPrivateMode: board.isBlurred,
  }, 'card:move', toCardPolicyFacts(card)).allowed;
}

type CardManageState = Pick<CardViewDTO, 'redacted' | 'isMine' | 'pending'>;

export function canManageCard(
  board: CardManageBoard,
  card: CardManageState,
): boolean;
export function canManageCard(
  board: CardManageBoard & {
    readonly cards: readonly (CardManageState & { readonly id: string })[];
  },
  cardId: string,
): boolean;
export function canManageCard(
  board: CardManageBoard & {
    readonly cards?: readonly (CardManageState & { readonly id: string })[];
  },
  cardOrId: CardManageState | string,
): boolean {
  const card =
    typeof cardOrId === 'string'
      ? board.cards?.find((item) => item.id === cardOrId)
      : cardOrId;
  if (!card) return false;
  return decideCardAction(
    {
      isFacilitator: board.isFacilitator,
      isLocked: board.isLocked,
      isPrivateMode: board.isBlurred,
    },
    'card:update',
    toCardPolicyFacts(card),
  ).allowed;
}

// ── Action Item gates ───────────────────────────────────────────────────────────

export function canEditActionItems(
  board: Pick<BoardViewDTO, 'isLocked' | 'isFacilitator'>,
): boolean {
  return decideBoardAction(board, 'action-item:follow-up').allowed;
}

type ActionItemBoard = Pick<BoardViewDTO, 'isLocked' | 'isFacilitator'> &
  Partial<Pick<BoardViewDTO, 'isBlurred'>>;
type ActionItemState = Pick<
  CardViewDTO,
  'redacted' | 'isActionItem' | 'pending'
> &
  Partial<Pick<CardViewDTO, 'isMine'>>;

export function canEditActionItemFollowUp(
  board: ActionItemBoard,
  card: Pick<CardViewDTO, 'isActionItem' | 'pending'> &
    Partial<Pick<CardViewDTO, 'redacted' | 'isMine'>>,
): boolean {
  return decideActionItemAction(
    {
      isFacilitator: board.isFacilitator,
      isLocked: board.isLocked,
      isPrivateMode: board.isBlurred ?? false,
    },
    {
      isMine: card.isMine ?? true,
      isRedacted: card.redacted,
      isPending: card.pending,
      isActionItem: card.isActionItem,
    },
    { actionDone: true },
  ).allowed;
}

export function canEditActionItem(
  board: ActionItemBoard,
  card: ActionItemState,
  patch: ActionItemPatch,
): boolean;
export function canEditActionItem(
  board: ActionItemBoard & {
    readonly cards: readonly (ActionItemState & { readonly id: string })[];
  },
  cardId: string,
  patch: ActionItemPatch,
): boolean;
export function canEditActionItem(
  board: ActionItemBoard & {
    readonly cards?: readonly (ActionItemState & { readonly id: string })[];
  },
  cardOrId: ActionItemState | string,
  patch: ActionItemPatch,
): boolean {
  const card =
    typeof cardOrId === 'string'
      ? board.cards?.find((item) => item.id === cardOrId)
      : cardOrId;
  if (!card) return false;
  return decideActionItemAction(
    {
      isFacilitator: board.isFacilitator,
      isLocked: board.isLocked,
      isPrivateMode: board.isBlurred ?? false,
    },
    {
      isMine: card.isMine ?? true,
      isRedacted: card.redacted,
      isPending: card.pending,
      isActionItem: card.isActionItem,
    },
    patch,
  ).allowed;
}

// ── Comment gates ───────────────────────────────────────────────────────────────

type CommentDeleteBoard = Pick<
  BoardViewDTO,
  'isLocked' | 'isFacilitator' | 'isBlurred'
>;

export function canDeleteComment(
  board: CommentDeleteBoard,
  comment: Pick<CommentViewDTO, 'isMine'>,
  card?: Pick<CardViewDTO, 'isMine' | 'redacted' | 'pending'>,
): boolean;
export function canDeleteComment(
  board: CommentDeleteBoard & {
    readonly cards: readonly (Pick<
      CardViewDTO,
      'id' | 'isMine' | 'redacted' | 'pending'
    > & {
      readonly comments: readonly Pick<CommentViewDTO, 'id' | 'isMine'>[];
    })[];
  },
  cardId: string,
  commentId: string,
): boolean;
export function canDeleteComment(
  board: CommentDeleteBoard & {
    readonly cards?: readonly (Pick<
      CardViewDTO,
      'id' | 'isMine' | 'redacted' | 'pending'
    > & {
      readonly comments: readonly Pick<CommentViewDTO, 'id' | 'isMine'>[];
    })[];
  },
  commentOrCardId: Pick<CommentViewDTO, 'isMine'> | string,
  cardOrCommentId?:
    | Pick<CardViewDTO, 'isMine' | 'redacted' | 'pending'>
    | string,
): boolean {
  let comment: Pick<CommentViewDTO, 'isMine'> | undefined;
  let card: Pick<CardViewDTO, 'isMine' | 'redacted' | 'pending'> | undefined;

  if (typeof commentOrCardId === 'string') {
    if (typeof cardOrCommentId !== 'string') return false;
    const parentCard = board.cards?.find((item) => item.id === commentOrCardId);
    card = parentCard;
    comment = parentCard?.comments.find((item) => item.id === cardOrCommentId);
    if (!card || !comment) return false;
  } else {
    comment = commentOrCardId;
    card = typeof cardOrCommentId === 'object' ? cardOrCommentId : undefined;
  }

  return decideCommentDelete(
    {
      isFacilitator: board.isFacilitator,
      isLocked: board.isLocked,
      isPrivateMode: board.isBlurred,
    },
    { isMine: comment.isMine },
    {
      card: card ? toCardPolicyFacts(card) : undefined,
      mode: 'client-conservative',
    },
  ).allowed;
}

// ── Vote gates ──────────────────────────────────────────────────────────────────

export function canCastVote(
  voting: { remainingVotes: number | null; maxVotesPerCard: number | null },
  myVotes: number,
): boolean {
  return decideVoteChange(
    { isLocked: false, isPrivateMode: false },
    { myVotes, isMine: true },
    {
      maxVotesPerCard: voting.maxVotesPerCard,
      remainingVotes: voting.remainingVotes,
    },
    1,
  ).allowed;
}

export function canRemoveVote(myVotes: number): boolean {
  return decideVoteChange(
    { isLocked: false, isPrivateMode: false },
    { myVotes, isMine: true },
    { maxVotesPerCard: null, remainingVotes: null },
    -1,
  ).allowed;
}

export function canChangeVote(
  board: Pick<
    BoardViewDTO,
    | 'isLocked'
    | 'isBlurred'
    | 'maxVotesPerCard'
    | 'remainingVotes'
    | 'cards'
  >,
  cardId: string,
  delta: VoteDelta,
): boolean {
  const policyBoard = {
    isLocked: board.isLocked,
    isPrivateMode: board.isBlurred,
  };
  const limits = {
    maxVotesPerCard: board.maxVotesPerCard,
    remainingVotes: board.remainingVotes,
  };

  const card = board.cards.find((item) => item.id === cardId);
  if (!card) return false;
  return decideVoteChange(
    policyBoard,
    {
      myVotes: card.myVotes,
      ...toCardPolicyFacts(card),
    },
    limits,
    delta,
  ).allowed;
}

// ── Column gates ────────────────────────────────────────────────────────────────

export function decideColumnDeletion(
  board: Pick<BoardViewDTO, 'isFacilitator' | 'isLocked'> &
    Partial<Pick<BoardViewDTO, 'isBlurred'>>,
  totalColumns: number,
  cards: readonly (Pick<CardViewDTO, 'redacted'> &
    Partial<Pick<CardViewDTO, 'isMine'>>)[],
): BoardPolicyDecision {
  return decideColumnAction(
    {
      isFacilitator: board.isFacilitator,
      isLocked: board.isLocked,
      isPrivateMode: board.isBlurred ?? false,
    },
    {
      type: 'column:delete',
      columnCount: totalColumns,
      hasRedactedCards: cards.some((card) => card.redacted),
      hasOtherParticipantCards: cards.some((card) => card.isMine === false),
    },
  );
}

export function canDeleteColumn(
  board: Pick<BoardViewDTO, 'isFacilitator' | 'isLocked'> &
    Partial<Pick<BoardViewDTO, 'isBlurred'>>,
  totalColumns: number,
  cards: readonly (Pick<CardViewDTO, 'redacted'> &
    Partial<Pick<CardViewDTO, 'isMine'>>)[],
): boolean {
  return decideColumnDeletion(board, totalColumns, cards).allowed;
}
