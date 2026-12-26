# Quick Cricket local review

Use the existing project prerequisites and run `pnpm demo`. Open [Quick match](http://localhost:5173/quick) and choose Player. Use fictional display names. Team and player names, delivery history and corrections are visible to anyone with the scorecard link.

## Acceptance journey

1. Create a one-over match with three guest names per team. The toss decides who bats first. Without one, Team A does.
2. Copy the scorecard link into a separate signed-out browser. Confirm the reader can see the match without scoring controls.
3. Record four, wait for Synced, take the scoring browser offline and score two. Reopen the same match in the same browser profile while offline. Check for 6/0 with one pending delivery.
4. Reconnect and verify the scorecard reaches 6/0. Edit the first ball to six. Check for 8/0 with both the original and corrected values. Record four dots. Chase nine with six and four. Verify the result and scorecard after reloading.
5. For a scorer handoff, generate a single-use code in Scorer access. Give another signed-in demo account the public link and the code separately. Join as scorer, then revoke access from the creator. New writes must be denied.
6. If another scorer records a different ball during a disconnection, compare the local changes with the public scorecard. Keep the local draft until the discrepancy is resolved. Using the server score requires explicit confirmation and removes those pending changes. Re-enter any agreed deliveries manually.

## Boundaries

- The server serializes changes per match. The browser journals changes by account and match in local storage before sending them. Use the same origin, account and browser profile to resume. Reopen the scoring route to sync pending entries. Clearing browser storage loses unsynced changes. Use trusted devices.
- Offline use requires a prior online visit, a working service worker and available local storage. The cache contains only app files. New matches, code management and signing in require connectivity. Foreground scorecards poll every five seconds. See [HTTP contracts](../packages/contracts/http.md) for permissions and retry semantics.
- The initial rules cover 2–15 guest players per side, 1–50 overs, penalties, free hits, last man standing and bowler caps. The scorer picks both openers, every batter who comes in and the bowler of every over. Matches scored before batters could be chosen follow the lineup. Nobody bowls two overs in a row, unless the bowler limit leaves nobody else. Matches scored before this rule keep their overs. A run-out records the runs completed before it, which batter was out and whether the two had crossed on the unfinished run. The laws of cricket then decide who faces next. Every other wicket is the striker's and has no runs. Edits that move existing deliveries between innings or leave balls after a result are rejected. Tied matches finish level. Creators can reuse private squads. Match lineups are separate snapshots. One-tip catches, retirement at a threshold, marked powerplay overs and one Super Over pair are available. Retirement return and repeated tie-breaks remain follow-ups. Fielding credit, automatic conflict merges and background sync are excluded.
- Run `pnpm test` and `PW_CHANNEL=chrome pnpm browser` with the local database service available. Tests use disposable databases. The additive migration is in `packages/db/up.sql`. The separate `quick-down.sql` rollback deletes all quick matches. Use it only on a disposable database or after an authorized backup and rollback decision.
