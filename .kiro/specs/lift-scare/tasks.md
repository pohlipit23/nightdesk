# Implementation Plan: The Lift

## Overview

Three consolidated tasks replace the ferry crossing on `/confirmation/:stayId` with the lift and its scare, as designed in `design.md`. SPA only: no Worker, schema or route change. The implementation language is TypeScript with CSS. Tests live inside each task. A task is done only when its tests pass, `npm run typecheck` is clean and `npm run lint` (including `lint:tokens`) is clean. All tests run in fixture mode and never call the live partner API or Stripe.

Work in place on `main`. The working tree holds uncommitted owner work: do not revert, reformat or stage unrelated changes, and do not commit or push. Do not edit `src/theme/tokens.css`, `tokens.ts`, `fonts.css` or `fonts/`. Do not delete or weaken an existing test, apart from replacing the ferry tests this spec removes. No new words in the guest's reading path; the copy tests stay as they are.

## Tasks

- [x] 1. Pure timing, sound cues and the property tests
  - [x] 1.1 Create `src/features/confirmation/booking-wait.ts`
    - `needleFor`, `createScareLatch`, `ScarePhase`, `SCARE_PHASE_AT_MS` (jolt 0, dark 240, face 480, gate 1080, reveal 1260, done 1500), `SCARE_MS = 1500`, `scarePhaseAt`, `nextScareChangeAfter`, `SCARE_CUES`, `BRIGHTNESS_CHANGES_AT_MS = [0, 240, 480, 1080, 1260]`, `SCRAPE_FIRST_MS = 8000`, `SCRAPE_EVERY_MS = 30000`, `SCRAPE_MAX = 6`. No React, no I/O.
    - Add `liftCopy.dial` (`Paying`, `Booking`, `G`) to `src/features/confirmation/copy.ts`.
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 2.4, 3.2, 3.3, 5.1_
  - [x] 1.2 Write the property tests and the needle table in `src/features/confirmation/booking-wait.test.ts`
    - **Property 1: the scare fires at most once, only on a seen ride.** Tag `// Feature: lift-scare, Property 1: ...`, at least 200 runs, against an independent statement of the rule.
    - **Property 2: the scare timeline is safe** (monotone phases, done at and after 1500 ms, next change correct, at most three brightness changes in any one-second window). Tag `// Feature: lift-scare, Property 2: ...`, at least 200 runs; confirm by hand that adding a change at 700 ms fails it.
    - Exhaustive `needleFor` example over `STAY_STATES`. Seed any fast-check failure into a regression case.
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 3.1, 3.2, 3.3, 3.5, 5.1, 6.3_
  - [x] 1.3 Add the four synthesized cues
    - Add `roof-scrape`, `lift-jolt`, `scream` and `gate-rattle` to `SoundCue` in `src/sound/sound-state.ts` and to `CUES` in `src/sound/cues.ts`, built as described in the design from oscillators and generated noise, each released through `releaseWith`. Leave `coin-drop` and every other cue unchanged.
    - Extend `src/sound/cues.test.ts`: each new cue disconnects every node it creates, stays within its `durationSec`, and has no gain above 1.
    - _Requirements: 7.1, 7.5_

- [x] 2. The waiting scene, the scare and the ferry's removal
  - [x] 2.1 Build `BookingWaitScene` and `ConfirmedScare`
    - `src/features/confirmation/booking-wait-scene.tsx` (`data-part="lift"`, `data-stage`, `data-part="lift-needle"` with `data-needle`, `aria-hidden`, inline SVG) and `src/features/confirmation/confirmed-scare.tsx` (`data-part="lift-scare"`, `data-phase`, `aria-hidden`, no focusable child, phase timers through the `StayTimers` seam, cues at phase entry only, passive capture `keydown` and `pointerdown` listeners on `document` that end it without `preventDefault` or `stopPropagation`, full cleanup on end and unmount, StrictMode-safe).
    - `src/features/confirmation/lift.css`: tokens only; `transform` and `opacity` only, movement scaled by `--nd-motion-travel`; ambient animations on `--nd-ambient-state` and paused under `html[data-doc="hidden"]`; overlay fixed at `--nd-z-toast` with `pointer-events: none`; no colour lighter than `--nd-bone-dim` in the overlay; the stopped stage still and dark.
    - _Requirements: 1.6, 2.1, 2.2, 2.3, 2.6, 3.2, 3.3, 3.4, 4.4, 5.2, 5.3, 5.4, 5.5, 6.1_
  - [x] 2.2 Wire the page and remove the ferry
    - In `src/features/confirmation/index.tsx`: `Waiting` renders `BookingWaitScene` at `presentation === "full"` and keeps its `coin-drop` effect; `BookingFailed` renders the stopped scene at `full`; `ConfirmationStay` holds the latch, starts the scare only when the latch fires, the presentation is `full`, the document is visible and `deedFromStay(view)` is non-null, unmounts it on Lights On, and runs the `roof-scrape` schedule while the stay is waiting.
    - Delete `src/features/confirmation/ferry.tsx` and the ferry block in `confirmation.css`. Leave the payment page's "ferryman" copy.
    - _Requirements: 2.4, 2.5, 3.1, 3.5, 3.6, 3.7, 4.1, 4.2, 4.3, 4.5, 6.2, 6.3, 7.2, 7.3, 7.4, 8.1, 8.2, 9.1_
  - [x] 2.3 Component tests in `src/features/confirmation/index.test.tsx`
    - Replace the "ferry and the coin" block with the lift tests listed in the design's testing strategy: needle per state and the paying-to-booking move with one `coin-drop`; the scrape schedule under fake timers; the scare on confirmed at Witching Hour with the Deed, the code, focus and the live region present while it plays and cues in order; a key and a pointer press each end it at once with no later cue, and a click on "Start a new search" still navigates; no scare on a first-read confirmed, on `booking_failed`, with the document hidden, or after Lights On mid-scare; nothing at Lights On; the dark stopped lift on `booking_failed` with the notice unchanged.
    - Keep `canvas-guard.test.ts`, the `theme.test.ts` motion audit and `lint:tokens` passing without adding allowances.
    - _Requirements: 1.1 to 1.6, 2.4, 2.5, 3.1 to 3.7, 4.1 to 4.5, 5.5, 6.1 to 6.3, 7.2 to 7.4, 8.1, 8.2_

- [x] 3. End-to-end checks, docs and the final gate
  - [x] 3.1 End-to-end tests
    - Add `holdWaiting(page, reads = 1)` to `e2e/stay-support.ts` (rewrites the first confirmed stay reads to `booking` with `booking: null`, as `asPaymentNone` rewrites reads; the Worker is unchanged).
    - `e2e/payment-flow.spec.ts`: swap the ferry checks for the lift (Witching Hour: one `[data-part="lift"]`, `data-needle="booking"`, `aria-hidden`; Lights On: none); a test per level with `holdWaiting` that, while `[data-part="lift-scare"]` is present at Witching Hour, finds the Deed heading focused, the booking code in the DOM and the confirmed announcement in the live region, ends the scare with a key press, then runs axe; at Lights On no lift, no scare, no running animation. Drop the ferry checks from the Lights On motion test in favour of lift and scare counts of 0.
    - `e2e/stripe-payment.spec.ts`: in the happy path at both levels assert the Deed is reached and announced, the scare shows only at Witching Hour, and axe has zero serious or critical violations.
    - _Requirements: 4.1, 4.2, 4.3, 8.1, 9.6_
  - [x] 3.2 Steering and docs
    - `.kiro/steering/copy-voice.md`: cue rows for `roof-scrape` (still waiting for the hotel), `lift-jolt` (booking confirmed, the ride stops), `scream` (booking confirmed, the scare) and `gate-rattle` (the Deed is shown), and a terms row for the lift; `.kiro/steering/night-desk-design.md`: an "amended 2026-12-01, lift scare" note on the scenery bullets and the "at every level" accessibility bullet pointing to the scare rule in `product.md`; `docs/asset-licences.md`: the four cues as synthesized. Mark each edit with its amendment note.
    - Add a short "Lift scare" section to `.kiro/steering/status.md` and one line to `docs/kiro-log.md`.
    - Check the diff holds no key-shaped strings, `.dev.vars` content, private hostnames or real personal data.
    - _Requirements: 9.2, 9.3, 9.4_
  - [x] 3.3 Final gate
    - Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run test:e2e` for `e2e/payment-flow.spec.ts` and `e2e/stripe-payment.spec.ts`. Record unrelated pre-existing failures in `status.md` without fixing them; ask the owner if a question arises.
    - _Requirements: 9.5, 9.6_

- [x] 4. Make it fire, full screen, scarier (amended 2026-12-01, owner, after the preview; see design.md "Changed after the owner's preview")
  - [x] 4.1 The Pay press, the latch and the timeline
    - Add `src/lib/stay/pay-press.ts` (`recordPayPress`, `payPressedThisVisit`, `forgetPayPress`, `sessionStorage`, wrapped) with tests; the payment page records a press after the provider's start and before the hand-off.
    - `booking-wait.ts`: `scareLatchStart(rode)`, the new phase table (jolt 0, dark 300, face 600, gate 1700, reveal 2000, done 2400), `SCARE_MS = 2400`, `SCARE_CAP_MS = 2500`, `BRIGHTNESS_CHANGES_AT_MS = [0, 300, 600, 1700, 2000]`, `SCRAPE_FIRST_MS = 2000`. Update properties 1 and 2 (the `rode` case; the 2.5 s cap; a change added at 900 ms must fail the flash check).
    - `ConfirmationStay` reads the press once, starts the latch with it and forgets it on a final state.
    - _Requirements: 2.4, 3.1, 3.3, 3.5, 5.1_
  - [x] 4.2 The full-screen lift and the new scare
    - `BookingWaitScene` fills the viewport under the header with the walls, panels, dial, lamp, gate, hand, vignette and the Status_Plate (`liftCopy.plate`); the waiting notice's words stay in the DOM, visually hidden; the stopped lift is full screen under the Failed_Notice.
    - `ConfirmedScare` and `lift.css`: needle swing and jolt, black, the face rush with shake and tremble, lit eyes, bleeding sockets, the screaming mouth, cracks, blood, a hand on each side, the gate tearing open; above the page turn; tokens only.
    - Component tests in `src/features/confirmation/index.test.tsx`: a Pay press makes a first-read confirmed scare, no press does not, the press is forgotten after a final state, the timings move to the new table.
    - _Requirements: 1.6, 2.1, 2.6, 2.7, 3.2, 4.1 to 4.5, 5.2 to 5.5, 6.1_
  - [x] 4.3 End to end, docs and the gate
    - Remove `holdWaiting`; the happy paths in `payment-flow.spec.ts` and `stripe-payment.spec.ts` run with no faked read and see the scare at Witching Hour; add a no-press confirmation without a scare, and a full-screen waiting check with the header controls reachable.
    - Cap to 2.5 s in `night-desk-design.md` (Scenery and fright levels amendments) and `product.md` if it states one; `status.md` and `docs/kiro-log.md`.
    - Screenshots of the waiting lift and the face at 1280 by 720 and a phone width under `.agents/tasks/lift-scare-fullpage/`.
    - Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run test:e2e` for the two payment specs.
    - _Requirements: 9.4 to 9.7_

## Notes

- The two property tests are kept as hackathon evidence, each with its `// Feature: lift-scare, Property N` tag.
- The manual check of the scare and sound on a real Safari and phone is an owner step, not a gate.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.3"] },
    { "id": 1, "tasks": ["1.2", "2.1"] },
    { "id": 2, "tasks": ["2.2"] },
    { "id": 3, "tasks": ["2.3", "3.1"] },
    { "id": 4, "tasks": ["3.2"] },
    { "id": 5, "tasks": ["3.3"] }
  ]
}
```
