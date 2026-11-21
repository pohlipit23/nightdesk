# Implementation Plan: UI Redesign

## Overview

The implementation is TypeScript in strict mode across `src/`, `shared/email/` and `e2e/`. Order: W0 (this spec and the steering amendments, on main) then W1 (foundation), then W2, W3 and W4 in parallel git worktrees on disjoint files, then W5 (integration). Each workstream below is a heading that one engineer can own end to end. Plan: `docs/plans/2026-11-21-ui-redesign-plan.md`.

Conventions that apply to every task:

- Files use kebab-case names, one React component per file named in PascalCase. Tests are colocated, and property tests sit in a `describe("properties")` block in the same file.
- Every property test uses fast-check with at least 100 runs, carries the tag comment `// Feature: ui-redesign, Property N: <title>`, and has its identifier (for example `P07.4`) in the test title. Failing seeds are saved as regression `examples`.
- Tests run with `FIXTURE_MODE="true"`. Clock, timers and random sources are injected in pure modules. No test calls the network or the live partner API.
- A task is done only when its tests pass, `npm run typecheck` is clean and `npm run lint` (including `lint:tokens`) is clean. Failing tests are never deleted, skipped or weakened, except where this spec names the test to change (for example a loop over `FRIGHT_LEVELS` that shrinks to two).
- No raw colour, size, duration or font value in `src/`: tokens only. A missing token goes to `docs/handoff/token-requests.md` with a `TODO(token)` comment. W1 is the only workstream that edits `src/theme/` (needs `THEME_CHANGE_APPROVED=true`, approved by the owner's "amend as needed" for the items in "Rules changed").
- Before using the UI SDK `Calendar`, `NumberInput`, `Button` or `Field` parts in a new way, read the bundled UI SDK docs. Before writing canvas code, read the motion rules in `night-desk-design.md` as amended.
- Each workstream runs `ocr review --from main --audience agent` in its worktree and fixes applicable findings before it merges to local main. No push.
- Copy: plain hyphens only, no exclamation marks, the plain meaning always present (`copy-voice.md` as amended).

## Tasks

- [x] W0. Spec and rule changes (main, first)
  - [x] 0.1 Write `.kiro/specs/ui-redesign/{requirements,design,tasks}.md`
  - [x] 0.2 Amend `night-desk-design.md`, `copy-voice.md`, `product.md` and `property-and-key-rack/design.md`, each amendment marked "(amended 2026-11-21, UI redesign)"
  - [x] 0.3 Add the session to `docs/kiro-log.md` and update `status.md`
  - _Requirements: all, "Rules changed"_

- [x] W1. Two fright levels and the hidden lamp (foundation, lands first)
  - [x] 1.1 Shrink the theme to two levels
    - `src/theme/tokens.ts`: `FRIGHT_LEVELS = ['lights-on', 'witching-hour']`, `DEFAULT_FRIGHT_LEVEL = 'witching-hour'`, `motionByLevel` with two keys; rename the `dusk` profile to `witchingHour`; fix the comments that say Dusk.
    - `src/theme/tokens.css` and `motion.css`: drop the Dusk wording and the "Witching Hour keeps the Dusk values" comment; `:root` values are the Witching Hour values; the `lights-on` and reduced-motion blocks are unchanged.
    - _Requirements: R07.1.1, R07.1.4_
  - [x] 1.2 Migrate and simplify `fright.ts`
    - `resolveLevel` maps stored `dusk` to `witching-hour`; `createFrightStore` counts a stored `dusk` as stored; `viewOf` scenery is `none` or `changing`; `FrightView.scenery` loses `still`; `GAINS` has two keys. `isFrightLevel` stays strict.
    - Remove every reader of the `still` scenery (grep `still`, `dusk` in `src/app/witching-hour.css` comments, hall components and tests).
    - _Requirements: R07.1.2, R07.1.3, R07.1.5, R07.1.7_
  - [x]* 1.3 Write property test for level resolution
    - **Property 1: Stored levels resolve to one of two levels (P07.1)**
    - In `src/theme/fright.test.ts`. Generate arbitrary strings, null and the reduced flag; assert `dusk` and `witching-hour` give `witching-hour`, unknown strings fall to the default or `lights-on` iff reduced, and the result is always a member of `FRIGHT_LEVELS`.
    - **Validates: Requirements R07.1.2, R07.1.3**
  - [x] 1.4 Build `BrandLamp`
    - Create `src/components/brand-lamp.tsx` per the design: "N", a dotless i with a separate tittle element, a real `<button>` over the tittle (24 px hit area from tokens), accessible names "Lights on, plain list" / "Lights off, the hall" (no `aria-pressed`: the name already says the next action), dim and bright dot states (`data-on`), one visually hidden "Night Desk" text. Calls `setFrightLevel`.
    - Replace `FrightDial` in `src/app/Shell.tsx`; keep DOM order skip link, brand, Sound; remove the `data-slot="fright-dial"` wrapper and its rules in `shell.css` and `header-controls.css`.
    - Delete `src/components/fright-dial.tsx`. Move the boundary allowance to `brand-lamp.tsx` in `src/theme/fright-boundary.test.ts`.
    - _Requirements: R07.2.1 to R07.2.8_
  - [x]* 1.5 Write property test for the lamp's state agreement
    - **Property 2: Name and dot agree at each level, and there is no pressed state (P07.2)**
    - In `src/theme/brand-lamp.test.tsx` (replaces `src/theme/fright-dial.test.tsx`): render at each level and assert the accessible name and the dot's `data-on` agree and `aria-pressed` is absent, activation by click, Enter and Space toggles, and focus stays on the button.
    - **Validates: Requirements R07.2.2, R07.2.4, R07.2.5**
  - [x] 1.6 Drop dusk from sound
    - `src/sound/sound-state.ts` (no dusk gains), `src/sound/engine.ts` (`let level: FrightLevel = "witching-hour"`), `src/components/sound-toggle.tsx` (`SILENT_AT_LIGHTS_ON` names the lights, not Dusk). Update `engine.test.ts`, `sound-state.test.ts`, `use-sound.test.ts`, `sound-toggle.test.tsx`.
    - _Requirements: R07.1.6_
  - [x] 1.7 Shrink every level loop and fix the header tests
    - Every loop over `FRIGHT_LEVELS` or `"dusk"` in unit and e2e tests (`src/components/claw-marks.test.tsx`, `src/app/shell.test.tsx`, `e2e/gallery.spec.ts`, `ledger-scenarios.spec.ts`, `performance.spec.ts`, `polish.spec.ts`, `property.spec.ts`, `search.spec.ts`, `session.spec.ts`, `shell.spec.ts`, `smoke.spec.ts`, `stay-flow.spec.ts`, `witching-hour.spec.ts`) uses two levels and, in e2e, the lamp button instead of the "Dusk" radio. Add header tests to `shell.test.tsx` for the lamp.
    - _Requirements: R07.1.1, R07.2.8, R07.12.4_
  - [x] 1.8 Checkpoint
    - `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, then the e2e specs touched. Run axe on the header at both levels. Merge to local main before W2 to W4 start.

- [x] W2. Talking board search door
  - [x] 2.1 Pure board logic
    - Create `src/features/search/board/board-path.ts` (`boardPath(text)`, up to 12 characters, same letter filter as `RakedText`, constants in this module only) and `candle.ts` (`candlesFor(rooms)` from adults and children, within the existing limits).
    - _Requirements: R07.3.2, R07.3.3, R07.3.6_
  - [x]* 2.2 Write property test for the planchette path
    - **Property 3: The path visits only board letters, in order, at most 12 (P07.3)**
    - In `board-path.test.ts`. Generate strings with spaces, accents, digits and punctuation.
    - **Validates: Requirements R07.3.2, R07.3.3**
  - [x]* 2.3 Write property test for candle counts
    - **Property 4: Candle count equals the guests entered (P07.4)**
    - In `candle.test.ts`. Generate rooms 1 to 4, adults 1 to 6, children 0 to 4 per room.
    - **Validates: Requirements R07.3.6**
  - [x] 2.4 Build the board components
    - `talking-board.tsx` (SVG arc, planchette glide by `transform`, matches along the bottom edge, reduced motion jumps), `moon-calendar.tsx` and `moon.tsx` (SDK `Calendar` range mode inside `DatePickerContent`, moons as `aria-hidden` children, `inRange` darkened), `candelabra.tsx`, `stars.tsx`, `board.css` (tokens only), `index.ts`.
    - _Requirements: R07.3.1, R07.3.4, R07.3.5, R07.3.6, R07.3.7, R07.3.9_
  - [x] 2.5 Wire the costume into the door
    - `search-door.tsx`, `stay-dates-field.tsx` and `guests-field.tsx` render the costume over the real `Combobox`, `DatePicker` inputs, `NumberInput`, `CheckboxGroup` and `Select`. Load the costume lazily after first paint at Witching Hour only; Lights On renders the plain boxed form. `form-draft.ts`, `search-request.ts`, `search-url.ts` and the API are not edited.
    - Keep `openDatePickerKeepingFocus` and the open-on-focus behaviour.
    - _Requirements: R07.3.4, R07.3.8, R07.3.9, R07.3.10, R07.3.11_
  - [x] 2.6 Measure the budget
    - `npm run build`; read the bundle check. If initial JS exceeds 200 KB gzip, make sure the costume is its own chunk and `door-preload.ts` preloads it on idle. Only if it still overshoots raise `BUDGET_BYTES` to `215 * 1024` and record it in `docs/kiro-log.md`.
    - _Requirements: R07.3.10, R07.12.5_
  - [x] 2.7 Tests
    - Update `search-door.test.tsx` (real controls present beside the costume; none at Lights On), `stay-dates-field.test.tsx` (open-on-focus workaround still passes; moon days keep the SDK names), add `moon-calendar.test.tsx` (arrow keys, Page Up and Down, range pick by keyboard, Escape) and `e2e/search.spec.ts` selectors.
    - _Requirements: R07.3.4, R07.3.5, R07.12.4_
  - [x] 2.8 Checkpoint
    - `npm test`, `npm run lint`, `npm run build`, `ocr review --from main --audience agent`; fix findings; merge to local main.

- [x] W3. Hall: light under the doors, and the camera walk-in
  - [x] 3.1 Waiting hall data and copy
    - Add `progress: number` to `HallProps` (`src/features/search/types.ts`), supplied by `ResultsScene` from `run.progress`. Add `waitingStatus(n)` to `copy.ts` ("Checking the rooms. N hotels have answered."), and use it as the status line while `searching`; announce only when N changes.
    - _Requirements: R07.4.2, R07.4.4_
  - [x] 3.2 Build `waiting-doors.tsx`
    - `WAITING_DOORS = 6`, `warmStrips(answered)`, six shut doors in the hall's own geometry (constants in `hall-geometry.ts`), Threshold_Strips (cold, warm), the Walker (feet shadows, `transform` only, paced by `progress`, ambient loop under `--nd-ambient-state` and `--nd-motion-travel`).
    - _Requirements: R07.4.1, R07.4.2, R07.4.3, R07.4.8, R07.4.9_
  - [x]* 3.3 Write property test for warm strips
    - **Property 5: Warm strips equal min(hotels, 6) and never decrease (P07.5)**
    - In `waiting-doors.test.tsx`. Generate arrival sequences and assert the count at each step and monotonicity within a run.
    - **Validates: Requirements R07.4.3**
  - [x] 3.4 Hand the waiting doors over to the real doors
    - `hall.tsx` and `hall-door.tsx` render waiting slots in the same `HallDoor` positions and keys, so a landing hotel's blade sign and lamp appear on the same element with no unmount. The creep is enabled only when the run is not `searching`. Play `door-tap` once per arriving hotel (paced one per 300 ms; only the strips stop at six) (stub the cue id until W4 merges).
    - _Requirements: R07.4.5, R07.4.6, R07.4.7_
  - [x] 3.5 Hall stage and routing
    - Add `src/features/search/hall-stage.tsx` and `held-hall-preview.tsx`. In `src/app/routes.tsx` insert a pathless layout route (lazy `HallStage`) around `/results` and `/hotel/:id` inside the Shell route. `HallStage` renders `<Outlet />` and, for the length of a move, an inert, `aria-hidden` presentational `Hall` built from the newest `heldRuns` entry via `takeHeldRun` (no effects, no requests, no cues).
    - _Requirements: R07.5.1, R07.5.9_
  - [x] 3.6 The camera move
    - In `hall.tsx` and `hall.css`: on `opened`, walk to the door, set `--hall-yaw` (sign from `doorSideOf`) and `--hall-push` on the eye transform, swing the leaf (`data-opening`), fill with lamplight; numbers in `hall-geometry.ts`. In `src/features/property/`: `useWalkInGate` becomes `useCameraGate` (same `shouldWalkIn` rule); the room page renders from the first frame, `inert` until the move ends, rising out of the light; focus goes to the `h1`. Back plays the move in reverse through `walkOut` and restores the held run at its door. `walk-in.tsx` stays as the fallback for a PUSH without a held hall. `use-open-door.ts` is not changed.
    - _Requirements: R07.5.2 to R07.5.7_
  - [x]* 3.7 Write property test for the move's duration
    - **Property 6: The camera move never exceeds 1.6 s (P07.6)**
    - In `src/features/property/walk-timing.test.ts`. Generate any `--nd-dur-walk` value and assert `walkPhases` total is at most `WALK_IN_MAX_MS`.
    - **Validates: Requirements R07.5.4**
  - [x] 3.8 Tests and performance contracts
    - `hall.test.tsx`, `copy.test.ts`, `results-page.test.tsx`, `use-open-door.test.tsx` (still synchronous and in order), `hall-stage.test.tsx`, `walk-in.test.tsx` (fallback). `e2e/performance.spec.ts` contracts unchanged (track transforms within 100 ms, restore within 300 ms, `[data-slot="walk-in"]` gone within 3 s; rename the selector in the test only if the element is renamed). `e2e/property.spec.ts` for the walk.
    - _Requirements: R07.5.8, R07.12.4_
  - [x] 3.9 Checkpoint
    - `npm test`, `npm run lint`, `npm run build`, the performance spec, `ocr review --from main --audience agent`; fix findings; merge to local main.

- [x] W4. Blood: engine, page turns, signed ledger, payment, deed and email
  - [x] 4.1 Blood engine
    - Create `src/components/blood/blood-engine.ts` (`createBlood(config, sources, rng)`, bead, stick-slip, merge, sheet, drain, `maxBeads` cap; no clock, DOM or `Math.random`).
    - _Requirements: R07.6.1, R07.6.2, R07.6.5_
  - [x]* 4.2 Write property test for determinism and the cap
    - **Property 7: The engine is deterministic and capped (P07.7)**
    - In `blood-engine.test.ts`. Generate seeds, sources and step sequences; assert equal frames for equal inputs, live beads at most `maxBeads`, and volume conserved on merge.
    - **Validates: Requirements R07.6.1, R07.6.2, R07.6.5**
  - [x] 4.3 Canvas, hook, guard
    - `blood-canvas.tsx` (one canvas, one SVG filter, colours from `--nd-blood*` through computed style, `aria-hidden`, `pointer-events: none`), `use-blood.ts` (one frame loop, only at full motion and a visible document, stops on unmount; reduced draws the settled state once or nothing), `blood.css`, `index.ts`. Add `canvas-guard.test.ts` failing on `getContext(` or `requestAnimationFrame` under `src/` outside `src/components/blood/` and the explicit existing allowances (`hall.tsx` uses `requestAnimationFrame` today; list it).
    - _Requirements: R07.6.3, R07.6.4, R07.6.6, R07.6.7, R07.6.8_
  - [x] 4.4 Sound cues
    - `src/sound/cues.ts` and `sound-state.ts`: add `hand-slap` (from `thud()`), `thumb-press`, `door-tap`; update the cue lists in `engine.test.ts`, `sound-state.test.ts` and the gallery's `CUES` table with plain meanings "Page turn", "Signed", "A hotel answered". W3's stub is replaced by the real id on merge.
    - _Requirements: R07.11.1 to R07.11.4_
  - [x] 4.5 Handprint and page turn
    - Move `handprint()` from `hall-scenery.tsx` into `src/components/blood/handprint.tsx` and import it from the hall (a one-line change in W3's file, coordinated in W5). Create `page-turn.tsx`: `usePageTurn()` returning `turn(navigateFn)` and `<PageTurnLayer />` mounted once by the Shell (`src/app/Shell.tsx`, a one-line mount, coordinated with W1's change in W5). Up to four prints with `hand-slap`, a smear wipe, navigation requested at once, about 1.4 s, cap timer, cut at reduced motion and Lights On. Call `turn` at room to guests (property feature), guests to payment (ledger) and payment to confirmation (payment provider result).
    - _Requirements: R07.7.1 to R07.7.8_
  - [x]* 4.6 Page turn tests
    - `page-turn.test.tsx`: navigation is requested at once; the layer is `aria-hidden` and `inert` and never swallows a press; cut at reduced motion and at Lights On; the cap timer ends it; no more than four prints.
    - _Requirements: R07.7.3, R07.7.5, R07.7.6, R07.7.7_
  - [x] 4.7 Ledger as Terms of residence
    - `ledger-copy.ts` (sheet heading, `with`, `signName`, `signHint`), `ledger-field.tsx` (`BloodEcho`, `BloodUnderline` and an ember blot replace `PenStroke` and `InkBlot`; `Input` and `Select` unchanged), `party-list.tsx` ("With ..." lines), `ledger.css`. Money, dates and terms stay ink.
    - _Requirements: R07.8.1, R07.8.2, R07.8.3, R07.8.7, R07.8.10, R07.8.11_
  - [x] 4.8 Hold to sign
    - Create `src/features/ledger/sign-button.tsx` and `sign-gate.ts` (`SIGN_HOLD_MS` about 900, `createSignGate`). Pointer hold fills with `transform: scaleX`; an early release signs nothing; Enter, Space and a `click` with `detail === 0` sign at once; `aria-describedby` hint; accessible name begins with the visible "Sign"; same continue handler as today; `thumb-press` on completion. Replace the Continue button in `ledger-page.tsx` at Witching Hour with full motion; keep the plain `Button` at Lights On, and sign on activation at reduced motion.
    - _Requirements: R07.8.4, R07.8.5, R07.8.6, R07.8.8, R07.8.9_
  - [x]* 4.9 Write property test for the sign gate
    - **Property 8: Signing happens exactly on a full hold or a key or click activation (P07.8)**
    - In `sign-gate.test.ts`. Generate down and up times and event kinds; assert signs iff the hold is at least `SIGN_HOLD_MS` or the event is a keyboard or click activation, and never on an early release.
    - **Validates: Requirements R07.8.4, R07.8.5**
  - [x] 4.10 Payment countersigned
    - Add `countersign.tsx` to `src/features/payment/` and use it in `payment-page.tsx`; `payment.css` re-skin. `PayButton` (inactive, `aria-disabled`, `data-agent-confirm`), the note, `ClosetBreakdown`, `CurseClause`, `ChangeDetails`, the hold badge and the `PaymentProvider` seam are unchanged. Totals and terms stay ink.
    - _Requirements: R07.9.1 to R07.9.6_
  - [x] 4.11 Deed of stay component and route
    - Create `src/components/deed/deed-of-stay.tsx` (`DeedProps`, no API types) and `src/features/confirmation/index.tsx` (the lazy `/confirmation/:stayId` page, added as one child in `src/app/routes.tsx`; in phase 1 it renders only the not-found or lapse state for a real stay).
    - _Requirements: R07.10.1 to R07.10.4, R07.10.9_
  - [x] 4.12 Email template
    - Create `shared/email/deed-email.ts` (`deedEmail(props)` returns `{ subject, html, text }`; table layout, inline styles, literal colours, no script, no web fonts, no remote image, escaped props).
    - _Requirements: R07.10.5, R07.10.6, R07.10.10_
  - [x]* 4.13 Write property test for the email
    - **Property 9: The email is script-free, image-free and complete in text (P07.9)**
    - In `shared/email/deed-email.test.ts`. Generate props including hostile strings; assert no `<script`, no remote image, no `var(--`, every prop escaped, and every figure in `html` appears in `text`.
    - **Validates: Requirements R07.10.5**
  - [x] 4.14 Gallery and the booked demo
    - `src/features/gallery/booked-demo.ts` (invented data, no real hotel brand, no request), a `DeedSection` in `gallery.tsx` rendering `DeedOfStay` and an `<iframe sandbox srcDoc>` of the email, and the three new cues in the `CUES` table. Verify the iframe renders under `public/_headers` in the browser pane.
    - _Requirements: R07.10.7, R07.10.8, R07.11.2_
  - [x] 4.15 Tests
    - `blood-canvas.test.tsx`, `use-blood.test.ts`, `ledger-page.test.tsx` and `ledger-field` cases (echo `aria-hidden`, `Input` unchanged, `ledger-form.test.ts` untouched and green), `payment-page.test.tsx` (Pay still inactive, totals in ink), `deed-of-stay.test.tsx`, `e2e/gallery.spec.ts` (deed and email visible), `e2e/ledger-scenarios.spec.ts` and `e2e/stay-flow.spec.ts` (hold to sign by keyboard).
    - _Requirements: R07.8.2, R07.8.9, R07.9.2, R07.12.4_
  - [x] 4.16 Checkpoint
    - `npm test`, `npm run lint`, `npm run build`, `ocr review --from main --audience agent`; fix findings; merge to local main.

- [x] W5. Integration and checks
  - [x] 5.1 Merge W2, W3 and W4
    - Merge into local main in that order; resolve `src/app/routes.tsx`, `src/app/Shell.tsx`, `src/features/search/hall-scenery.tsx` (handprint move), `src/features/gallery/gallery.tsx`, `src/sound/cues.ts` and `sound-state.ts`. Replace W3's `door-tap` stub with W4's cue.
    - _Requirements: R07.7.1, R07.11.1_
  - [x] 5.2 Update the docs
    - `docs/design` notes, `.kiro/steering/status.md`, `docs/kiro-log.md`, and the steering amended in W0 where the build differs from the plan; list every rule change.
    - _Requirements: R07.12.9_
  - [x] 5.3 Full checks
    - `npm test`, `npm run test:worker`, `npm run typecheck`, `npm run lint`, `npm run build` (bundle check; Owner decision 2 only if needed), `npm run e2e`.
    - _Requirements: R07.12.2, R07.12.5, R07.12.6_
  - [x] 5.4 Accessibility and motion runs
    - axe at both levels on every page of the flow (zero serious or critical), a keyboard-only run from search to the deed demo, and reduced-motion runs asserting every transition is a cut and no ambient or canvas animation runs.
    - _Requirements: R07.12.1, R07.12.3, R07.12.4_
  - [ ] 5.5 Manual pass
    - Preview build in the browser pane, a screenshot of each scene at Witching Hour and at Lights On, and at phone width.
    - _Requirements: R07.12.1_
  - [x] 5.6 Review
    - `ocr review --from main --audience agent` on the merged result; fix what applies; record the outcome in `docs/kiro-log.md`.

## Verification (from the plan)

- Unit: blood engine (deterministic frames), brand lamp, moon calendar keyboard, candle steppers, waiting hall states, camera timing, ledger hold-to-sign.
- e2e: search to confirmation at both levels; reduced motion cuts every transition; keyboard-only through the whole flow; the performance spec's contracts unchanged.
- Manual: preview build in the browser pane, screenshots of each scene at Witching Hour and Lights On, phone width.
