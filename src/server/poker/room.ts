import 'server-only';

import { safeParse } from 'valibot';

import { pokerDiscardDecision, type PokerDiscardIntent } from '../../lib/poker-discard-policy';
import { isSamePokerDeck } from '../../lib/poker-deck-policy';
import { PokerDisplayName, PokerRoomNameInput } from '../../lib/poker-schemas';
import {
  POKER_DECK_CHOICE_LIMIT,
  POKER_DECK_PRESETS,
  POKER_DEFAULT_ROOM_NAME,
  POKER_MAX_CUSTOM_DECK_CHOICES,
  POKER_MAX_PARTICIPANTS,
  POKER_MAX_STORIES,
  unresolvedPokerRoundId,
  type PokerDeckType,
  type PokerDeleteResult,
  type PokerParticipant,
  type PokerResult,
  type PokerRoomCommand,
  type PokerRoomView,
  type PokerRoundView,
  type PokerStory,
} from '../../lib/poker-types';
import type { PokerSharingResult } from '../../lib/poker-sharing-types';
import { generateEntityId } from '../crypto';
import type { SqlRunner } from '../db/sql-runner';
import { facilitatorTokenHashesMatch } from '../facilitator-capability';

const ROOM_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export function computePokerRoomExpiryAt(now: number): number {
  return now + ROOM_TTL_MS;
}
const notFound = {
  ok: false,
  code: 'ROOM_NOT_FOUND',
  message: 'This Room is no longer available.',
} as const;

const roomClosed = {
  ok: false,
  code: 'ROOM_CLOSED',
  message: 'This Room is closed.',
} as const;

const forbidden = {
  ok: false,
  code: 'FORBIDDEN',
  message: 'Facilitator access is required.',
} as const;
export const invalidPokerFacilitatorLink = {
  ok: false,
  code: 'INVALID_LINK',
  message: 'This Co-Facilitator Link is invalid or has expired.',
} as const;
const linkReplaced = {
  ok: false,
  code: 'LINK_REPLACED',
  message: 'The Co-Facilitator Link was already replaced. Show the current link to try again.',
} as const;
export const pokerRoomRateLimited = {
  ok: false,
  code: 'RATE_LIMITED',
  message: 'Too many changes. Try again shortly.',
} as const;

export type PokerRoomWriteSuccess = Extract<PokerResult<StoredPokerRoom>, { ok: true }> & { updated?: true };

export type PokerRoomLookupResult =
  | { status: 'found'; room: StoredPokerRoom }
  | { status: 'expired' }
  | { status: 'missing' };

type PokerSharingWrite =
  | (Extract<PokerSharingResult<never>, { ok: false }> & { expired?: true })
  | PokerRoomWriteSuccess;

export interface PokerFacilitatorCapability {
  hash: string;
  encrypted: string;
  revision: number;
}

const storyMissing = {
  ok: false,
  code: 'INVALID_INPUT',
  message: 'That Story is no longer in the queue.',
} as const;

const storyLocked = {
  ok: false,
  code: 'STORY_LOCKED',
  message: 'Unlock this Story before changing it.',
} as const;

const roundChanged = {
  ok: false,
  code: 'ROUND_CHANGED',
  message: 'The Voting Round has changed. Check the active Story and try again.',
} as const;
const discardRequired = {
  ok: false,
  code: 'ROUND_CHANGED',
  message: 'Confirm that you want to discard the current Voting Round before switching Stories.',
} as const;
const lockDiscardRequired = {
  ok: false,
  code: 'ROUND_CHANGED',
  message: 'Confirm that you want to discard the current Voting Round before locking this Story.',
} as const;
const deleteDiscardRequired = {
  ok: false,
  code: 'ROUND_CHANGED',
  message: 'Confirm that you want to discard the current Voting Round before deleting this Story.',
} as const;
const editDiscardRequired = {
  ok: false,
  code: 'ROUND_CHANGED',
  message: 'Confirm that you want to restart the current Voting Round before editing this Story title.',
} as const;
const deckDiscardRequired = {
  ok: false,
  code: 'ROUND_CHANGED',
  message: 'Confirm that you want to restart the current Voting Round before changing the Deck.',
} as const;

const invalidDeckChoice = {
  ok: false,
  code: 'INVALID_INPUT',
  message: 'Choose a value from the Deck.',
} as const;

const participantLimitReached = {
  ok: false,
  code: 'INVALID_INPUT',
  message: `This Room has reached its limit of ${POKER_MAX_PARTICIPANTS} Participants.`,
} as const;

const storyLimitReached = {
  ok: false,
  code: 'INVALID_INPUT',
  message: `This Room has reached its limit of ${POKER_MAX_STORIES} Stories. Delete a Story before adding another.`,
} as const;

const deckChoiceCountLimitReached = {
  ok: false,
  code: 'INVALID_INPUT',
  message: `Enter ${POKER_MAX_CUSTOM_DECK_CHOICES} Deck choices or fewer.`,
} as const;

const deckChoiceLengthLimitReached = {
  ok: false,
  code: 'INVALID_INPUT',
  message: `Keep each Deck choice to ${POKER_DECK_CHOICE_LIMIT} characters or fewer.`,
} as const;

interface StoredVotingRound {
  id: string;
  phase: 'open' | 'revealed' | 'accepted';
  ballots: Record<string, string>;
}

function startVotingRound(): StoredVotingRound {
  return { id: generateEntityId(), phase: 'open', ballots: {} };
}

function storedDiscardDecision(
  room: StoredPokerRoom,
  intent: PokerDiscardIntent,
  targetsActiveRound: boolean,
  confirmedRoundId?: string,
) {
  const round = room.round;
  return pokerDiscardDecision(intent, targetsActiveRound, round && {
    id: round.id,
    phase: round.phase,
    hasVotes: Object.keys(round.ballots).length > 0,
  }, confirmedRoundId);
}

function validateActiveRoundDiscard(
  room: StoredPokerRoom,
  command: { type: PokerDiscardIntent; discardRoundId?: string },
  targetsActiveRound: boolean,
  requiredError: typeof roundChanged | typeof discardRequired | typeof lockDiscardRequired
    | typeof deleteDiscardRequired | typeof editDiscardRequired,
) {
  const decision = storedDiscardDecision(room, command.type, targetsActiveRound, command.discardRoundId);
  if (decision.type === 'stale') return roundChanged;
  if (decision.type === 'confirm') return requiredError;
  return null;
}

interface StoredParticipant extends PokerParticipant {
  hash: string;
}

export interface StoredPokerRoom {
  id: string;
  name: string;
  version: number;
  expiresAt: number;
  participants: StoredParticipant[];
  closedAt?: number;
  closedFacilitatorHashes?: string[];
  facilitatorCapability?: PokerFacilitatorCapability;
  pendingFacilitatorClaims?: string[];
  stories: PokerStory[];
  activeStoryId: string | null;
  deck: readonly string[];
  deckType: PokerDeckType;
  round: StoredVotingRound | null;
}

export function pokerDeckContains(room: StoredPokerRoom, choice: string): boolean {
  return room.deck.includes(choice);
}

export function pokerDisplayName(input: unknown): string | undefined {
  const parsed = safeParse(PokerDisplayName, input);
  return parsed.success ? parsed.output : undefined;
}

export function pokerRoomName(input: unknown): string | undefined {
  if (input === undefined || input === null) return POKER_DEFAULT_ROOM_NAME;
  const parsed = safeParse(PokerRoomNameInput, input);
  return parsed.success ? parsed.output : undefined;
}

function projectParticipant(p: StoredParticipant): PokerParticipant {
  return { id: p.id, displayName: p.displayName, isFacilitator: p.isFacilitator };
}

export function pokerParticipant(room: StoredPokerRoom, hash: string): PokerParticipant | null {
  const participant = room.participants.find((p) => p.hash === hash);
  return participant ? projectParticipant(participant) : null;
}

function projectRound(room: StoredPokerRoom, viewerId: string): PokerRoundView | null {
  const round = room.round;
  if (!round) return null;

  if (round.phase === 'open') {
    return {
      id: round.id,
      phase: 'open',
      ownChoice: round.ballots[viewerId] ?? null,
      submittedParticipantIds: Object.keys(round.ballots),
    };
  }

  if (round.phase !== 'revealed' && round.phase !== 'accepted') return null;

  return {
    id: round.id,
    phase: round.phase,
    ballots: room.participants.flatMap(({ id, displayName }) => {
      const choice = round.ballots[id];
      return choice === undefined ? [] : [{ participantId: id, displayName, choice }];
    }),
  };
}

export function pokerCanDeleteRoom(room: StoredPokerRoom, hash: string): boolean {
  return room.closedAt === undefined
    ? pokerParticipant(room, hash)?.isFacilitator === true
    : room.closedFacilitatorHashes?.includes(hash) === true;
}

export function projectPokerRoom(room: StoredPokerRoom, hash: string): PokerRoomView {
  if (room.closedAt !== undefined) {
    return {
      closed: true,
      id: room.id,
      name: room.name,
      version: room.version,
      canDelete: pokerCanDeleteRoom(room, hash),
      stories: room.stories.map(({ title, status, acceptedEstimate }) => ({
        title, status, ...(acceptedEstimate === undefined ? {} : { acceptedEstimate }),
      })),
    };
  }

  const viewer = pokerParticipant(room, hash);
  return {
    closed: false,
    id: room.id,
    name: room.name,
    version: room.version,
    viewer,
    ...(viewer?.isFacilitator && room.facilitatorCapability
      ? { facilitatorLinkRevision: room.facilitatorCapability.revision }
      : {}),
    participants: viewer ? room.participants.map(projectParticipant) : [],
    stories: viewer ? room.stories : [],
    activeStoryId: viewer ? room.activeStoryId : null,
    deck: viewer ? room.deck : [],
    deckType: viewer ? room.deckType : 'fibonacci',
    round: viewer ? projectRound(room, viewer.id) : null,
  };
}

function normalizeStoredRoom(data: string): StoredPokerRoom {
  const room = JSON.parse(data) as StoredPokerRoom;
  room.name = typeof room.name === 'string' && room.name.trim() ? room.name.trim() : POKER_DEFAULT_ROOM_NAME;
  room.stories ??= [];
  for (const story of room.stories) story.locked ??= false;
  room.activeStoryId ??= null;
  room.deck ??= POKER_DECK_PRESETS.fibonacci;
  room.deckType ??= 'fibonacci';
  room.round ??= null;
  return room;
}

export class PokerRoomStorage {
  private ready = false;

  constructor(private readonly db: SqlRunner) {}

  hasSchema(): boolean {
    if (!this.ready) {
      this.ready = Boolean(this.db.get(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'poker_rooms'",
      ));
    }
    return this.ready;
  }

  /**
   * Resets cached schema state after Durable Object `storage.deleteAll()` wipes
   * all SQLite tables on a live instance.
   */
  resetSchemaState(): void {
    this.ready = false;
  }

  private ensureSchema(): void {
    if (this.hasSchema()) return;
    this.db.exec(`CREATE TABLE IF NOT EXISTS poker_rooms (
      id TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL,
      data TEXT NOT NULL
    )`);
    this.db.exec('CREATE INDEX IF NOT EXISTS poker_rooms_expiry ON poker_rooms(expires_at)');
    this.ready = true;
  }

  isAvailable(id: string, now: number = Date.now()): boolean {
    return this.hasSchema() && Boolean(this.db.get(
      'SELECT 1 FROM poker_rooms WHERE id = ? AND expires_at > ?',
      id,
      now,
    ));
  }

  liveVersion(id: string, now: number): number | null {
    if (!this.hasSchema()) return null;
    return this.db.get<{ version: number }>(
      "SELECT json_extract(data, '$.version') AS version FROM poker_rooms WHERE id = ? AND expires_at > ?",
      id,
      now,
    )?.version ?? null;
  }

  snapshot(id: string, now: number = Date.now()): StoredPokerRoom | null {
    if (!this.hasSchema()) return null;
    const row = this.db.get<{ data: string }>(
      'SELECT data FROM poker_rooms WHERE id = ? AND expires_at > ?',
      id,
      now,
    );
    return row ? normalizeStoredRoom(row.data) : null;
  }

  /**
   * Loads a Room by ID and distinguishes missing vs lazily expired records.
   * When an expired record is found, it is deleted from SQLite so subsequent
   * lookups observe `'missing'`.
   */
  lookup(id: string, now: number = Date.now()): PokerRoomLookupResult {
    if (!this.hasSchema()) return { status: 'missing' };
    const row = this.db.get<{ expires_at: number; data: string }>(
      'SELECT expires_at, data FROM poker_rooms WHERE id = ?',
      id,
    );
    if (!row) return { status: 'missing' };
    if (row.expires_at <= now) {
      this.db.run('DELETE FROM poker_rooms WHERE id = ? AND expires_at <= ?', id, now);
      return { status: 'expired' };
    }
    return { status: 'found', room: normalizeStoredRoom(row.data) };
  }

  read(id: string, hash: string, now: number = Date.now()): PokerRoomView | null {
    const room = this.snapshot(id, now);
    return room && projectPokerRoom(room, hash);
  }

  create(
    id: string,
    hash: string,
    displayName: string,
    name = POKER_DEFAULT_ROOM_NAME,
    now: number = Date.now(),
  ): StoredPokerRoom {
    this.ensureSchema();
    const room: StoredPokerRoom = {
      id,
      name: name.trim() || POKER_DEFAULT_ROOM_NAME,
      version: 1,
      expiresAt: computePokerRoomExpiryAt(now),
      participants: [{ id: generateEntityId(), hash, displayName, isFacilitator: true }],
      stories: [],
      activeStoryId: null,
      deck: POKER_DECK_PRESETS.fibonacci,
      deckType: 'fibonacci',
      round: null,
    };
    this.db.run(
      'INSERT INTO poker_rooms (id, expires_at, data) VALUES (?, ?, ?)',
      id,
      room.expiresAt,
      JSON.stringify(room),
    );
    return room;
  }

  mutate(
    id: string,
    hash: string,
    command: PokerRoomCommand,
    now: number = Date.now(),
  ): (Extract<PokerResult, { ok: false }> & { expired?: true }) | PokerRoomWriteSuccess {
    return this.db.transaction(() => {
      const found = this.lookup(id, now);
      if (found.status !== 'found') {
        return found.status === 'expired' ? { ...notFound, expired: true } : notFound;
      }
      const { room } = found;

      if (room.closedAt !== undefined) {
        if (command.type === 'close-room') {
          return pokerCanDeleteRoom(room, hash) ? { ok: true, room } : forbidden;
        }
        if (command.type !== 'reopen-room') return roomClosed;
        if (!pokerCanDeleteRoom(room, hash)) return forbidden;
        delete room.closedAt;
        room.pendingFacilitatorClaims = [...new Set(room.closedFacilitatorHashes ?? [])];
        delete room.closedFacilitatorHashes;
        room.participants = [];
        delete room.facilitatorCapability;
        room.activeStoryId = null;
        room.round = null;
        for (const story of room.stories) story.locked = true;
        room.expiresAt = now + ROOM_TTL_MS;
        this.save(room);
        return { ok: true, room, updated: true };
      }

      switch (command.type) {
        case 'rename-room': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const nextName = command.name.trim() || POKER_DEFAULT_ROOM_NAME;
          if (room.name === nextName) return { ok: true, room };
          room.name = nextName;
          break;
        }
        case 'reopen-room': {
          const isAuthorized = pokerParticipant(room, hash)?.isFacilitator === true
            || room.pendingFacilitatorClaims?.includes(hash) === true;
          return isAuthorized ? { ok: true, room } : forbidden;
        }
        case 'close-room': {
          if (!pokerCanDeleteRoom(room, hash)) return forbidden;
          const discardError = validateActiveRoundDiscard(room, command, true, roundChanged);
          if (discardError) return discardError;
          room.closedAt = now;
          room.closedFacilitatorHashes = [
            ...new Set([
              ...room.participants.filter((p) => p.isFacilitator).map((p) => p.hash),
              ...(room.pendingFacilitatorClaims ?? []),
            ]),
          ];
          room.participants = [];
          delete room.facilitatorCapability;
          delete room.pendingFacilitatorClaims;
          room.activeStoryId = null;
          room.round = null;
          break;
        }
        case 'join': {
          if (pokerParticipant(room, hash)) return { ok: true, room };
          const displayName = pokerDisplayName(command.displayName);
          if (!displayName) {
            return { ok: false, code: 'INVALID_INPUT', message: 'Enter a valid Display Name.' };
          }
          if (room.participants.length >= POKER_MAX_PARTICIPANTS) {
            return participantLimitReached;
          }
          const claimed = room.pendingFacilitatorClaims?.includes(hash) ?? false;
          room.participants.push({ id: generateEntityId(), hash, displayName, isFacilitator: claimed });
          if (claimed) {
            room.pendingFacilitatorClaims = room.pendingFacilitatorClaims?.filter((claim) => claim !== hash);
          }
          break;
        }
        case 'set-deck': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const { deck } = command;
          const choices = deck.type === 'custom' ? deck.choices : POKER_DECK_PRESETS[deck.type];
          if (deck.type === 'custom') {
            if (choices.length > POKER_MAX_CUSTOM_DECK_CHOICES) {
              return deckChoiceCountLimitReached;
            }
            if (choices.some((choice) => choice.length > POKER_DECK_CHOICE_LIMIT)) {
              return deckChoiceLengthLimitReached;
            }
          }
          if (isSamePokerDeck(room, deck.type, choices)) return { ok: true, room };
          const change = storedDiscardDecision(room, command.type, room.activeStoryId !== null, command.discardRoundId);
          if (change.type === 'stale') return roundChanged;
          if (change.type === 'confirm') return deckDiscardRequired;
          room.deckType = deck.type;
          room.deck = choices;
          if (change.type === 'discard') room.round = startVotingRound();
          break;
        }
        case 'add-story': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          if (room.stories.length >= POKER_MAX_STORIES) {
            return storyLimitReached;
          }
          if (command.makeActive) {
            const discardError = validateActiveRoundDiscard(room, command, true, discardRequired);
            if (discardError) return discardError;
            if (room.activeStoryId) {
              const previousStory = room.stories.find((entry) => entry.id === room.activeStoryId);
              if (previousStory) previousStory.locked = true;
            }
            const story: PokerStory = { id: generateEntityId(), title: command.title, status: 'pending', locked: false };
            room.stories.push(story);
            room.activeStoryId = story.id;
            room.round = startVotingRound();
            break;
          }
          room.stories.push({ id: generateEntityId(), title: command.title, status: 'pending', locked: false });
          break;
        }
        case 'edit-story': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const story = room.stories.find((entry) => entry.id === command.storyId);
          if (!story) return storyMissing;
          if (story.locked) return storyLocked;
          if (story.title === command.title) return { ok: true, room };
          const isActive = room.activeStoryId === story.id;
          const discardError = validateActiveRoundDiscard(room, command, isActive, editDiscardRequired);
          if (discardError) return discardError;
          story.title = command.title;
          if (isActive && unresolvedPokerRoundId(room.round) !== undefined) {
            room.round = startVotingRound();
          }
          break;
        }
        case 'move-story': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const stories = room.stories;
          const from = stories.findIndex((entry) => entry.id === command.storyId);
          const target = stories.findIndex((entry) => entry.id === command.targetId);
          if (from < 0 || target < 0) return storyMissing;
          if (from === target) return { ok: true, room };
          const insertAt = target + Number(command.placement === 'after') - Number(from < target);
          if (from === insertAt) return { ok: true, room };
          const [story] = stories.splice(from, 1);
          stories.splice(insertAt, 0, story);
          break;
        }
        case 'correct-estimate': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const story = room.stories?.find((entry) => entry.id === command.storyId);
          if (!story) return storyMissing;
          if (story.locked) return storyLocked;
          if (story.acceptedEstimate !== command.expectedEstimate) {
            return { ok: false, code: 'INVALID_INPUT', message: 'The Accepted Estimate changed. Reopen the editor and try again.' };
          }
          if (!pokerDeckContains(room, command.choice)) return invalidDeckChoice;
          if (story.acceptedEstimate === command.choice) return { ok: true, room };
          story.acceptedEstimate = command.choice;
          break;
        }
        case 'return-story': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const story = room.stories?.find((entry) => entry.id === command.storyId);
          if (!story) return storyMissing;
          if (story.locked) return storyLocked;
          if (story.status === 'pending') return { ok: true, room };
          if (story.status !== 'skipped') {
            return { ok: false, code: 'INVALID_INPUT', message: 'Choose a skipped Story.' };
          }
          story.status = 'pending';
          break;
        }
        case 'select-story': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const story = room.stories.find((entry) => entry.id === command.storyId);
          if (!story) return storyMissing;
          if (story.locked) return storyLocked;
          if (story.status === 'skipped') {
            return { ok: false, code: 'INVALID_INPUT', message: 'Return this Story to the queue before selecting it.' };
          }
          const decision = storedDiscardDecision(room, command.type, true, command.discardRoundId);
          if (decision.type === 'stale') return roundChanged;
          if (room.round && room.activeStoryId === story.id) return { ok: true, room };
          if (decision.type === 'confirm') return discardRequired;
          room.activeStoryId = story.id;
          room.round = startVotingRound();
          break;
        }
        case 'set-story-lock': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const story = room.stories.find((entry) => entry.id === command.storyId);
          if (!story) return storyMissing;
          const isActive = room.activeStoryId === story.id;
          if (command.locked) {
            const discardError = validateActiveRoundDiscard(room, command, isActive, lockDiscardRequired);
            if (discardError) return discardError;
            if (story.locked && !isActive) return { ok: true, room };
            story.locked = true;
            if (isActive) {
              room.activeStoryId = null;
              room.round = null;
            }
          } else {
            if (!story.locked) return { ok: true, room };
            story.locked = false;
          }
          break;
        }
        case 'delete-story': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const index = room.stories.findIndex((entry) => entry.id === command.storyId);
          if (index < 0) return storyMissing;
          const story = room.stories[index];
          if (story.locked) return storyLocked;
          const isActive = room.activeStoryId === story.id;
          const discardError = validateActiveRoundDiscard(room, command, isActive, deleteDiscardRequired);
          if (discardError) return discardError;
          room.stories.splice(index, 1);
          if (isActive) {
            room.activeStoryId = null;
            room.round = null;
          }
          break;
        }
        case 'vote': {
          const participant = pokerParticipant(room, hash);
          if (!participant) return { ok: false, code: 'FORBIDDEN', message: 'Join the Room to vote.' };
          const round = room.round;
          if (round?.id !== command.roundId || round.phase !== 'open') return roundChanged;
          const { choice } = command;
          if (choice !== null && !pokerDeckContains(room, choice)) {
            return invalidDeckChoice;
          }
          if ((round.ballots[participant.id] ?? null) === choice) return { ok: true, room };
          if (choice === null) delete round.ballots[participant.id];
          else round.ballots[participant.id] = choice;
          break;
        }
        case 'reveal': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const round = room.round;
          if (round?.id !== command.roundId || round.phase !== 'open') return roundChanged;
          if (Object.keys(round.ballots).length === 0) {
            return { ok: false, code: 'INVALID_INPUT', message: 'At least one vote is required to reveal.' };
          }
          round.phase = 'revealed';
          break;
        }
        case 'restart-round': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const round = room.round;
          if (round?.id !== command.roundId || round.phase === 'open') return roundChanged;
          room.round = startVotingRound();
          break;
        }
        case 'skip-story': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const round = room.round;
          if (round?.id !== command.roundId || round.phase !== 'revealed') return roundChanged;
          const story = room.stories?.find((entry) => entry.id === room.activeStoryId);
          if (!story) return storyMissing;
          if (story.acceptedEstimate === undefined) story.status = 'skipped';
          room.activeStoryId = null;
          room.round = null;
          break;
        }
        case 'confirm-estimate': {
          if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
          const round = room.round;
          if (round?.id !== command.roundId || round.phase !== 'revealed') return roundChanged;
          const story = room.stories?.find((entry) => entry.id === room.activeStoryId);
          if (!story) return storyMissing;
          if (!pokerDeckContains(room, command.choice)) return invalidDeckChoice;

          story.acceptedEstimate = command.choice;
          story.status = 'estimated';
          round.phase = 'accepted';
          break;
        }
      }

      if (room.closedAt !== undefined) room.expiresAt = room.closedAt + ROOM_TTL_MS;
      else if (command.type !== 'join') room.expiresAt = Math.max(room.expiresAt, now + ROOM_TTL_MS);
      this.save(room);
      return { ok: true, room, updated: true };
    });
  }

  delete(id: string, hash: string, now: number = Date.now()): PokerDeleteResult & { expired?: true } {
    return this.db.transaction(() => {
      const found = this.lookup(id, now);
      if (found.status !== 'found') {
        return found.status === 'expired' ? { ...notFound, expired: true } : notFound;
      }
      if (!pokerCanDeleteRoom(found.room, hash)) return forbidden;
      this.db.run('DELETE FROM poker_rooms WHERE id = ?', id);
      return { ok: true };
    });
  }

  getFacilitatorCapability(
    id: string,
    hash: string,
    now: number = Date.now(),
  ): PokerSharingResult<PokerFacilitatorCapability | null> & { expired?: true } {
    const found = this.lookup(id, now);
    if (found.status !== 'found') {
      return found.status === 'expired' ? { ...notFound, expired: true } : notFound;
    }
    if (!pokerParticipant(found.room, hash)?.isFacilitator) return forbidden;
    return { ok: true, value: found.room.facilitatorCapability ?? null };
  }

  replaceFacilitatorCapability(
    id: string,
    hash: string,
    expectedRevision: number,
    capability: PokerFacilitatorCapability,
    now: number = Date.now(),
    checkWriteLimit?: () => boolean,
  ): PokerSharingWrite {
    return this.db.transaction(() => {
      const found = this.lookup(id, now);
      if (found.status !== 'found') {
        return found.status === 'expired' ? { ...notFound, expired: true } : notFound;
      }
      const { room } = found;
      if (!pokerParticipant(room, hash)?.isFacilitator) return forbidden;
      if ((room.facilitatorCapability?.revision ?? 0) !== expectedRevision) return linkReplaced;
      if (checkWriteLimit && !checkWriteLimit()) return pokerRoomRateLimited;

      room.facilitatorCapability = capability;
      this.save(room);
      return { ok: true, room, updated: true };
    });
  }

  updateFacilitatorCapabilityEncryption(
    id: string,
    hash: string,
    expectedRevision: number,
    encrypted: string,
    now: number = Date.now(),
  ): { expired?: true } {
    return this.db.transaction(() => {
      const found = this.lookup(id, now);
      if (found.status === 'expired') return { expired: true };
      if (found.status === 'missing') return {};
      const { room } = found;
      if (room.closedAt !== undefined) return {};
      if (!pokerParticipant(room, hash)?.isFacilitator) return {};
      if (room.facilitatorCapability?.revision !== expectedRevision) return {};

      room.facilitatorCapability = {
        ...room.facilitatorCapability,
        encrypted,
      };
      this.db.run(
        'UPDATE poker_rooms SET data = ? WHERE id = ?',
        JSON.stringify(room),
        room.id,
      );
      return {};
    });
  }

  claimFacilitator(
    id: string,
    hash: string,
    candidate: string,
    now: number = Date.now(),
  ): PokerSharingWrite {
    return this.db.transaction(() => {
      const found = this.lookup(id, now);
      if (found.status === 'expired') {
        return { ...invalidPokerFacilitatorLink, expired: true };
      }
      const room = found.status === 'found' ? found.room : null;
      if (!room?.facilitatorCapability || !facilitatorTokenHashesMatch(candidate, room.facilitatorCapability.hash)) {
        return invalidPokerFacilitatorLink;
      }

      const participant = room.participants.find((entry) => entry.hash === hash);
      if (participant?.isFacilitator || room.pendingFacilitatorClaims?.includes(hash)) {
        return { ok: true, room };
      }
      if (participant) participant.isFacilitator = true;
      else (room.pendingFacilitatorClaims ??= []).push(hash);
      this.save(room);
      return { ok: true, room, updated: true };
    });
  }

  private save(room: StoredPokerRoom): void {
    room.version += 1;
    this.db.run(
      'UPDATE poker_rooms SET expires_at = ?, data = ? WHERE id = ?',
      room.expiresAt,
      JSON.stringify(room),
      room.id,
    );
  }

  purgeExpired(now: number = Date.now()): void {
    if (!this.hasSchema()) return;
    this.db.run('DELETE FROM poker_rooms WHERE expires_at <= ?', now);
  }
}
