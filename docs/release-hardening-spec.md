## Problem Statement

Retrocks can save a change while leaving a Facilitator unsure whether it succeeded or leaving another Participant looking at stale state. A Board that expires can still look live. A Facilitator can also encounter a blocked Column tab on mobile. Other regressions affect the desktop Board preview and the cache policy for personalized Board pages.

Chrome against the Node production build reproduced a blocked Column tab at 390 px, a 32 px Card position shift after a Column rename closed, and preview Columns with zero width at 1440 px. A built Board page returned without a cache policy. The existing Durable Object and SQLite test harnesses reproduced the Board expiry and Poker post-commit failure cases.

## Solution

Automate release verification and repair the affected Retro layouts. Give Board and Room writes consistent success and recovery behavior. Show when a Board becomes unavailable and recover missed updates on otherwise healthy connections. Prevent caching of personalized Board documents. Simplify the UI and measure the cost of larger Boards and Rooms in follow-up work.

## User Stories

1. As a maintainer, I want CI to install, type-check, and build both deployment targets from a fresh checkout, so that I can verify each release candidate from its commit[Done: Commit SHA c388225f3ae3ae2d4a407b061bef942cf3f1c7ed].
2. As a maintainer, I want the test command to discover the existing client-side schema and recent-storage tests, so that green CI reflects the intended suite. [Done: Commit SHA ca47cb0de614bb5982c0773cc6cefb13881fddf9].
3. As a maintainer, I want browser checks to run in a clean environment, so that layout and input failures can catch a bad release. [Done: Commit SHA 15697bee256efe25eb817ea1cc18922da7371b66].
4. As a mobile Facilitator, I want to select any Column by tapping its tab, so that I can navigate the Board without relying on swipe. [Done: Commit SHA 912ce1944ae737ebdc7734e868e07d2a0e2810c8].
5. As a mobile Facilitator, I want Column options to stay reachable alongside the tabs, so that I can manage the active Column. [Done: Commit SHA 912ce1944ae737ebdc7734e868e07d2a0e2810c8].
6. As a keyboard Participant, I want the Column tabs to keep their selection, focus, and navigation behavior, so that I can use the Board without a pointer. [Done: Commit SHA 11211988780738ddec6453a5fdc9b219e26256a1].
7. As a Facilitator, I want opening and closing a Column rename to preserve the Card layout and return focus appropriately, so that I can resume where I left off. [Done: Commit SHA f86d0938a053e461bd930adb696d5102c55e27d3].
8. As a Facilitator creating a Board on desktop, I want to see the actual Columns in the preview, so that I can verify the template before creating it. [Done: Commit SHA 11c21d029016cfd501d51cac33d29b5ac91568cd].
9. As a Participant, I want an expired or deleted Board to become visibly unavailable, so that an obsolete view does not look live. [Done: Commit SHA 4249708292fc9b99fb24a467c3a24b02c382d272].
10. As a Participant, I want to recover a missed update even when no one makes another change, so that I can trust the state shown on screen. [Done: Commit SHA 4249708292fc9b99fb24a467c3a24b02c382d272].
11. As a Participant returning after a disconnect, I want a current view or an unavailable message, so that I can tell whether the Board or Room still exists. [Done: Commit SHA 4249708292fc9b99fb24a467c3a24b02c382d272].
12. As a Facilitator adding a Story, I want a successful save to be acknowledged even if live delivery fails, so that the save does not invite a duplicate retry. [Done: Commit SHA 4249708292fc9b99fb24a467c3a24b02c382d272].
13. As a Facilitator, I want a rejected command to give truthful feedback and leave the saved state intact, so that I can correct and retry it. [Done: Commit SHA ba1b3999db0e65e1d4bff1324f82f3b06bd9ac7c].
14. As a Poker Participant, I want a summary when the Room closes and the existing Display Name flow when it reopens, so that I can resume estimation with the expected privacy. [Done: Commit SHA ba1b3999db0e65e1d4bff1324f82f3b06bd9ac7c].
15. As a Participant in Private Mode or Blind Voting, I want initial loads and recovery snapshots to expose only my authorized view, so that concealed content stays private. [Done: Commit SHA ba1b3999db0e65e1d4bff1324f82f3b06bd9ac7c].
16. As a Poker Participant, I want ballots to stay private until reveal, including during reconnect or recovery, so that I can vote independently. [Done: Commit SHA ba1b3999db0e65e1d4bff1324f82f3b06bd9ac7c].
17. As a Facilitator sharing a Co-Facilitator Link, I want link claims and role changes to keep working after reconnect, so that facilitation can continue without accounts. [Done: Commit SHA d0931e179082d83e79d9ace2e31386c40551d39b].
18. As a Participant opening a Board, I want the browser and intermediaries to avoid storing its personalized HTML, so that another Participant cannot receive my rendered view through cache reuse. [Done: Commit SHA 9bc8c4a230da0aca8f4a8436f646a3a123e5a7df].
19. As a maintainer, I want to identify failed delivery and expiry work without recording Board or Room content or capabilities, so that I can investigate production failures safely. [Done: Commit SHA 29b8db4c635b151438655a890647f7ba00a940eb].
20. As a visitor, I want the public examples to explain the key steps of a retro and a Poker round, so that I can decide which tool to open. [Done: Commit SHA 43124aab174d36b29a1386f92389ff497684c25e].
21. As a maintainer, I want repeatable data on Board mutation and fan-out costs, so that optimization work targets a measured bottleneck. [Done: Commit SHA 51ea09dfb3af5c63109182f0108355f13a476927].
22. As a Facilitator with an existing large Room, I want its saved Stories, Deck, and Accepted Estimates to remain usable if capacity limits are introduced, so that I can finish or reduce the Room safely. [Done: Commit SHA 44b3bf5fa22bfc3670e6f2bcf88f9b99d1fed7b9].

## Implementation Decisions

### 1. Automate release verification

- Check in a CI workflow for pull requests and the default branch. Pin a supported Node and pnpm pair, install from the frozen lockfile, and run type-check, lint, Vitest, both production builds, and the existing browser suite. Isolate build outputs when building in parallel. Use a disposable Node production build, an in-memory database, a synthetic session secret, and a known Chrome installation for browser tests. Keep deployment separate from the verification workflow.
- Put browser-dependent library tests in the client Vitest project and keep server tests on Node. Verify test discovery for both existing omitted suites. Reconcile stale quickstart instructions and the outdated module map with the verified build and test commands.

### 2. Repair the Retro layout and protect personalized Board pages

- Give the mobile tab strip and Column options independent hit areas in one layout. Keep the active Column, its menu actions, and associated controls synchronized across tap, keyboard, swipe, resize, and scrolling. Restore the existing zero-shift Column rename behavior on close and cancellation. Keep keyboard focus restoration and the desktop options path.
- Give the Retro setup page an explicit responsive width within the footer layout. The preview should occupy the intended desktop second track and stack at narrower widths. Keep the public homepage alignment, sticky navigation, and the Poker setup preview behavior.
- Send `Cache-Control: no-store` for personalized Board document responses, including the unavailable response. Preserve the existing handling for Poker, exports, live streams, and WebSocket upgrades. Public pages continue under their existing cache policy.

### 3. Make live state recover and acknowledge committed writes

- Keep ADR 0002's HTTP-write and push-read split, the existing authenticated transport entry points, SQLite transactions, and server-side projection. Keep separate Board and Room lifecycle semantics. A rejected command changes neither persisted state nor what other Participants receive.
- Use the current heartbeat cadence to check availability and the committed version for joined viewers. Send lightweight version metadata for an active Board or Room and use the existing terminal result for an unavailable one. Use an indexed version or availability read. A newer version triggers one recovery through the existing authenticated snapshot or reconnect path. The snapshot goes through the normal viewer projection. Equal or older versions leave the current connection alone. Treat heartbeat frames from the old protocol as liveness-only during rollout. Preserve backoff and avoid concurrent recovery attempts for the same connection.
- Route Board alarm expiry, lazy expiry, and explicit deletion through consistent terminal behavior. For lazy expiry, preserve the facts needed to notify viewers before teardown removes the record and alarm. For an active subscriber, send the unavailable frame before closing when delivery is possible. For an already-disconnected viewer, use the existing authenticated read during recovery to resolve a missing Board and stop retries. A generic WebSocket error or a transient failed read continues through backoff. Keep same-origin and session checks and avoid projecting content on unavailable responses.
- A successful SQLite commit determines the mutation result. Return the committed projection even when subsequent publication or alarm work fails. Record the operation and failure category without payloads or credentials, and let the live recovery path reconcile recipients. Establish the initial durable expiry wakeup before committing creation, or atomically with it. On reschedule, preserve the last known wakeup until a replacement succeeds. Early alarms consult the persisted deadline, and an alarm that fails to re-arm must remain eligible for runtime retry. Cover update and close paths so a failed reschedule cannot omit eventual expiry.
- Keep the Poker controller's `roomState()` contract and phase-transition focus behavior. Closing publishes the projected summary before disconnecting when delivery succeeds. Recovery can retrieve that summary if the terminal frame is missed. Validate the active connection and version before disposing a stream on a terminal event, so stale delivery cannot stop a newer live view. Reopening clears the old live roster, requires the Display Name flow, and preserves Locked Stories and their Accepted Estimates under ADR 0004.
- Preserve Private Mode, Blind Voting, anonymous Ready Signals, Spotlight Mode reset rules, private Poker ballots, and Co-Facilitator Link claims. All normal and recovery snapshots use the same authorization and projection rules. Transport metadata carries only availability and version.

### 4. Follow-up work after the release fixes

- Extract mobile Column navigation and composer ownership from the Board workspace after the behavior is covered. Keep Board domain state in the controller and test interactions through the existing workspace and browser entry points.
- Remove search Easter eggs from the live Board search path, keeping normal query matching, filters, empty states, and the separate template suggestion behavior. Propose replacing the landing ghost cursor with a static or manually stepped read-only example. That changes the direction agreed in #148 and should be tracked as a distinct product follow-up. Keep the setup previews and their existing live form inputs.
- Capture a repeatable small-Board and near-limit-Board baseline for Card edits, Votes, and comments at multiple connected viewer counts. Report mutation time, SQL rows read or query count, fan-out projection cost, and bytes sent. Examine the existing path that reads and projects the whole Board for a routine delta. Prototype narrower reads or shared projection work only where the baseline shows material cost. Keep full snapshots for entry, recovery, and privacy transitions. Compare before and after with the same cases and assert equivalent viewer messages.
- Measure the growth of stored and projected Poker Room data across joined Participants, Story history, and custom Deck count and choice length. Set documented server-side limits for new growth in the follow-up based on that evidence. Once introduced, return actionable validation errors, keep existing Rooms readable and closable, and allow operations that reduce over-limit data. Preserve existing estimate meanings and Deck values.
- Keep Node SQLite as the fast domain test harness. Continue to document self-hosted Node as a supported deployment if it has an ongoing owner and a release check. Handle any change to the standalone support promise separately.

## Testing Decisions

- Assert observable behavior at existing seams. Use the route and real browser for interactions and HTTP headers, the controllers with injected live transport for recovery, and the existing request, SQLite, and Durable Object adapter harnesses for persisted state and delivery faults. Reuse the multi-Participant Ready Signal and Spotlight Mode browser fixtures.
- At 390 px, use a fresh Facilitator load and a desktop-to-mobile resize. Tap a different Column and back, open active Column options, test keyboard navigation and swipe, and verify the intended active Column and composer. Repeat with a long label and a horizontally scrollable strip. Compare the same Card and viewport after opening and cancelling a Column rename when layout has settled. Assert that content geometry and focus return to the expected state.
- Check the Board setup preview at 1440, 768, and 320 px. Assert that all three default Columns have measurable width, readable content, and no overlap or clipping. Keep the public masthead and footer layout regression and test reduced motion. Verify a built Board document's `no-store` header for valid and unavailable Boards. Use two isolated Participant contexts to cover viewer-specific SSR and recovery projection.
- In the Board adapter harness, keep a viewer connected, advance the clock past expiry, and trigger a read before the alarm. Verify terminal handling and storage cleanup. Also cover alarm expiry, delete, and a viewer reconnecting after the terminal frame was missed. Exercise WebSocket and SSE recovery paths, including stale and legacy heartbeats, and a dropped final update repaired without a second write.
- Inject post-commit publication and alarm failures at the existing Room core and adapter seams. Verify the writer receives success, the committed Story appears exactly once, a surviving or reconnecting viewer converges, and early or retried alarms honor the persisted deadline. Cover pre-commit rejection, missed close summary, reopening, and stale update rejection. Use the Node SQLite and Durable Object suites as prior art and exercise the Cloudflare upgrade and recovery path with a local Workers smoke test.
- A release candidate is ready when clean-checkout checks pass and the required browser, cache, expiry, recovery, and post-commit cases pass. Record any environment-specific behavior explicitly. Evaluate optimization work separately using the captured baseline.

## Out of Scope

Changing Board or Room retention durations, adding accounts, redesigning routes or the design system, replacing Solid or SQLite, moving writes to WebSockets or SSE, introducing a generic cross-product state engine, adding end-to-end idempotency for lost HTTP responses, removing the Node test adapter, deploying as part of this spec, and resolving unrelated entries in #135. Performance tuning, feature simplification, and changes to the standalone Node support promise do not gate the release fixes.

## Further Notes

- The responsive and cache fixes can proceed independently of the live recovery and commit fixes. Land the release checks with their first passing full run.
- All 16 Chrome checks passed against a local Node production build, including the desktop and stacked `/retro` preview. A local Workers smoke test recovered a dropped Board update via the version heartbeat and resolved a dropped deletion frame via the watchdog and authenticated availability check.
- The review verified Node and Cloudflare production builds, Chrome on the Node build, and the Cloudflare failure behavior through the local Durable Object harness. It did not verify a deployed Workers instance or measure production performance.
- Related issues are #135 for overlapping responsive QA and #148 for the original landing preview direction. Existing guidance comes from ADRs 0001, 0002, 0004, and 0005 and the Room mutation publication spec.
