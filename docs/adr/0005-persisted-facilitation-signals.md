---
status: accepted
---

# Persisted Facilitation Signals in SQLite

`Ready Signal` and `ELMO Pulse` states are persisted in SQLite child tables (`ready_signals` and `spotlight_elmos`, keyed by `board_id` and `participant_token_hash`) inside `SqlBoardOperations` rather than kept in ephemeral WebSocket/SSE hub memory. This keeps Spotlight Mode and Ready Signal mutations 100% runtime-agnostic across Cloudflare Durable Objects and Node SQLite under ADR-0002 with zero new `BoardRealtime` hub seams, survives page reloads, and lets auto-reset rules (Private Mode reveal, Blind Voting reveal, Board lock, Card deletion, Card Group merge/dissolve) execute atomically inside the same SQLite transaction as the triggering Board mutation.

## Considered Options

- **Ephemeral in-memory maps inside `BoardRoom` DO and `NodeSseHub`**: Rejected because it duplicates state-management and auto-reset logic across two runtime adapters, breaks transactional consistency with SQLite Board mutations, and loses state on reconnect or DO hibernation.
- **Dedicated realtime-only presence messages over WebSockets/SSE**: Rejected because ADR-0002 keeps WebSockets/SSE strictly push-only for reads and routes all authenticated mutations over HTTP `'use server'` commands.

## Consequences

- `Ready Signal` and `ELMO Pulse` counts are durable across reloads until cleared by the Participant, by a Facilitator, or by an automatic Board transition (so `readyCount` reflects signaled Participants rather than live socket connections).
- Both Cloudflare DO SQLite and Node SQLite execute the exact same SQL queries and viewer-projection logic, enabling full end-to-end verification in Node Vitest against in-memory SQLite and `NodeSseHub`.
