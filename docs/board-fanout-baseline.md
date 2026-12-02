# Board Mutation & Fan-Out Cost Baseline

Repeatable measurement harness for Story 21 of [`release-hardening-spec.md`](./release-hardening-spec.md).

## How to run

```bash
RETROCKS_BENCHMARK_REPORT=1 pnpm exec vitest run --silent=false src/server/benchmarks/board-fanout.test.ts
```

Source: [`src/server/benchmarks/board-fanout.ts`](../src/server/benchmarks/board-fanout.ts)

## Fixture shapes

- **Small Board**: 3 Columns, 12 Cards, 20 Votes, 12 Comments, 12 Reactions.
- **Near-limit Board**: 6 Columns, 180 Cards (near `MAX_CARDS_PER_BOARD = 200`), 400 Votes, 540 Comments, 360 Reactions.
- **Operations**: `card:update`, `vote:change`, `comment:create` (averaged over 5 iterations each).
- **Connected viewers**: `1`, `10`, and `30` (including the Facilitator/actor and distinct Participants).

## Baseline before optimization

`projectMutationEventsForViewer` previously called `projectBoardForViewer` over the entire `RawBoardSnapshot` for every connected viewer on every routine delta.

| Scale | Operation | Viewers | Mutation (ms) | SQL queries | SQL rows read | Fan-out projection (ms) | Bytes sent | Bytes / viewer |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| small | `card:update` | 1 | 0.245 | 14 | 62 | 0.091 | 576 | 576 |
| small | `card:update` | 10 | 0.111 | 14 | 62 | 0.162 | 5724 | 572 |
| small | `card:update` | 30 | 0.103 | 14 | 62 | 0.409 | 17164 | 572 |
| small | `vote:change` | 1 | 0.125 | 16 | 64 | 0.022 | 200 | 200 |
| small | `vote:change` | 10 | 0.133 | 16 | 64 | 0.142 | 2000 | 200 |
| small | `vote:change` | 30 | 0.160 | 16 | 64 | 0.374 | 6000 | 200 |
| small | `comment:create` | 1 | 0.113 | 15 | 66 | 0.022 | 268 | 268 |
| small | `comment:create` | 10 | 0.096 | 15 | 66 | 0.120 | 2689 | 269 |
| small | `comment:create` | 30 | 0.113 | 15 | 66 | 0.376 | 8069 | 269 |
| near-limit | `card:update` | 1 | 0.826 | 14 | 1489 | 0.286 | 831 | 831 |
| near-limit | `card:update` | 10 | 0.810 | 14 | 1489 | 1.878 | 8280 | 828 |
| near-limit | `card:update` | 30 | 0.802 | 14 | 1489 | 1.943 | 24820 | 827 |
| near-limit | `vote:change` | 1 | 0.926 | 16 | 1491 | 0.154 | 200 | 200 |
| near-limit | `vote:change` | 10 | 0.804 | 16 | 1491 | 0.894 | 2000 | 200 |
| near-limit | `vote:change` | 30 | 0.835 | 16 | 1491 | 2.137 | 6000 | 200 |
| near-limit | `comment:create` | 1 | 1.056 | 15 | 1493 | 0.119 | 268 | 268 |
| near-limit | `comment:create` | 10 | 0.826 | 15 | 1493 | 0.724 | 2689 | 269 |
| near-limit | `comment:create` | 30 | 0.797 | 15 | 1493 | 1.578 | 8069 | 269 |

## After shared per-snapshot delta projection

Routine deltas (`card:upserted`, `vote:updated`, `comment:created`, `comment:deleted`, `reaction:updated`, `timer:updated`, `facilitation:updated`, and non-privacy `board:updated`) now share a `WeakMap`-cached per-snapshot index in `src/server/domain/projection.ts` and project only the affected entities per viewer. Entry, recovery, structural changes, and privacy transitions (`isBlurred`, `blindVoting`) continue to use full `projectBoardForViewer` snapshots.

| Scale | Operation | Viewers | Mutation (ms) | SQL queries | SQL rows read | Fan-out projection (ms) | Bytes sent | Bytes / viewer |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| small | `card:update` | 1 | 0.266 | 14 | 62 | 0.087 | 576 | 576 |
| small | `card:update` | 10 | 0.129 | 14 | 62 | 0.049 | 5724 | 572 |
| small | `card:update` | 30 | 0.109 | 14 | 62 | 0.070 | 17164 | 572 |
| small | `vote:change` | 1 | 0.141 | 16 | 64 | 0.015 | 200 | 200 |
| small | `vote:change` | 10 | 0.113 | 16 | 64 | 0.018 | 2000 | 200 |
| small | `vote:change` | 30 | 0.135 | 16 | 64 | 0.035 | 6000 | 200 |
| small | `comment:create` | 1 | 0.124 | 15 | 66 | 0.019 | 268 | 268 |
| small | `comment:create` | 10 | 0.110 | 15 | 66 | 0.024 | 2689 | 269 |
| small | `comment:create` | 30 | 0.123 | 15 | 66 | 0.034 | 8069 | 269 |
| near-limit | `card:update` | 1 | 1.296 | 14 | 1489 | 0.349 | 831 | 831 |
| near-limit | `card:update` | 10 | 1.174 | 14 | 1489 | 0.249 | 8280 | 828 |
| near-limit | `card:update` | 30 | 1.172 | 14 | 1489 | 0.320 | 24820 | 827 |
| near-limit | `vote:change` | 1 | 0.937 | 16 | 1491 | 0.224 | 200 | 200 |
| near-limit | `vote:change` | 10 | 0.996 | 16 | 1491 | 0.249 | 2000 | 200 |
| near-limit | `vote:change` | 30 | 1.312 | 16 | 1491 | 0.264 | 6000 | 200 |
| near-limit | `comment:create` | 1 | 0.995 | 15 | 1493 | 0.237 | 268 | 268 |
| near-limit | `comment:create` | 10 | 0.964 | 15 | 1493 | 0.523 | 2689 | 269 |
| near-limit | `comment:create` | 30 | 0.937 | 15 | 1493 | 0.247 | 8069 | 269 |

## Key takeaways

1. **Fan-out projection**: At 30 connected viewers on a near-limit Board, fan-out projection dropped **6–8x** (`1.58–2.14 ms` → `0.25–0.32 ms`) with identical viewer payloads across normal, Private Mode, and Blind Voting states.
2. **Remaining measured bottleneck**: `mutateBoard` still executes 14–16 SQL queries reading ~1,490 rows on a near-limit Board because it loads a full `RawBoardSnapshot` after every routine delta. Narrower post-commit SQL reads can target that measured cost next if Board sizes or write rates grow.
