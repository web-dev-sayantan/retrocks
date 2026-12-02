import 'server-only';

import { isSpotlightAvailable } from '../../lib/board-policy';
import {
  isReactionEmoji,
  type BoardEvent,
  type BoardViewDTO,
  type CardGroupDTO,
  type CardViewDTO,
  type ColumnDTO,
  type CommentViewDTO,
  type ReactionEmoji,
} from '../../lib/board-types';
import type {
  RawBoardMutationEvent,
  RawBoardSnapshot,
  RawCardGroupRow,
  RawCardRow,
  RawCommentRow,
} from '../db/raw-types';

function computePlaceholderLines(content: string): 1 | 2 | 3 {
  if (content.length <= 70) return 1;
  if (content.length <= 180) return 2;
  return 3;
}

/**
 * Pure, runtime-agnostic viewer projection (SPEC §6 Redacted DTO Contract).
 *
 * Explicitly constructs every DTO object from an allowlist of safe fields so
 * hashes, salts, and encrypted secrets can never escape the server boundary.
 * Enforces zero-peeking Private Mode redaction (even for Facilitators) and
 * Blind Voting aggregate total redaction.
 */
export function projectBoardForViewer(
  raw: RawBoardSnapshot,
  viewerParticipantHash: string | null,
  isFacilitator: boolean,
): BoardViewDTO {
  const { board } = raw;

  // Tally votes per target and total votes cast by the viewer.
  const cardTotalVotes = new Map<string, number>();
  const cardMyVotes = new Map<string, number>();
  const groupTotalVotes = new Map<string, number>();
  const groupMyVotes = new Map<string, number>();
  let viewerTotalVotes = 0;

  for (const vote of raw.votes) {
    const isViewerVote =
      viewerParticipantHash !== null &&
      vote.voterTokenHash === viewerParticipantHash;

    if (isViewerVote) {
      viewerTotalVotes += vote.count;
    }

    if (vote.targetType === 'card') {
      cardTotalVotes.set(
        vote.targetId,
        (cardTotalVotes.get(vote.targetId) ?? 0) + vote.count,
      );
      if (isViewerVote) {
        cardMyVotes.set(
          vote.targetId,
          (cardMyVotes.get(vote.targetId) ?? 0) + vote.count,
        );
      }
    } else {
      groupTotalVotes.set(
        vote.targetId,
        (groupTotalVotes.get(vote.targetId) ?? 0) + vote.count,
      );
      if (isViewerVote) {
        groupMyVotes.set(
          vote.targetId,
          (groupMyVotes.get(vote.targetId) ?? 0) + vote.count,
        );
      }
    }
  }

  // Group reactions per card.
  const reactionsByCard = new Map<string, Partial<Record<ReactionEmoji, number>>>();
  const myReactionsByCard = new Map<string, ReactionEmoji[]>();
  for (const reaction of raw.reactions) {
    // Rows outside the curated set (pre-#42 data) are not part of the DTO
    // contract; they are dropped from the view rather than widened into it.
    if (!isReactionEmoji(reaction.emoji)) continue;
    let counts = reactionsByCard.get(reaction.cardId);
    if (!counts) {
      counts = {};
      reactionsByCard.set(reaction.cardId, counts);
    }
    counts[reaction.emoji] = (counts[reaction.emoji] ?? 0) + 1;

    if (
      viewerParticipantHash !== null &&
      reaction.reactorTokenHash === viewerParticipantHash
    ) {
      let mine = myReactionsByCard.get(reaction.cardId);
      if (!mine) {
        mine = [];
        myReactionsByCard.set(reaction.cardId, mine);
      }
      if (!mine.includes(reaction.emoji)) {
        mine.push(reaction.emoji);
      }
    }
  }

  // Group comments per card.
  const commentsByCard = new Map<string, CommentViewDTO[]>();
  for (const comment of raw.comments) {
    let list = commentsByCard.get(comment.cardId);
    if (!list) {
      list = [];
      commentsByCard.set(comment.cardId, list);
    }
    list.push({
      id: comment.id,
      cardId: comment.cardId,
      content: comment.content,
      isMine:
        viewerParticipantHash !== null &&
        comment.authorTokenHash === viewerParticipantHash,
      createdAt: comment.createdAt,
    });
  }

  // Count cards per column and track member cards per group.
  const cardCountByColumn = new Map<string, number>();
  const cardIdsByGroup = new Map<string, string[]>();
  for (const card of raw.cards) {
    cardCountByColumn.set(
      card.columnId,
      (cardCountByColumn.get(card.columnId) ?? 0) + 1,
    );
    if (card.groupId !== null) {
      let ids = cardIdsByGroup.get(card.groupId);
      if (!ids) {
        ids = [];
        cardIdsByGroup.set(card.groupId, ids);
      }
      ids.push(card.id);
    }
  }

  const columns: ColumnDTO[] = [...raw.columns]
    .sort((a, b) => a.position - b.position)
    .map((column) => ({
      id: column.id,
      title: column.title,
      accent: column.accent,
      position: column.position,
      isActionColumn: column.isActionColumn,
      cardCount: cardCountByColumn.get(column.id) ?? 0,
    }));

  const cards: CardViewDTO[] = raw.cards.map((card) => {
    const isMine =
      viewerParticipantHash !== null &&
      card.authorTokenHash === viewerParticipantHash;
    const isRedacted = board.isBlurred && !isMine;
    const rawComments = isRedacted ? [] : (commentsByCard.get(card.id) ?? []);
    const totalVotes = cardTotalVotes.get(card.id) ?? 0;
    const myVotes = cardMyVotes.get(card.id) ?? 0;

    return {
      id: card.id,
      columnId: card.columnId,
      groupId: card.groupId,
      content: isRedacted ? '' : card.content,
      redacted: isRedacted,
      ...(isRedacted
        ? { placeholderLines: computePlaceholderLines(card.content) }
        : {}),
      isMine,
      isActionItem: isRedacted ? false : card.isActionItem,
      actionDone: isRedacted ? false : card.actionDone,
      actionOwner: isRedacted ? '' : card.actionOwner,
      votes: board.blindVoting || isRedacted ? null : totalVotes,
      myVotes: isRedacted ? 0 : myVotes,
      reactions: isRedacted ? {} : (reactionsByCard.get(card.id) ?? {}),
      myReactions: isRedacted ? [] : (myReactionsByCard.get(card.id) ?? []),
      commentCount: rawComments.length,
      comments: rawComments,
      createdAt: card.createdAt,
      updatedAt: card.updatedAt,
    };
  });

  const projectedCardsById = new Map(cards.map((card) => [card.id, card]));

  const groups: CardGroupDTO[] = raw.groups.map((group) => {
    const memberCardIds = cardIdsByGroup.get(group.id) ?? [];
    const isGroupRedacted =
      board.isBlurred &&
      memberCardIds.some(
        (cardId) => projectedCardsById.get(cardId)?.redacted === true,
      );

    if (isGroupRedacted) {
      return {
        id: group.id,
        columnId: group.columnId,
        title: '',
        redacted: true,
        cardIds: memberCardIds,
        votes: null,
        myVotes: 0,
        createdAt: group.createdAt,
      };
    }

    let combinedTotal = groupTotalVotes.get(group.id) ?? 0;
    let combinedMine = groupMyVotes.get(group.id) ?? 0;

    for (const cardId of memberCardIds) {
      combinedTotal += cardTotalVotes.get(cardId) ?? 0;
      combinedMine += cardMyVotes.get(cardId) ?? 0;
    }

    return {
      id: group.id,
      columnId: group.columnId,
      title: group.title,
      redacted: false,
      cardIds: memberCardIds,
      votes: board.blindVoting ? null : combinedTotal,
      myVotes: combinedMine,
      createdAt: group.createdAt,
    };
  });

  const remainingVotes =
    board.voteLimit === null
      ? null
      : Math.max(0, board.voteLimit - viewerTotalVotes);

  return {
    id: board.id,
    title: board.title,
    subtitle: board.subtitle,
    templateId: board.templateId,
    isBlurred: board.isBlurred,
    blindVoting: board.blindVoting,
    isLocked: board.isLocked,
    allowParticipantGroup: board.allowParticipantGroup,
    voteLimit: board.voteLimit,
    maxVotesPerCard: board.maxVotesPerCard,
    remainingVotes,
    isFacilitator,
    facilitation: {
      myReady: viewerParticipantHash !== null && raw.readyParticipantHashes.includes(viewerParticipantHash),
      readyCount: isFacilitator ? raw.readyParticipantHashes.length : null,
      spotlight: isSpotlightAvailable(board) ? raw.spotlight : null,
    },
    timer: {
      endsAt: board.timerEndsAt,
      remainingMs: board.timerRemainingMs,
      durationMs: board.timerDurationMs,
    },
    version: board.version,
    retentionDays: board.retentionDays,
    createdAt: board.createdAt,
    lastActiveAt: board.lastActiveAt,
    columns,
    groups,
    cards,
  };
}

interface SnapshotDeltaIndex {
  readonly cardsById: Map<string, RawCardRow>;
  readonly groupsById: Map<string, RawCardGroupRow>;
  readonly cardIdsByGroup: Map<string, string[]>;
  readonly cardTotalVotes: Map<string, number>;
  readonly groupTotalVotes: Map<string, number>;
  readonly cardVotesByVoter: Map<string, Map<string, number>>;
  readonly groupVotesByVoter: Map<string, Map<string, number>>;
  readonly totalVotesByVoter: Map<string, number>;
  readonly commentsByCard: Map<string, RawCommentRow[]>;
  readonly commentsById: Map<string, RawCommentRow>;
  readonly reactionsByCard: Map<string, Partial<Record<ReactionEmoji, number>>>;
  readonly reactionsByCardAndVoter: Map<string, Map<string, ReactionEmoji[]>>;
  readonly readySet: Set<string>;
}

const snapshotDeltaIndexCache = new WeakMap<RawBoardSnapshot, SnapshotDeltaIndex>();

function getSnapshotDeltaIndex(raw: RawBoardSnapshot): SnapshotDeltaIndex {
  const cached = snapshotDeltaIndexCache.get(raw);
  if (cached) return cached;

  const cardsById = new Map<string, RawCardRow>();
  const cardIdsByGroup = new Map<string, string[]>();
  for (const card of raw.cards) {
    cardsById.set(card.id, card);
    if (card.groupId !== null) {
      let ids = cardIdsByGroup.get(card.groupId);
      if (!ids) {
        ids = [];
        cardIdsByGroup.set(card.groupId, ids);
      }
      ids.push(card.id);
    }
  }

  const groupsById = new Map<string, RawCardGroupRow>();
  for (const group of raw.groups) {
    groupsById.set(group.id, group);
  }

  const cardTotalVotes = new Map<string, number>();
  const groupTotalVotes = new Map<string, number>();
  const cardVotesByVoter = new Map<string, Map<string, number>>();
  const groupVotesByVoter = new Map<string, Map<string, number>>();
  const totalVotesByVoter = new Map<string, number>();

  for (const vote of raw.votes) {
    totalVotesByVoter.set(
      vote.voterTokenHash,
      (totalVotesByVoter.get(vote.voterTokenHash) ?? 0) + vote.count,
    );
    const totals = vote.targetType === 'card' ? cardTotalVotes : groupTotalVotes;
    const byVoterMap = vote.targetType === 'card' ? cardVotesByVoter : groupVotesByVoter;
    totals.set(vote.targetId, (totals.get(vote.targetId) ?? 0) + vote.count);

    let perVoter = byVoterMap.get(vote.targetId);
    if (!perVoter) {
      perVoter = new Map<string, number>();
      byVoterMap.set(vote.targetId, perVoter);
    }
    perVoter.set(
      vote.voterTokenHash,
      (perVoter.get(vote.voterTokenHash) ?? 0) + vote.count,
    );
  }

  const commentsByCard = new Map<string, RawCommentRow[]>();
  const commentsById = new Map<string, RawCommentRow>();
  for (const comment of raw.comments) {
    commentsById.set(comment.id, comment);
    let list = commentsByCard.get(comment.cardId);
    if (!list) {
      list = [];
      commentsByCard.set(comment.cardId, list);
    }
    list.push(comment);
  }

  const reactionsByCard = new Map<string, Partial<Record<ReactionEmoji, number>>>();
  const reactionsByCardAndVoter = new Map<string, Map<string, ReactionEmoji[]>>();
  for (const reaction of raw.reactions) {
    if (!isReactionEmoji(reaction.emoji)) continue;
    let counts = reactionsByCard.get(reaction.cardId);
    if (!counts) {
      counts = {};
      reactionsByCard.set(reaction.cardId, counts);
    }
    counts[reaction.emoji] = (counts[reaction.emoji] ?? 0) + 1;

    let byVoter = reactionsByCardAndVoter.get(reaction.cardId);
    if (!byVoter) {
      byVoter = new Map<string, ReactionEmoji[]>();
      reactionsByCardAndVoter.set(reaction.cardId, byVoter);
    }
    let mine = byVoter.get(reaction.reactorTokenHash);
    if (!mine) {
      mine = [];
      byVoter.set(reaction.reactorTokenHash, mine);
    }
    if (!mine.includes(reaction.emoji)) {
      mine.push(reaction.emoji);
    }
  }

  const index: SnapshotDeltaIndex = {
    cardsById,
    groupsById,
    cardIdsByGroup,
    cardTotalVotes,
    groupTotalVotes,
    cardVotesByVoter,
    groupVotesByVoter,
    totalVotesByVoter,
    commentsByCard,
    commentsById,
    reactionsByCard,
    reactionsByCardAndVoter,
    readySet: new Set(raw.readyParticipantHashes),
  };
  snapshotDeltaIndexCache.set(raw, index);
  return index;
}

function isRoutineDeltaEvent(event: RawBoardMutationEvent): boolean {
  switch (event.type) {
    case 'card:upserted':
    case 'vote:updated':
    case 'comment:created':
    case 'comment:deleted':
    case 'reaction:updated':
    case 'timer:updated':
    case 'facilitation:updated':
      return true;
    case 'board:updated':
      return event.patch.isBlurred === undefined && event.patch.blindVoting === undefined;
    default:
      return false;
  }
}

function projectSingleCardForViewer(
  raw: RawBoardSnapshot,
  index: SnapshotDeltaIndex,
  card: RawCardRow,
  viewerParticipantHash: string | null,
): CardViewDTO {
  const { board } = raw;
  const isMine =
    viewerParticipantHash !== null &&
    card.authorTokenHash === viewerParticipantHash;
  const isRedacted = board.isBlurred && !isMine;
  const rawComments = isRedacted
    ? []
    : (index.commentsByCard.get(card.id) ?? []).map((comment) => ({
        id: comment.id,
        cardId: comment.cardId,
        content: comment.content,
        isMine:
          viewerParticipantHash !== null &&
          comment.authorTokenHash === viewerParticipantHash,
        createdAt: comment.createdAt,
      }));
  const totalVotes = index.cardTotalVotes.get(card.id) ?? 0;
  const myVotes =
    viewerParticipantHash === null
      ? 0
      : (index.cardVotesByVoter.get(card.id)?.get(viewerParticipantHash) ?? 0);
  const reactionCounts = index.reactionsByCard.get(card.id);
  const myReactions =
    viewerParticipantHash === null
      ? []
      : [...(index.reactionsByCardAndVoter.get(card.id)?.get(viewerParticipantHash) ?? [])];

  return {
    id: card.id,
    columnId: card.columnId,
    groupId: card.groupId,
    content: isRedacted ? '' : card.content,
    redacted: isRedacted,
    ...(isRedacted
      ? { placeholderLines: computePlaceholderLines(card.content) }
      : {}),
    isMine,
    isActionItem: isRedacted ? false : card.isActionItem,
    actionDone: isRedacted ? false : card.actionDone,
    actionOwner: isRedacted ? '' : card.actionOwner,
    votes: board.blindVoting || isRedacted ? null : totalVotes,
    myVotes: isRedacted ? 0 : myVotes,
    reactions: isRedacted ? {} : (reactionCounts ? { ...reactionCounts } : {}),
    myReactions: isRedacted ? [] : myReactions,
    commentCount: rawComments.length,
    comments: rawComments,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
  };
}

function projectRoutineDeltaEvents(
  raw: RawBoardSnapshot,
  rawEvents: readonly RawBoardMutationEvent[],
  viewerParticipantHash: string | null,
  isFacilitator: boolean,
): BoardEvent[] {
  const index = getSnapshotDeltaIndex(raw);
  const { board } = raw;
  const viewerTotalVotes =
    viewerParticipantHash === null
      ? 0
      : (index.totalVotesByVoter.get(viewerParticipantHash) ?? 0);
  const remainingVotes =
    board.voteLimit === null
      ? null
      : Math.max(0, board.voteLimit - viewerTotalVotes);

  const events: BoardEvent[] = [];
  for (const rawEvent of rawEvents) {
    switch (rawEvent.type) {
      case 'card:upserted': {
        const card = index.cardsById.get(rawEvent.cardId);
        if (card) {
          events.push({
            type: 'card:upserted',
            version: rawEvent.version,
            card: projectSingleCardForViewer(raw, index, card, viewerParticipantHash),
          });
        }
        break;
      }
      case 'vote:updated': {
        if (rawEvent.targetType === 'card') {
          const card = index.cardsById.get(rawEvent.targetId);
          if (card) {
            const isMine =
              viewerParticipantHash !== null &&
              card.authorTokenHash === viewerParticipantHash;
            const isRedacted = board.isBlurred && !isMine;
            const totalVotes = index.cardTotalVotes.get(card.id) ?? 0;
            const myVotes =
              viewerParticipantHash === null
                ? 0
                : (index.cardVotesByVoter.get(card.id)?.get(viewerParticipantHash) ?? 0);
            events.push({
              type: 'vote:updated',
              version: rawEvent.version,
              targetType: 'card',
              targetId: rawEvent.targetId,
              totalVotes: board.blindVoting || isRedacted ? null : totalVotes,
              myVotes: isRedacted ? 0 : myVotes,
              remainingVotes,
            });
          }
        } else {
          const group = index.groupsById.get(rawEvent.targetId);
          if (group) {
            const memberCardIds = index.cardIdsByGroup.get(group.id) ?? [];
            const isGroupRedacted =
              board.isBlurred &&
              memberCardIds.some((cardId) => {
                const member = index.cardsById.get(cardId);
                return member !== undefined && (viewerParticipantHash === null || member.authorTokenHash !== viewerParticipantHash);
              });
            if (isGroupRedacted) {
              events.push({
                type: 'vote:updated',
                version: rawEvent.version,
                targetType: 'group',
                targetId: rawEvent.targetId,
                totalVotes: null,
                myVotes: 0,
                remainingVotes,
              });
            } else {
              let combinedTotal = index.groupTotalVotes.get(group.id) ?? 0;
              let combinedMine =
                viewerParticipantHash === null
                  ? 0
                  : (index.groupVotesByVoter.get(group.id)?.get(viewerParticipantHash) ?? 0);
              for (const cardId of memberCardIds) {
                combinedTotal += index.cardTotalVotes.get(cardId) ?? 0;
                if (viewerParticipantHash !== null) {
                  combinedMine += index.cardVotesByVoter.get(cardId)?.get(viewerParticipantHash) ?? 0;
                }
              }
              events.push({
                type: 'vote:updated',
                version: rawEvent.version,
                targetType: 'group',
                targetId: rawEvent.targetId,
                totalVotes: board.blindVoting ? null : combinedTotal,
                myVotes: combinedMine,
                remainingVotes,
              });
            }
          }
        }
        break;
      }
      case 'comment:created': {
        const card = index.cardsById.get(rawEvent.cardId);
        if (!card) break;
        const isMine =
          viewerParticipantHash !== null &&
          card.authorTokenHash === viewerParticipantHash;
        if (board.isBlurred && !isMine) break;
        const comment = index.commentsById.get(rawEvent.commentId);
        if (comment && comment.cardId === card.id) {
          events.push({
            type: 'comment:created',
            version: rawEvent.version,
            cardId: rawEvent.cardId,
            comment: {
              id: comment.id,
              cardId: comment.cardId,
              content: comment.content,
              isMine:
                viewerParticipantHash !== null &&
                comment.authorTokenHash === viewerParticipantHash,
              createdAt: comment.createdAt,
            },
          });
        }
        break;
      }
      case 'comment:deleted': {
        const card = index.cardsById.get(rawEvent.cardId);
        if (!card) break;
        const isMine =
          viewerParticipantHash !== null &&
          card.authorTokenHash === viewerParticipantHash;
        if (!(board.isBlurred && !isMine)) {
          events.push({
            type: 'comment:deleted',
            version: rawEvent.version,
            cardId: rawEvent.cardId,
            commentId: rawEvent.commentId,
          });
        }
        break;
      }
      case 'reaction:updated': {
        const card = index.cardsById.get(rawEvent.cardId);
        if (!card) break;
        const isMine =
          viewerParticipantHash !== null &&
          card.authorTokenHash === viewerParticipantHash;
        if (!(board.isBlurred && !isMine)) {
          const counts = index.reactionsByCard.get(card.id);
          const myReactions =
            viewerParticipantHash === null
              ? []
              : [...(index.reactionsByCardAndVoter.get(card.id)?.get(viewerParticipantHash) ?? [])];
          events.push({
            type: 'reaction:updated',
            version: rawEvent.version,
            cardId: rawEvent.cardId,
            counts: counts ? { ...counts } : {},
            myReactions,
          });
        }
        break;
      }
      case 'timer:updated':
        events.push({
          ...rawEvent,
          timer: {
            endsAt: board.timerEndsAt,
            remainingMs: board.timerRemainingMs,
            durationMs: board.timerDurationMs,
          },
        });
        break;
      case 'facilitation:updated':
        events.push({
          ...rawEvent,
          facilitation: {
            myReady: viewerParticipantHash !== null && index.readySet.has(viewerParticipantHash),
            readyCount: isFacilitator ? raw.readyParticipantHashes.length : null,
            spotlight: isSpotlightAvailable(board) ? raw.spotlight : null,
          },
        });
        break;
      case 'board:updated':
        events.push({
          type: 'board:updated',
          version: rawEvent.version,
          patch: rawEvent.patch,
        });
        break;
    }
  }
  return events;
}

/**
 * Projects raw domain mutation events into viewer-scoped `BoardEvent`s,
 * using a shared per-snapshot index for routine deltas and full
 * `projectBoardForViewer` projection for snapshots and privacy transitions.
 */
export function projectMutationEventsForViewer(
  rawSnapshot: RawBoardSnapshot,
  rawEvents: readonly RawBoardMutationEvent[],
  viewerParticipantHash: string | null,
  isFacilitator: boolean,
): BoardEvent[] {
  if (rawEvents.length > 0 && rawEvents.every(isRoutineDeltaEvent)) {
    return projectRoutineDeltaEvents(
      rawSnapshot,
      rawEvents,
      viewerParticipantHash,
      isFacilitator,
    );
  }

  const projected = projectBoardForViewer(
    rawSnapshot,
    viewerParticipantHash,
    isFacilitator,
  );
  if (rawEvents.some((event) =>
    event.type === 'board:snapshot' ||
    (event.type === 'board:updated' &&
      (event.patch.isBlurred !== undefined || event.patch.blindVoting !== undefined)),
  )) {
    // Privacy transitions change the presentation of existing Cards and Votes.
    return [{
      type: 'board:snapshot',
      version: projected.version,
      serverNow: Date.now(),
      board: projected,
    }];
  }

  const cardsById = new Map(projected.cards.map((card) => [card.id, card]));
  const columnsById = new Map(
    projected.columns.map((column) => [column.id, column]),
  );

  const events: BoardEvent[] = [];
  for (const rawEvent of rawEvents) {
    switch (rawEvent.type) {
      case 'vote:updated': {
        const target = rawEvent.targetType === 'card'
          ? cardsById.get(rawEvent.targetId)
          : projected.groups.find((group) => group.id === rawEvent.targetId);
        if (target) {
          events.push({
            type: 'vote:updated',
            version: rawEvent.version,
            targetType: rawEvent.targetType,
            targetId: rawEvent.targetId,
            totalVotes: target.votes,
            myVotes: target.myVotes,
            remainingVotes: projected.remainingVotes,
          });
        }
        break;
      }
      case 'timer:updated':
        events.push({ ...rawEvent, timer: projected.timer });
        break;
      case 'facilitation:updated':
        events.push({ ...rawEvent, facilitation: projected.facilitation });
        break;
      case 'board:updated':
        events.push({
          type: 'board:updated',
          version: rawEvent.version,
          patch: rawEvent.patch,
        });
        break;
      case 'card:upserted': {
        const card = cardsById.get(rawEvent.cardId);
        if (card) {
          events.push({
            type: 'card:upserted',
            version: rawEvent.version,
            card,
          });
        }
        break;
      }
      case 'card:deleted':
        events.push({
          type: 'card:deleted',
          version: rawEvent.version,
          cardId: rawEvent.cardId,
        });
        break;
      case 'reaction:updated': {
        const card = cardsById.get(rawEvent.cardId);
        if (card && !card.redacted) {
          events.push({
            type: 'reaction:updated',
            version: rawEvent.version,
            cardId: rawEvent.cardId,
            counts: card.reactions,
            myReactions: card.myReactions,
          });
        }
        break;
      }
      case 'comment:created': {
        const card = cardsById.get(rawEvent.cardId);
        if (!card || card.redacted) break;
        const comment = card.comments.find((item) => item.id === rawEvent.commentId);
        if (comment) {
          events.push({
            type: 'comment:created',
            version: rawEvent.version,
            cardId: rawEvent.cardId,
            comment,
          });
        }
        break;
      }
      case 'comment:deleted': {
        const card = cardsById.get(rawEvent.cardId);
        if (card && !card.redacted) {
          events.push({
            type: 'comment:deleted',
            version: rawEvent.version,
            cardId: rawEvent.cardId,
            commentId: rawEvent.commentId,
          });
        }
        break;
      }
      case 'column:upserted': {
        const column = columnsById.get(rawEvent.columnId);
        if (column) {
          events.push({
            type: 'column:upserted',
            version: rawEvent.version,
            column,
          });
        }
        break;
      }
      case 'column:deleted':
        events.push({
          type: 'column:deleted',
          version: rawEvent.version,
          columnId: rawEvent.columnId,
        });
        break;
      case 'columns:reordered':
        events.push({
          type: 'columns:reordered',
          version: rawEvent.version,
          columnIds: rawEvent.columnIds,
        });
        break;
      case 'group:upserted': {
        const group = projected.groups.find((item) => item.id === rawEvent.groupId);
        if (group) {
          events.push({
            type: 'group:upserted',
            version: rawEvent.version,
            group: {
              ...group,
              cardIds: [...group.cardIds],
            },
          });
        }
        break;
      }
      case 'group:dissolved':
        events.push({
          type: 'group:dissolved',
          version: rawEvent.version,
          groupId: rawEvent.groupId,
        });
        break;
    }
  }

  if (rawEvents.some((event) =>
    event.type === 'card:deleted' || event.type === 'column:deleted' || event.type === 'group:dissolved',
  )) {
    events.push({
      type: 'vote:balance',
      version: projected.version,
      remainingVotes: projected.remainingVotes,
    });
  }

  return events;
}
