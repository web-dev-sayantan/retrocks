import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

import {
  POKER_DECK_CHOICE_LIMIT,
  POKER_MAX_CUSTOM_DECK_CHOICES,
  POKER_MAX_PARTICIPANTS,
  POKER_MAX_STORIES,
  parsePokerLiveMessage,
} from '../../lib/poker-schemas';
import { wrapDatabaseSync } from '../adapters/node/sqlite';
import {
  PokerRoomStorage,
  projectPokerRoom,
  type StoredPokerRoom,
} from './room';

const ROOM_ID = 'room_capacity_01234567';
const START_MS = Date.UTC(2026, 0, 1);

function entityId(prefix: string, index: number): string {
  return `${prefix}_${String(index).padStart(21 - prefix.length, '0')}`;
}

function seedOverLimitRoom(db: DatabaseSync): {
  storage: PokerRoomStorage;
  room: StoredPokerRoom;
  longChoice: string;
} {
  const storage = new PokerRoomStorage(wrapDatabaseSync(db));
  storage.create(ROOM_ID, 'fac_hash', 'Facilitator', 'Legacy Large Room', START_MS);

  const longChoice = 'Needs architecture spike (3+ sprints)';
  expect(longChoice.length).toBeGreaterThan(POKER_DECK_CHOICE_LIMIT);

  const participants = Array.from({ length: POKER_MAX_PARTICIPANTS + 5 }, (_, i) => ({
    id: entityId('p', i),
    hash: i === 0 ? 'fac_hash' : `participant_hash_${i}`,
    displayName: i === 0 ? 'Facilitator' : `Participant ${i}`,
    isFacilitator: i === 0,
  }));

  const stories = Array.from({ length: POKER_MAX_STORIES + 5 }, (_, i) => ({
    id: entityId('s', i),
    title: `Legacy Story ${i}`,
    status: i === 0 ? ('estimated' as const) : ('pending' as const),
    ...(i === 0 ? { acceptedEstimate: longChoice } : {}),
    locked: false,
  }));

  const deck = [
    longChoice,
    ...Array.from({ length: POKER_MAX_CUSTOM_DECK_CHOICES + 5 }, (_, i) => `Custom-${i + 1}`),
  ];

  const stored: StoredPokerRoom = {
    id: ROOM_ID,
    name: 'Legacy Large Room',
    version: 10,
    expiresAt: START_MS + 90 * 24 * 60 * 60 * 1000,
    participants,
    stories,
    activeStoryId: null,
    deck,
    deckType: 'custom',
    round: null,
  };

  db.prepare('UPDATE poker_rooms SET data = ? WHERE id = ?').run(JSON.stringify(stored), ROOM_ID);
  return { storage, room: stored, longChoice };
}

describe('Poker Room capacity limits and over-limit compatibility', () => {
  it('measures stored and projected byte growth at documented capacity limits', () => {
    const db = new DatabaseSync(':memory:');
    try {
      const storage = new PokerRoomStorage(wrapDatabaseSync(db));
      const created = storage.create(ROOM_ID, 'fac_hash', 'Facilitator', 'Sizing Room', START_MS);

      const smallStoredBytes = Buffer.byteLength(JSON.stringify(created), 'utf8');
      const smallProjectedBytes = Buffer.byteLength(
        JSON.stringify(projectPokerRoom(created, 'fac_hash')),
        'utf8',
      );

      for (let i = 1; i < POKER_MAX_PARTICIPANTS; i += 1) {
        const joined = storage.mutate(
          ROOM_ID,
          `hash_${i}`,
          { type: 'join', displayName: `Team Member ${i}` },
          START_MS + i,
        );
        expect(joined.ok).toBe(true);
      }

      for (let i = 0; i < POKER_MAX_STORIES; i += 1) {
        const added = storage.mutate(
          ROOM_ID,
          'fac_hash',
          { type: 'add-story', title: `Sprint Story #${i + 1}: implement service hardening` },
          START_MS + 100 + i,
        );
        expect(added.ok).toBe(true);
      }

      const customDeck = Array.from(
        { length: POKER_MAX_CUSTOM_DECK_CHOICES },
        (_, i) => `Size-${i + 1}`,
      );
      const deckResult = storage.mutate(
        ROOM_ID,
        'fac_hash',
        { type: 'set-deck', deck: { type: 'custom', choices: customDeck } },
        START_MS + 500,
      );
      expect(deckResult.ok).toBe(true);

      const atLimit = storage.snapshot(ROOM_ID, START_MS + 500)!;
      const atLimitStoredBytes = Buffer.byteLength(JSON.stringify(atLimit), 'utf8');
      const atLimitProjectedBytes = Buffer.byteLength(
        JSON.stringify(projectPokerRoom(atLimit, 'fac_hash')),
        'utf8',
      );

      expect(atLimitStoredBytes).toBeGreaterThan(smallStoredBytes);
      expect(atLimitProjectedBytes).toBeGreaterThan(smallProjectedBytes);
      // Bounded comfortably under 64 KB even at all three limits simultaneously.
      expect(atLimitStoredBytes).toBeLessThan(64 * 1024);
      expect(atLimitProjectedBytes).toBeLessThan(64 * 1024);

      // New growth beyond limits returns actionable validation errors.
      expect(
        storage.mutate(ROOM_ID, 'overflow_participant', { type: 'join', displayName: 'Extra' }, START_MS + 501),
      ).toEqual({
        ok: false,
        code: 'INVALID_INPUT',
        message: `This Room has reached its limit of ${POKER_MAX_PARTICIPANTS} Participants.`,
      });

      // Re-joining as an already-joined Participant remains idempotent.
      expect(
        storage.mutate(ROOM_ID, 'hash_1', { type: 'join', displayName: 'Team Member 1' }, START_MS + 502),
      ).toMatchObject({ ok: true });

      expect(
        storage.mutate(ROOM_ID, 'fac_hash', { type: 'add-story', title: 'One too many' }, START_MS + 503),
      ).toEqual({
        ok: false,
        code: 'INVALID_INPUT',
        message: `This Room has reached its limit of ${POKER_MAX_STORIES} Stories. Delete a Story before adding another.`,
      });

      expect(
        storage.mutate(
          ROOM_ID,
          'fac_hash',
          {
            type: 'set-deck',
            deck: {
              type: 'custom',
              choices: Array.from({ length: POKER_MAX_CUSTOM_DECK_CHOICES + 1 }, (_, i) => `D${i}`),
            },
          },
          START_MS + 504,
        ),
      ).toEqual({
        ok: false,
        code: 'INVALID_INPUT',
        message: `Enter ${POKER_MAX_CUSTOM_DECK_CHOICES} Deck choices or fewer.`,
      });

      expect(
        storage.mutate(
          ROOM_ID,
          'fac_hash',
          {
            type: 'set-deck',
            deck: {
              type: 'custom',
              choices: ['S', 'a'.repeat(POKER_DECK_CHOICE_LIMIT + 1)],
            },
          },
          START_MS + 505,
        ),
      ).toEqual({
        ok: false,
        code: 'INVALID_INPUT',
        message: `Keep each Deck choice to ${POKER_DECK_CHOICE_LIMIT} characters or fewer.`,
      });
    } finally {
      db.close();
    }
  });

  it('keeps existing over-limit Rooms readable, votable, reducible, closable, and reopenable', () => {
    const db = new DatabaseSync(':memory:');
    try {
      const { storage, room, longChoice } = seedOverLimitRoom(db);

      // 1. Existing over-limit Room remains readable and parses over the live wire schema.
      const view = storage.read(ROOM_ID, 'fac_hash', START_MS + 10);
      expect(view).not.toBeNull();
      expect(view?.closed).toBe(false);
      if (!view || view.closed) return;
      expect(view.participants).toHaveLength(POKER_MAX_PARTICIPANTS + 5);
      expect(view.stories).toHaveLength(POKER_MAX_STORIES + 5);
      expect(view.deck).toHaveLength(POKER_MAX_CUSTOM_DECK_CHOICES + 6);
      expect(view.stories[0]?.acceptedEstimate).toBe(longChoice);
      expect(() =>
        parsePokerLiveMessage(JSON.stringify({ type: 'room:snapshot', room: view })),
      ).not.toThrow();

      // 2. Existing Stories and long Deck values remain usable for voting and estimating.
      const secondStoryId = room.stories[1]!.id;
      const selected = storage.mutate(
        ROOM_ID,
        'fac_hash',
        { type: 'select-story', storyId: secondStoryId },
        START_MS + 20,
      );
      expect(selected.ok).toBe(true);
      if (!selected.ok || !selected.room.round) return;
      const roundId = selected.room.round.id;

      const voted = storage.mutate(
        ROOM_ID,
        'participant_hash_1',
        { type: 'vote', roundId, choice: longChoice },
        START_MS + 21,
      );
      expect(voted.ok).toBe(true);

      const revealed = storage.mutate(ROOM_ID, 'fac_hash', { type: 'reveal', roundId }, START_MS + 22);
      expect(revealed.ok).toBe(true);

      const confirmed = storage.mutate(
        ROOM_ID,
        'fac_hash',
        { type: 'confirm-estimate', roundId, choice: longChoice },
        START_MS + 23,
      );
      expect(confirmed.ok).toBe(true);
      if (!confirmed.ok) return;
      expect(confirmed.room.stories.find((s) => s.id === secondStoryId)?.acceptedEstimate).toBe(longChoice);

      // 3. Reducing over-limit data succeeds (deleting Stories and shrinking the Deck).
      const deletedStory = storage.mutate(
        ROOM_ID,
        'fac_hash',
        { type: 'delete-story', storyId: room.stories[room.stories.length - 1]!.id },
        START_MS + 24,
      );
      expect(deletedStory.ok).toBe(true);
      if (!deletedStory.ok) return;
      expect(deletedStory.room.stories).toHaveLength(POKER_MAX_STORIES + 4);

      const reducedDeck = storage.mutate(
        ROOM_ID,
        'fac_hash',
        { type: 'set-deck', deck: { type: 't-shirt' } },
        START_MS + 25,
      );
      expect(reducedDeck.ok).toBe(true);
      if (!reducedDeck.ok) return;
      expect(reducedDeck.room.deckType).toBe('t-shirt');
      // Existing Accepted Estimates preserve their original meaning even after changing the Deck.
      expect(reducedDeck.room.stories[0]?.acceptedEstimate).toBe(longChoice);

      // 4. Closing and reopening preserve all saved Stories and Accepted Estimates.
      const closed = storage.mutate(ROOM_ID, 'fac_hash', { type: 'close-room' }, START_MS + 26);
      expect(closed.ok).toBe(true);
      const closedView = storage.read(ROOM_ID, 'fac_hash', START_MS + 27);
      expect(closedView?.closed).toBe(true);
      if (closedView?.closed) {
        expect(closedView.stories).toHaveLength(POKER_MAX_STORIES + 4);
        expect(closedView.stories[0]?.acceptedEstimate).toBe(longChoice);
      }

      const reopened = storage.mutate(ROOM_ID, 'fac_hash', { type: 'reopen-room' }, START_MS + 28);
      expect(reopened.ok).toBe(true);
      if (reopened.ok) {
        expect(reopened.room.stories).toHaveLength(POKER_MAX_STORIES + 4);
        expect(reopened.room.stories[0]?.acceptedEstimate).toBe(longChoice);
      }
    } finally {
      db.close();
    }
  });
});
