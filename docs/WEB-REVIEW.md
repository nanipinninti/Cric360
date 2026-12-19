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
