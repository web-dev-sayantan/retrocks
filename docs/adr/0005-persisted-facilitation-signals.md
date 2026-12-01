---
status: accepted
---

# Persisted Facilitation Signals in SQLite

**Implementation status.** Ready Signal and Spotlight Mode are implemented. ELMO Pulse remains planned. [Ready Signal issue](https://github.com/web-dev-sayantan/retrocks/issues/150) · [Spotlight Mode issue](https://github.com/web-dev-sayantan/retrocks/issues/151)

Persist Ready Signal and ELMO Pulse state in SQLite child tables (`ready_signals` and `spotlight_elmos`, keyed by `board_id` and `participant_token_hash`) inside `SqlBoardOperations`. This design shares the implementation across Cloudflare Durable Objects and Node SQLite under ADR-0002, survives reloads, and lets reset rules run in the same transaction as the triggering Board mutation.

Spotlight Mode stores one target per Board in `board_spotlights`. Entering Private Mode, locking the Board, or invalidating the selected target clears it in the same transaction.

## Considered Options

- **Ephemeral in-memory maps inside `BoardRoom` DO and `NodeSseHub`**: Rejected because it duplicates state-management and auto-reset logic across two runtime adapters, breaks transactional consistency with SQLite Board mutations, and loses state on reconnect or DO hibernation.
- **Dedicated realtime-only presence messages over WebSockets/SSE**: Rejected because ADR-0002 keeps WebSockets/SSE strictly push-only for reads and routes all authenticated mutations over HTTP `'use server'` commands.

## Consequences

- Ready Signals clear when the Facilitator reveals Cards, reveals Votes, locks the Board, or explicitly resets the signals. The count represents Participants who signaled, independent of live connections.
- ELMO Pulses apply to the current spotlight. Clear them when the spotlight changes or ends. If a Board mutation invalidates the spotlight target, end the spotlight and clear its pulses in that transaction.
- Share the SQL queries and viewer-projection logic between Cloudflare DO SQLite and Node SQLite so the behavior can be verified in Node Vitest against in-memory SQLite and `NodeSseHub`.
