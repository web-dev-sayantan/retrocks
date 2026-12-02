# Pointing Poker Room Capacity Limits

Documented server-side limits and over-limit compatibility contract for Story 22 of [`release-hardening-spec.md`](./release-hardening-spec.md).

## Growth evidence

Each Pointing Poker Room is stored as a single JSON record in SQLite (`poker_rooms.data`) and projected as a `PokerRoomView` snapshot to each connected Participant on mutations and reconnects:

| Dimension | Per-entry stored size | Per-entry projected size | Documented limit | Constant |
| --- | --- | --- | ---: | --- |
| Joined Participants | ~130 B (id, hash, display name) | ~100 B (+ ~100 B when ballots revealed) | **50** | `POKER_MAX_PARTICIPANTS` |
| Saved Stories | ~95–260 B (id, title ≤ 200 chars, status, estimate) | ~95–260 B | **200** | `POKER_MAX_STORIES` |
| Custom Deck choices | ~10–30 B per choice | ~10–30 B per choice | **24** choices | `POKER_MAX_CUSTOM_DECK_CHOICES` |
| Custom Deck choice length | ≤ 24 chars | ≤ 24 chars | **24** chars | `POKER_DECK_CHOICE_LIMIT` |

At all three limits simultaneously, a Room stays comfortably under **64 KB** stored and projected, keeping SQLite writes and WebSocket/SSE snapshot fan-out predictable.

## Enforcement & compatibility rules

1. **Enforced on new growth only**:
   - `join` rejects new Participants once `participants.length >= POKER_MAX_PARTICIPANTS` with an actionable `INVALID_INPUT` message. Already-joined Participants re-submitting `join` continue to succeed.
   - `add-story` rejects new Stories once `stories.length >= POKER_MAX_STORIES` with an actionable `INVALID_INPUT` message directing the Facilitator to delete a Story first.
   - `set-deck` (`custom`) rejects Decks with more than `POKER_MAX_CUSTOM_DECK_CHOICES` entries or any choice longer than `POKER_DECK_CHOICE_LIMIT` characters.
2. **Existing over-limit Rooms remain usable**:
   - Read, projection, and live wire schemas (`LiveRoomSchema`, `ClosedRoomSchema`) impose no cap on existing Participants, Stories, Deck values, or Accepted Estimates.
   - Voting, revealing, confirming estimates, and correcting estimates continue to accept existing Deck values even if they exceed `POKER_DECK_CHOICE_LIMIT`.
   - Operations that finish or reduce over-limit data (`delete-story`, switching to a preset Deck or smaller custom Deck, `close-room`, `reopen-room`, `delete`) always remain available.
   - Existing `acceptedEstimate` values preserve their original strings regardless of subsequent Deck changes.

Verified by [`src/server/poker/capacity.test.ts`](../src/server/poker/capacity.test.ts) and [`src/lib/poker-schemas.test.ts`](../src/lib/poker-schemas.test.ts).
