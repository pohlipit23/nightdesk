# Implementation Plan: The Last Free Minute

## Overview

TypeScript throughout (React 19 SPA, shared pure modules, Vitest, fast-check, Playwright with axe). The plan is seven consolidated tasks, in order: the pure calculator and clock model, an owner approval gate on an animated mock, the FeeClock on the room door, the gallery demo, end-to-end coverage, the full checks, and delivery through the CI deploy. Every task is required, and each task carries its own tests. A task is done only when its tests pass and `npm run typecheck` is clean (`testing.md`).

Constraints for every task: no new or upgraded packages (Dec 2 freeze); tokens only, `src/theme/` is read-only; UI SDK parts only through the wrappers in `src/components/`, after reading `node_modules/@ui-sdk/react/docs/llms.txt` and the skill in `node_modules/@ui-sdk/core/skills/`; no canvas or `requestAnimationFrame` outside `src/components/blood/`; winding the clock makes no network request; copy follows `copy-voice.md`; tests run in fixture mode with an injected clock.

## Tasks

- [x] 1. Pure fee-at-time calculator, clock model and sample in `shared/last-free-minute/`, with unit and property tests
  - Fee-cap refactor first, with no behaviour change: factor the cap rule out of `clampFee` in `shared/cancellation-timeline.ts` into an exported `capFee(fee, total)` that both modules use. `clampFee` keeps its existing one-time log. The existing `cancellation-timeline` tests must pass unchanged.
  - `fee-at-time.ts`: `FeeAnswer` and `feeAt(offer, instantMs)` as in the design. Build the Policy_Intervals from `offer.cancellations` plus the synthetic free interval from `freeWindowEnd`. Check the window fault through `windowFaultNote` first. Classify each interval as "certainly covers" or "may covers" through `shared/partner-time.ts` (start inclusive, end exclusive, no end means until check-in). Then decide confirmed, gap, conflict or unzoned straddle. Never read `toTimeline` output.
  - `clock-model.ts`: `coveredSpan`, `feeChanges`, `snapPoints`, `startingPreview`, `nearestSnap`, `crossing`, `feeDisplay`, plus a zone-label helper for the readout and pure clamp and settle helpers for the controls ("Before deadline", "At deadline", step target, drag settle). The settle helpers let P9 and P11 run without the DOM. `feeDisplay` gives `formatMoney(fee, { whole: true })`, "Less than " plus one whole unit of the offer currency, or "The cancellation fee could not be confirmed for this time." with the existing note.
  - `sample.ts`: `SAMPLE_OFFER` (the normalized `nd-offer-1`, USD, the terms from the design's data table) and `SAMPLE_NOW_MS` (`2026-12-08T17:59:00Z`). Add a test that it matches `nd-offer-1` in `fixtures/partner/rooms.refundable.json` after normalization, so the sample cannot drift from the fixture.
  - Unit tests in `fee-at-time.test.ts` and `clock-model.test.ts`: inclusive start and exclusive end at exact boundaries, an offset-bearing timestamp, fractional seconds, an ambiguous boundary without an offset, conflicting intervals, a gap, missing terms, an `unreadable` or `contradicted` free window carrying the existing note, a fee capped at the total, a positive fee that rounds to zero ("Less than USD 1"), a flat fee with no change (preview is now, no deadline), and the six Gallery_Demo cases with the span end at `2026-12-10T15:00:00Z`.
  - Property tests in a `describe("properties")` block of the same files. Each carries the tag comment `// Feature: last-free-minute, Property N: <title>` and runs at least 100 times. Generators produce 0 to 4 intervals with `Z`, fixed-offset and unzoned boundaries, fractional seconds, overlaps, gaps and fees above the total. Seed any failure found into a named regression case.
    - P1 Exact boundaries, start inclusive and end exclusive (R5.3, R5.6)
    - P2 Constant inside one interval (R5.6, R5.12, R10.2)
    - P3 Offset equivalence and determinism (R5.4, R5.12, R3.6)
    - P4 Unzoned ambiguity is local to the straddled boundary (R5.9, R5.10)
    - P5 Gaps and conflicts are Unconfirmed (R5.6, R5.7, R5.8)
    - P6 Fee cap and integer minor units (R5.5)
    - P7 A fractional fee shows "Less than" (R6.2)
    - P8 Starting Preview_Time (R3.1, R3.2, R3.5)
    - P9 Preview stays within `[now, spanEnd]` under any control sequence (R3.3, R3.4)
    - P10 Snap points are ordered and within the Covered_Span (R4.2, R4.3, R10.4)
    - P11 A control press and a drag land on a snap point (R4.2, R4.3, R4.5)
    - P12 Rewind returns the same answer and text (R10.3, R5.12, R6.4)
    - P13 Crossing direction drives stamp and ink lift, and a reset never stamps (R7.2, R7.7, R7.10)
    - P14 Zone label follows the boundaries (R2.4), tested on the zone-label helper
    - P15 Gallery sample cases (R9.5 to R9.9), as an example-based test over `SAMPLE_OFFER`
  - Run `npm test` and `npm run typecheck`.
  - _Requirements: 3.1-3.6, 4.2, 4.3, 4.5, 5.1-5.12, 6.1-6.4, 7.2, 7.7, 7.10, 9.2, 9.5-9.9, 10.1-10.5_

- [x] 2. Owner approval gate: animated SVG mock of the Witching Hour clock and ledger
  - Build one inline animated SVG artifact (`create_artifact`, kind `svg`) showing the room door's rates panel at desktop width and at phone width (320 to 390 px) side by side. It must show the brass clock beside the Curse_Clause, the readout ("Preview time", "Cancellation fee"), the "Before deadline" and "At deadline" buttons, and the ledger.
  - Animate the sequence: 17:59 with USD 0, the minute hand moving to 18:00, the stamp of USD 162 into the ledger, the panel darkening and shaking for under 1 second while the photos and "Take this key" stay still, then a rewind to 17:59 with the ink lifting. Use the token colours (read their values from `src/theme/tokens.css`); the stamped fee is ink and brass, never blood, because it is money. Keep within three flashes per second.
  - Make the stamp moment strong, not subtle (owner preference). Also show the Lights On version: the same buttons and readout, plain and still.
  - Stop and wait for the owner's approval, using `user_input`. Do not start task 3 until the owner approves. Fold any requested changes into the mock and ask again.
  - _Requirements: 1.1, 1.2, 1.3_

- [x] 3. FeeClock component in `src/components/fee-clock/`, the `ledger-stamp` cue and the room door wiring, with component tests
  - Build it to the approved mock. Files: `fee-clock.tsx`, `clock-face.tsx` and `ledger.tsx` (`aria-hidden` SVG scenery, Witching Hour only), and `fee-clock.css` (tokens only). Props: `offer`, `nowMs`, `checkInMs`, `headingLevel`, `scrollOnHash`.
  - State is the Preview_Time and the target index. Capture `now` once per `offer.id`. On first show and on a key change, apply `startingPreview` with no stamp and no strike. Every control goes through one `settle()` that uses the task 1 helpers: clamp, snap a drag to the nearest snap point, recompute the answer in the same render, and make one polite live-region announcement of the settled time and fee.
  - Controls: "Before deadline" and "At deadline" at both levels. Previous and next deadline controls appear when there is more than one Fee_Change. Use the `Button` wrapper; a control that cannot act uses `disabled focusableWhenDisabled` with a hint. Each control has a visible focus ring, is keyboard operable and is at least 44 px where it fits, never under 24 by 24 px at 320 px. At Witching Hour the minute hand can be dragged with a pointer (mouse and touch) in either direction and snaps on release.
  - Readout: "Preview time" with date, time and the zone label when the boundaries carry an offset, the date updating across days. "Cancellation fee" shows `feeDisplay` output; for Unconfirmed it shows the fixed sentence and keeps the existing note.
  - Witching Hour effects, driven by `crossing()`. First confirm in the DOM that the `terms` node renders inside `data-slot="room-rates"` with `data-area="view"` and `data-area="foot"` outside it. A stamp puts the fee in the ledger in ink and brass tokens (never a `--nd-blood*` token, the value is money), darkens and shakes `data-slot="room-rates"` for at most 1 s with `--nd-dur-*` tokens (one timer, cleared on unmount), and plays `ledger-stamp` once. A stamp within 1 s of the previous darken updates the ledger but does not darken or shake again, so rapid presses stay within three flashes per second. The OS reduced-motion setting does not stop these effects; only Lights On does. An ink lift plays no strike. The readout stays legible throughout. Photos (`data-area="view"`) and the reserve bar (`data-area="foot"`) are never moved, dimmed or covered.
  - Lights On: the same buttons and readout, no clock face, no ledger effects, no CSS animation or transition, no sound. Switching level keeps the Preview_Time and the answer.
  - Sound: add `ledger-stamp` (a short synthesized brass strike, about 0.25 s at most) to `src/sound/cues.ts` and to the `SoundCue` union in `sound-state.ts`. Mute and Lights On silence come from the existing engine.
  - Wiring in `src/features/property/index.tsx`: render `<FeeClock key={selected.offer.id} offer={selected.offer} nowMs={clock.now()} checkInMs={…} headingLevel={3} />` beside `<CurseClause>` inside the rates panel, with check-in from the search context. The Curse_Clause and `windowFaultNote` stay unchanged. Refreshed terms recompute the clock.
  - Component tests in `fee-clock.test.tsx` and the existing property page tests:
    - labels, and both levels
    - the live region announces once per settle
    - the level switch keeps the preview
    - a key change and refreshed terms recompute, with no stamp
    - the flat-fee case and the Unconfirmed sentence with its note
    - a stamp plays one cue and a lift plays none
    - mute plays nothing
    - no `fetch` while winding
    - "Take this key" behaves the same after winding
    - the darken and shake target only the rates panel and end within 1 s
    - five rapid forward stamps within one second darken the panel at most once
    - the ledger's stamped fee uses no `--nd-blood*` token
    - keyboard, focus and ARIA through the UI SDK testing kit
    - Lights On starts no animation or transition, and the canvas and `requestAnimationFrame` guard test still passes
  - Run `npm test`, `npm run typecheck` and `npm run lint` (including `lint:tokens`).
  - _Requirements: 2.1-2.9, 3.3, 3.4, 4.1, 4.4-4.9, 6.1-6.4, 7.1-7.11, 8.1-8.3_

- [x] 4. Gallery demo at `/gallery#last-free-minute`
  - Add `src/features/gallery/last-free-minute-demo.tsx`: a gallery `Section` titled "Sample room rate" with `id="last-free-minute"`, rendering the production `FeeClock` with `SAMPLE_OFFER` and `SAMPLE_NOW_MS`. Add it to `gallery.tsx`. The gallery feature imports from `shared/` and `src/components/` only.
  - On mount with the `#last-free-minute` hash, scroll the section into view with `scrollIntoView({ block: "start" })`, which does not animate. The clock opens at 8 Dec 2026 17:59:00 UTC with USD 0, one "At deadline" press from the USD 162 stamp, and stops at 10 Dec 2026 15:00 UTC.
  - The Sample_Clock stays out of the room door: it is imported only by the demo and the tests.
  - Component tests, covering the six acceptance cases (R9.4 to R9.9; the 17:59:59.999 instants are in task 1's unit tests): the label and hash scroll, the 17:59 start with USD 0, "At deadline" giving USD 162 with a stamp, the next deadline giving USD 486, a rewind to the first position giving USD 0, no control going past the span end, and the same result whatever the real clock reads (inject a different real `now`).
  - _Requirements: 9.1-9.10_

- [x] 5. End-to-end coverage in `e2e/last-free-minute.spec.ts`
  - Room flow in fixture mode through the existing helpers in `e2e/stay-support.ts`: session, search, results, property, select a key. Control the browser clock with Playwright's `page.clock` (`testing.md`: no uncontrolled clock), at an instant before the loaded offer's first fee change. Derive every expected date, time and fee from that controlled time and the offer the page loaded (read the properties response through `page.waitForResponse`, or the rendered Curse_Clause), never from hard-coded fixture values.
  - Cases:
    - before and at deadline give the derived fees
    - a key change recomputes the clock
    - a level switch keeps the preview
    - the whole clock works by keyboard only
    - at 320 px touch, buttons only, with targets of at least 24 by 24 px
    - muted, no cue plays
    - at Witching Hour the stamp shake ends within 1 s, and the photos and reserve bar keep their boxes
    - at Lights On no animation runs
    - axe finds zero serious or critical violations at both levels
  - No stay is created by winding: watch `page.on("request")` and assert that no `/api/stays` call and no other `/api/*` call is made while winding. "Take this key" afterwards proceeds to the ledger as usual.
  - Gallery: open `/gallery#last-free-minute`, assert the "Sample room rate" section is in view, and cover the six acceptance cases R9.4 to R9.9 as far as the controls reach them: opens at 17:59 with USD 0 (R9.4, R9.5), "At deadline" gives 18:00 with USD 162 and a stamp, "Before deadline" on the next target gives 9 Dec 17:59 with USD 162 (R9.6), "At deadline" there gives 18:00 with USD 486 (R9.7), a rewind to the first position gives USD 0 (R9.8), and no control goes past 10 Dec 15:00 (R9.9). The 17:59:59.999 instants are not reachable by a control and stay in the unit tests. Run axe at both levels.
  - Screenshots: before and after winding the room door, at desktop and phone width, attached with `testInfo.attach` and saved under the test output folder. Record their paths for the final report.
  - Run the new spec on its own until it is green (`npx playwright test e2e/last-free-minute.spec.ts --project=chromium`), then the whole suite with `npm run test:e2e` (the `tech.md` contract name; it runs `npm run e2e`, the `chromium` and `stripe-test` projects).
  - _Requirements: 2.7-2.9, 4.7, 4.8, 7.4-7.6, 8.2, 8.3, 9.1, 9.4-9.9, 10.6-10.9_

- [x] 6. Full checks and regression fixes
  - Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` (including the bundle size check) and `npm run test:e2e` (runs `npm run e2e`: the `chromium` and `stripe-test` projects). The `webkit-smoke` project (`npm run e2e:webkit`) runs in CI on macOS and is not part of the local gate.
  - Fix every regression the feature introduced in the code, never by weakening or deleting a test. Rerun a failure on its own to separate known load flake from a real failure, and record which was which.
  - Check the browser console in the e2e runs for errors and warnings from the new code and fix them.
  - Check the diff for key-shaped strings, `.dev.vars` content, private hostnames and real personal data (`security.md`).
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 11.1_

- [x] 7. Delivery: docs, commit, CI deploy, live verification and final report
  - Add the `/gallery#last-free-minute` link to the README judge instructions, with the clicks to see the stamp ("At deadline", then "Before deadline" to rewind).
  - Add the session line to `docs/kiro-log.md` through the existing workflow (`scripts/kiro-log.mjs` and its hook). Do not hand-edit the format. Update `.kiro/steering/status.md` with a "Last free minute" section and the "Last updated" line.
  - Confirm that the current branch is `main` and that it tracks the deploy remote. Stage the changed files by name, leaving out untracked media such as the screen recording in the repo root. Commit and push to `main` so the normal CI deploy runs. Watch the run with `gh run watch`, and if it fails, fix and push a new commit.
  - After the deploy, verify that `https://nightdesk.09-09-09.com/api/health` returns status ok with `fixtureMode` false, and that `https://nightdesk.09-09-09.com/gallery#last-free-minute` shows the demo at 17:59 with USD 0 (with a Playwright check against the live URL, or the playwright-cli skill).
  - Final report:
    - files changed and the check results with counts
    - the screenshot paths
    - the environment actually verified and its demo link
    - the 15-second recording clicks: open `/gallery#last-free-minute` at Witching Hour with sound on, voiceover "Could I have one more minute?", press "At deadline" for the 18:00 stamp of USD 162, voiceover "Certainly. That will be $162.", then press "Before deadline" to rewind and show the ink lift
  - _Requirements: 11.2-11.6_

- [x] 8. Rework after the owner's review (2026-12-03): read-only clock struck by "Take this key", terms in their own area
  - Owner approved mock v2 ("Take this key accepts the terms", option B). See the amendment in `requirements.md` and "Rework 2026-12-03" in `design.md`.
  - `lastMinute` in `shared/last-free-minute/clock-model.ts` with Property 16 and a sample case; new copy in `copy.ts`.
  - FeeClock read-only (no buttons, no drag), struck by the `accepted` count; Ledger rows and the "Accepted" stamp; the darken and shake target `data-slot="offer-terms"`.
  - Room door: terms as `data-area="terms"` outside `RoomRates`; grid in `door.css` (right column without photographs, under the photographs with them, between keys and bar on a phone); "Taking this key accepts its cancellation terms." in the reserve bar; `onReserve` counts the press before the stay request.
  - Gallery: "Take this key (sample)" and its status line.
  - Tests: `fee-clock.test.tsx`, `last-free-minute-demo.test.tsx`, the property page test and `room-rates.test.tsx` rewritten for the new behaviour; `e2e/last-free-minute.spec.ts` rewritten (the stamp is watched in the browser while the stay request is held, so it is seen before the page turns), screenshots at desktop and 320 px.
  - README judge instructions updated. Commit, push and deploy wait for the owner.
  - _Requirements: amendment 2026-12-03_

## Notes

- Every task is required. There are no optional tasks.
- Task 2 is a hard stop: no Witching Hour scene work until the owner approves the mock.
- Task 7 commits, pushes and deploys because the owner asked for it in this plan. Push only to `main` after task 6 is green.
- Out of scope: a clock for stays already booked (the Deed page), a clock face at Lights On, saving the preview time across visits, a full-page clock scene, a canvas version, an ambient tick sound, a clock in the flat results list, any Worker or API change, and sending fee previews to the server.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2"] },
    { "id": 2, "tasks": ["3"] },
    { "id": 3, "tasks": ["4"] },
    { "id": 4, "tasks": ["5"] },
    { "id": 5, "tasks": ["6"] },
    { "id": 6, "tasks": ["7"] }
  ]
}
```
