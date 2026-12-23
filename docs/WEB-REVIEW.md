# Web review gates

Every milestone requires separate functional, visual and user-experience evidence. The founder decides acceptance. A passing test run alone does not establish readiness.

1. Confirm behavior against persistent data, exercise error and recovery paths, and run the API and browser suites. Use separate fixture databases.
2. Compare the rendered candidate against both the approved reference and the prior implementation. Inspect typography, token values, icon sizes, alignment, spacing, hierarchy, field and button states, responsive navigation, and the edges of each photograph. Include light and dark at 360, 390, 768, 1280 and 1440 CSS pixels. Record intentional differences, unresolved issues and the source revision.
3. Complete representative journeys with keyboard and pointer. Check zoom, focus entry and return, fixed navigation clearance, consent defaults, destructive actions and actual empty states. Retest material findings independently. State device and assistive technology gaps.
4. Keep source art and visual reports in the ignored workspace. Only synthetic demonstration data belongs in preview components. Record review conclusions without publishing private captures or product plans.

## Local visual tests

After the normal dependency setup, use a running Docker engine and a Playwright browser. The suite runs an existing built bundle against its own disposable PostgreSQL database on loopback. It does not start or reseed the regular demo server. The site uses a local hero image as described in README. Use an approved local copy for the visual suite. VISUAL_PORTRAIT may point to an optional synthetic PNG. Keep browser, assets and version identical between passes.

- Build the predecessor first and use `bash tooling/visual.sh before` to retain a baseline. This is a one-time capture. The predecessor displayed settings, photo and privacy in the profile editor.
- Build the current candidate with `pnpm build`. Capture with `bash tooling/visual.sh after`. Archive earlier candidates before replacing a reviewed set.
- Run `bash tooling/visual.sh repeat` to compare full-length screenshots against the reviewed candidate. For system Chrome prefix the commands with `PW_CHANNEL=chrome`.
- Check the JSON reports and the original viewport images separately. Full-length captures extend the viewport height for fixed navigation. Compare real viewport captures for occlusion. Render stability is a separate question from design fidelity.

## Component ownership

Shared palette, typography and spacing live in packages/design-tokens. Shell owns account navigation, theme selection and the responsive frame. UI primitives in ui.tsx include title, field, actions, card, switch, status, dialog and table. Home owns cricket-specific score, badge, innings, tournament and fixture presentation. Keep real access decisions in the service. Example matches and standings render only when the session explicitly enables demo mode.

## Interaction and performance acceptance

At each milestone review functionality, visual design, interaction quality and performance separately. Exercise mouse, touch and keyboard from entry through dismissal, failure and recovery. Require visible focus, stable action positions, announced progress, preserved drafts on network interruption, duplicate submission protection and reduced motion. Verify appearance on reload, operating system changes and across tabs. Keep short recordings private.

Use the shared fast duration for press and hover feedback and the base duration for surfaces and entrances. Use the shared easing curve. Keep controls available immediately. Measure input to visible feedback on the running build, check for layout shifts during submission and record environment, sample size and limitations. Investigate slower interactions before sign-off.

### M1.1 interaction inventory

| Surface | Expected behavior | Checks |
| --- | --- | --- |
| Appearance and icon buttons | Selected radio item, clear icon and check mark, visible keyboard focus, outside dismissal, Escape and reverse Tab return | Keyboard, mouse, touch, two tabs, preference reload, system change and reduced motion |
| Header, More, search and account links | Named actions, focus restored on cancellation, navigation reaches content, result count announced | Signed-out independent review, signed-in settings journey and keyboard dialog checks |
| Match filters and administration sections | Pressed state remains distinct from focus, arrows move focus, Enter activates | Preview and dashboard journeys |
| Profile, guest and verification forms | Native labels, meaningful validation, disabled bounds, preserved drafts on temporary session failure | Date entry, jersey arrows, text edits, selects, visibility toggles, verification and guest consent |
| Photograph picker | Preview, replacement, cancellation, same-file selection, upload retry and explicit removal | Synthetic local images, interrupted upload and removal, Escape and focus return |
| Dialogs and access controls | Native modal focus containment, named destructive action, return to trigger on cancellation, failed actions stay open | Confirmation cancellation, failed requests, account and role checks |
| Submission feedback | Busy state without moving the action, duplicate writes blocked, announced success or recoverable error | Held request, repeated Enter, position comparison, interrupted requests and refresh |

Use native date, file and ordinary select controls for platform input support. Chrome emulation covers the web controls. Verify operating system pickers, assistive technology announcements and physical touch behavior separately.

## Stage A component review

Run `pnpm demo` and visit `/showroom` on the demo origin. This lazy route is restricted to the local demo. Experiment with match filters, appearance, keyboard menus, gestures, field validation, photograph selection, feedback states and numeric typography. The studio holds examples in memory. Appearance persists across the site. Follow the Matchday link to the working app where account edits persist.

The component source is shared with the site. Use the role tokens in packages/design-tokens for type and palette. Keep control anatomy in ui.tsx and controls.css, and coordinate motion in motion.css and motion.tsx. Preserve accessible platform behavior for date and file controls. Select enhancements require base-select support and a fine pointer. Keep the ordinary select usable when either is absent.

Recheck the studio in both themes at phone and desktop widths. Verify reduced motion, invalid inputs, repeated interactions and no mutation requests. Compare the account drawer and mobile sheet, the position of the first live result, and visibility of privacy and photograph controls. Keep real-browser captures and traces private. Review each remaining view separately after the founder accepts the direction.

## Clean URL checks

Open `/matches` directly, refresh and follow links with Back and Forward. Existing `/#home` bookmarks should become `/`. Copy a scorecard link and verify that it opens at `/card/<id>` in a signed-out window. Check that the previous `/#card/<id>` link reaches the same scorecard. For offline scoring, reload `/quick/<id>` after an online visit and confirm pending deliveries survive.

The local server already serves the app shell for deep links. Any future host must serve it for application routes while keeping API and static file requests separate.

## Independent review before founder handoff

The CTO coordinates these reviews for each web milestone. Record the candidate commit, any local changes and named reviewers in the work register. Keep one writer per file and at most three active specialists. The feature author can explain implementation details. Assign acceptance checks to people or agents who did not build the feature.

1. Testing runs the complete journey on a disposable database. Establish expected results independently, then compare the writer, another account and the persisted outcome after reload. Exercise lost responses, retries, simultaneous changes, offline recovery and permission changes. Add reproducible tests for uncovered failures.
2. QA explores beyond the scripted paths. Check boundary values, interrupted actions and realistic mistakes. Record severity, setup, action order, expected and observed results, platform and revision. Separate confirmed failures from product decisions. Retest fixes against the original reproduction.
3. Design operates the running candidate and inspects real captures against the approved reference. Cover the widths and themes above, plus short screens, long names, zoom and touch. Inspect fields, controls, data hierarchy, menus and dialogs through default, hover, keyboard focus, press, disabled, pending, error and success states. Check motion, reduced motion, clipping, scroll position, layout shifts and focus restoration. A stable image or an automated accessibility result alone cannot establish visual quality.
4. The CTO reports each review separately with actual scope, failed cases, fixes, independent retest evidence and untested conditions. Identify owners for remaining issues. The CEO Office checks the evidence and recommends whether to proceed. Keep unresolved scoring, permission, data-loss and blocked-interaction issues visible before any acceptance recommendation. The founder decides acceptance.

For Quick Cricket, run `CRIC_M2_CAPTURE=1 PW_CHANNEL=chrome pnpm browser`. Inspect the current scorer and correction dialog captures in the ignored `.local/m2-review/` directory. Also exercise setup, invitation, reconnect, conflict and final scorecard states manually. Compare corrected target, winning margin, individual figures and both innings with the persisted deliveries. Report Quick Cricket test counts separately from the site total. A tab reopen does not prove recovery after a full browser restart.

### Candidate retest record

For every milestone, reproduce findings on the baseline and repeat those exact actions on the identified fix commit. Testing, QA and Design each operate the signed-in application directly. Record any intervening edits and distinguish a focused retest from a full matrix rerun. Include 320 × 568 alongside the standard widths, check that feedback never covers active controls, and verify error recovery without scrolling back to find the message. Record the browser and device, interaction timing method, relevant sample size and any unmeasured conditions. Keep recordings and fixture details private.

For scoring, compare a winning automatic penalty with a penalty that only ties the scores. Repeat after changing the target. Compare a last-ball dismissal with one delivery remaining. Check both reader views after reload. Include historical persisted entries and an older invalid pending draft. Confirm the draft is reviewable before explicit discard and only the valid replacement is sent.

### Tournament review

Use separate organizer, unauthenticated entrant and spectator browser contexts. Confirm that a verified organizer or admin can create a tournament and that an unrelated account cannot manage it. Enter an individual and two teams through the shared link. Lose the first response after commit, close registration while the player is offline, reconnect, refresh in the app and check the original submission. Verify exactly one pending entry. Reopen, try duplicate contacts with case differences, and race opposite review decisions. Check that approval creates a guest only in that event.

Test guest photo permission, replacement and removal independently of registration. Inspect the public response as well as visible images. Keep contact addresses, unapproved rosters and private media out of spectator views. Schedule two approved sides and try a conflicting kickoff and a cross-event pairing. Revoke the organizer role and verify loss of match controls after reload.

Score a fixture, correct the winner to a tie, then change the target. Verify points, batting and bowling figures and aggregate NRR after each change. Verify an early all-out, an extras-only chase, separate group tables, a knockout and one competition with both stage kinds. Use the same mobile widths and keyboard, touch, error and focus checks as the scoring review. Keep synthetic fixtures and browser traces private.
