# Design Document

## Overview

The ferry crossing on `/confirmation/:stayId` is replaced by the lift. At Witching Hour a waiting stay (`paying`, `booking`) shows a cage lift car (amended 2026-12-01, owner: full screen, see "Changed after the owner's preview") with a brass floor needle that stands at the stay's real state. When a read turns the stay `confirmed`, the page renders the Deed at once (focused and announced as today) and, on top of it, a wordless `aria-hidden` overlay plays the scare for at most 1.5 s (amended 2026-12-01, owner: 2.5 s): jolt, black, a face slamming against the gate with a scream, the gate rattling open. A refused booking shows the lift stopped between floors, dark and still, beside the existing Failed_Notice. At Lights On none of it renders.

The work stays inside `src/features/confirmation/` and `src/sound/`, plus the e2e specs, steering and docs. No Worker, schema, route or state machine change.

Technology stack (locked): React 19 and TypeScript, CSS with `--nd-` tokens only, inline SVG for the drawings, CSS transitions and keyframes on `transform` and `opacity`, timers through the existing `StayTimers` seam, Web Audio cues synthesized in `src/sound/cues.ts`. Tests: Vitest with Testing Library in jsdom, fast-check for the two properties, Playwright with axe. No canvas, no `requestAnimationFrame`, no new dependency, no audio file.

## Architecture

```mermaid
graph TD
  US[useStay: view.state] --> CS[ConfirmationStay]
  CS -->|state per read| L[createScareLatch - pure]
  L -->|fires once: waiting then confirmed| SC[ConfirmedScare overlay]
  CS --> CO[ConfirmationOf]
  CO -->|paying / booking| W[Waiting + BookingWaitScene stage]
  CO -->|confirmed| D[DeedScene: focus + live region]
  CO -->|booking_failed| F[BookingFailed + BookingWaitScene stopped]
  SC -->|phase timers| T[booking-wait.ts: scarePhaseAt, nextScareChangeAfter]
  SC --> S[useSound.play: lift-jolt, scream, gate-rattle]
  W --> S2[useSound.play: coin-drop once]
  CS --> S3[useSound.play: roof-scrape on schedule]
```

### Key decisions

**Two components, one pure module.** The waiting scene and the scare are separate because they live at different levels of the tree. The waiting scene sits inside the Waiting_Notice (as the ferry did) and unmounts when the stay leaves `paying` or `booking`. The scare must outlive that unmount and sit over the Deed, so it is rendered by `ConfirmationStay`, beside the live region and the body. The rejected alternative, one component that stays mounted across all states and swaps its own content, would have to own the notice layout of three states and break the existing one-component-per-state structure of `ConfirmationOf`.

**Trigger only on a seen transition.** `ConfirmationStay` feeds every state it gets from `useStay` into a latch (`createScareLatch`). The latch fires once, on the first `confirmed` that directly follows a `paying` or `booking` seen in the same mount. A stay confirmed on the first read (a reload, a shared link, coming back to the tab after the stay settled) gets no scare. The scare also needs `presentation === "full"` and `document.visibilityState === "visible"` at the moment the latch fires; otherwise it is skipped, never deferred. This keeps the scare tied to the data (the ride ends when the booking lands) and stops it appearing unprompted.

**The Deed is never held back.** The latch fires during the same render that turns `ConfirmationOf` into the Deed. The scare is an extra element over it, so the Deed's focus effect, the live region's announcement and every request run exactly as today. The overlay has `pointer-events: none`, no focusable child and `aria-hidden="true"`.

**Ending on any press without swallowing it.** The page turn's rule ("it never swallows a press") applies here too. The overlay does not catch clicks. `ConfirmedScare` adds `keydown` and `pointerdown` listeners on `document` in the capture phase, `passive`, which end the scare and never call `preventDefault` or `stopPropagation`. So Tab moves focus, Enter follows a link, and a click lands on whatever is under it. The rejected alternative, an overlay that eats the first click, would make the first press do nothing, which the owner's rule ("any click or key ends it at once"; the page underneath is usable) does not want.

**Phases driven by timers, drawn by CSS.** The overlay's timeline is a pure table in `booking-wait.ts`, in the style of `src/components/blood/page-turn-timing.ts`. The component sets `data-phase` on the overlay root and schedules the next change with `timers.set`. CSS transitions on each phase use token durations only, so the motion audit in `src/theme/theme.test.ts` passes and Lights On would collapse them (it never renders the overlay anyway). Driving phases from JS, rather than one CSS keyframe with delays, gives the tests direct control through the fake timers and lets an early end cancel the cues that have not played.

| Phase | Starts at | What changes | Cue at entry |
|---|---|---|---|
| `jolt` | 0 ms | The car layer shakes: `translate` by `calc(var(--nd-space-2) * var(--nd-motion-travel))`, `--nd-dur-1` steps, two shakes. The needle stands at G. | `lift-jolt` |
| `dark` | 240 ms | A `--nd-ground` layer goes to opacity 1 over `--nd-dur-1`. | none |
| `face` | 480 ms | The face layer goes from opacity 0 and `scale(1.25)` to opacity 1 and `scale(1)` over `--nd-dur-1`, pressed behind the gate bars. | `scream` |
| `gate` | 1080 ms | The face goes to opacity 0 over `--nd-dur-1`; the two gate leaves slide apart by `translateX(calc(±50% * var(--nd-motion-travel)))` over `--nd-dur-2`. | `gate-rattle` |
| `reveal` | 1260 ms | The black layer and the gate go to opacity 0 over `--nd-dur-2`, showing the Deed. | none |
| `done` | 1500 ms | The overlay unmounts. | none |

`SCARE_MS = 1500` is the hard cap. The full-screen brightness changes are at 0 (the dark car covers the page; added while building, because the overlay's ground background covers a parchment notice), 240 (down), 480 (up, face), 1080 (down) and 1260 (up, page). The widest one-second window holds three of them, which is under three flashes (a flash is a pair of opposing changes), so WCAG 2.3.1 holds. The face is the only light thing in the overlay and is drawn in `--nd-bone-dim` with `--nd-ground`, `--nd-blood`, `--nd-blood-wet` and `--nd-blood-dry` marks on `--nd-ground` (`--nd-raw` was dropped while building, being lighter than `--nd-bone-dim`); nothing in the overlay uses `--nd-bone`, `--nd-parchment`, `--nd-lamp-core` or white. The revealed Deed is parchment, but that is the page returning once, not a flash.

**The waiting scene.** `BookingWaitScene` takes `stage: "paying" | "booking" | "stopped"` and draws, in one inline SVG plus a few layered elements: the dial with three marks (Paying, Booking, G) and a needle whose angle is set in `lift.css` by one rule per `data-needle` value (`rotate(...deg)`; angles are not token values and `lint:tokens` already accepts them, as in `thumb-press.css`), with a `transform` transition of `--nd-dur-walk` so the needle swings when the state moves, the gate bars, a car light, a roof shadow that moves across, and a hand whose fingers curl through the bars. Motion, all ambient, all `animation-play-state: var(--nd-ambient-state)`, all paused under `html[data-doc="hidden"]`:

- Flicker: the light layer's opacity cycle over `var(--nd-dur-ambient)` (6 s) with two short dips at least 2 s apart, so never more than one dip per second.
- Roof scrape: a shadow translating across the car roof over `calc(var(--nd-dur-ambient) * 2)`, travel scaled by `--nd-motion-travel`.
- Fingers: opacity and a small transform, visible for about a sixth of a `calc(var(--nd-dur-ambient) * 3)` cycle, then gone, so it reads as "between floors" and does not wear out over a long wait.

The scene sits after the two notes in the Waiting_Notice (where the ferry was), in normal flow, so it never covers text. Its height is bounded by `--nd-space-8` multiples and it shrinks to the notice width at 320 px. At `stopped` the scene has `data-stage="stopped"`, the needle sits halfway between Booking and G, the light layer is at a low fixed opacity, and no animation applies.

The dial words (Paying, Booking, G) are drawn as SVG text inside the `aria-hidden` scene. They are the costume's echo of the state; the plain twin is the notice heading ("Confirming your payment", "Confirming your booking", "Booking not confirmed"). They are not new copy in the guest's reading path, so no copy test changes. They are taken from a constant in `copy.ts` (`liftCopy.dial`) so the words live in one place.

**Scrape cue schedule.** `Waiting` keeps the `coin-drop` effect as is. A second effect plays `roof-scrape` at `SCRAPE_FIRST_MS = 8000` after the Waiting_Notice mounts, then every `SCRAPE_EVERY_MS = 30000`, at most `SCRAPE_MAX = 6` times per page visit. The schedule runs in `ConfirmationStay`, not in `Waiting`, so a move from `paying` to `booking` (or the `Confirmed` fallback that renders `Waiting`) never restarts it: an effect starts it when `view.state` is first `paying` or `booking`, and stops it when the state leaves both, on unmount, or when `presentation` becomes `plain`. The timers come from `deps.timers` (the `StayTimers` seam `useStay` already takes), defaulting to `setTimeout`. The schedule only runs at `presentation === "full"`; `play` is already silent when sound is off, muted or hidden.

**Sound cues.** Four `CueDefinition`s in `src/sound/cues.ts`, added to the `SoundCue` union in `sound-state.ts` and to `CUES`:

- `roof-scrape` (1.4 s, not 1.6 s as first written: `engine.test.ts` caps every cue at 1.5 s): low-passed noise with a stepped gain envelope and a slow band sweep from 600 Hz to 300 Hz, quieter than `pen-scratch`.
- `lift-jolt` (0.5 s): the existing `thud` at full level plus a second at `0.5` level 0.12 s later, and a short metallic ring (two sines at 220 Hz and 331 Hz, fast fade).
- `scream` (1.0 s): two sawtooth oscillators detuned by 12 cents, frequency from 700 Hz up to 1300 Hz in 0.08 s then down to 600 Hz by 0.9 s, a waver of 40 Hz either side about seven times a second drawn as frequency automation (built that way instead of a 7 Hz sine through a gain of 40, so no gain node in a cue goes above 1), through two band-pass formants (900 Hz and 2400 Hz, Q 4), plus band-passed noise; attack 0.02 s to peak 0.8, fade to `SILENCE` by 0.95 s.
- `gate-rattle` (0.8 s): six short band-passed noise ticks at 2.2 kHz, 0.1 s apart with falling level, over a sine slide from 180 Hz to 120 Hz.

Every cue routes through the existing cue bus under `MASTER_CAP`, and every node is released by `releaseWith`. Early end: `ConfirmedScare` dispatches cues only at phase entry, so clearing its timer on end means no later cue plays. A cue already playing (the scream, under a second) is not cut, because the engine has no per-cue stop and adding one is out of scope.

**Brand lamp during the scare.** `ConfirmationStay` renders the overlay only while `presentation === "full"`, so switching to Lights On unmounts it and its cleanup clears the timer and the listeners. The brand lamp press is itself a pointer or key event, which already ends the scare.

### Changed while building (2026-12-01)

- The lift's timers (the scare's phases and the scrape schedule) come from a separate seam, `ConfirmationDeps.sceneTimers`, defaulting to `setTimeout`, not from `deps.timers`. Sharing the stay's timers would leave scare timers pending where an existing test checks that polling stopped on a terminal state (`timers.pending()` is 0), and tests can now move the scare without moving the reads.
- The dial is its own component, `src/features/confirmation/lift-dial.tsx` (`FloorDial`), because the waiting scene and the scare both draw it (the scare's needle stands at G) and the repo keeps one component per file.
- The latch is a pure step, `stepScareLatch(latch, state)`, with `createScareLatch` built on it for the property test. `ConfirmationStay` (through a `useScare` hook in `index.tsx`) keeps the latch in React state and steps it during render when the shown state changes, so the scare starts in the same render as the Deed and StrictMode's double render cannot fire it twice.
- The scare waits while `document.visibilityState` is `hidden` and plays on the next `visibilitychange` to visible (amended 2026-12-01, owner: always shown, however long the booking took).

### Changed after the owner's preview (amended 2026-12-01, owner)

The first build never fired in practice: the fixture Worker books before the confirmation page's first read, so the latch only ever saw `confirmed`, and the e2e tests passed only because `holdWaiting` faked a waiting read. The owner approved these changes after a mock. Where this section and the text above differ, this section wins.

**A Pay press counts as the ride.** The payment page records a Pay_Press for the stay in `sessionStorage` (`src/lib/stay/pay-press.ts`: `recordPayPress(stayId)`, `payPressedThisVisit(stayId)`, `forgetPayPress(stayId)`, key `nd-pay-press:<stayId>`, value `1`) after the provider's start comes back and before it hands the guest on. `sessionStorage` belongs to the tab and survives the round trip to `https://checkout.stripe.com`, so one rule covers `test-balance` (an in-app route) and `stripe-test` (the return to `/confirmation/:id?payment=return`); a link opened in a new tab or later has no record. Router state was rejected because it does not survive the hosted page, and a query flag was rejected because it would put a ride marker in a shareable URL. Only the stay id is stored (no guest data), and every storage call is wrapped, so a browser that refuses storage simply gets no scare. `ConfirmationStay` reads the record once at mount (`useState`), feeds it to the latch start (`scareLatchStart(rode)`), and forgets it once the stay shows `confirmed` or `booking_failed`, so a reload after that does not scare again. The latch rule becomes: `fire` once, for the first `confirmed` whose previous state was `paying` or `booking`, or any first `confirmed` when `rode` is true.

**Full-screen waiting scene.** At Witching Hour `BookingWaitScene` is `position: fixed; inset: 0` at `--nd-z-scenery` inside the stay scene's stacking context (`isolation: isolate` in `stay.css`), so it fills the viewport while the header (`--nd-z-bar`, in the root context) stays over its top as the existing dark strip, focusable and operable. The waiting notice gets `data-lift` and loses its parchment box; its heading and notes are visually hidden (still in the DOM, so the heading still takes focus and the live region is unchanged). The scene draws: the car's wood walls (`--nd-wood-grain`) with raised panels (`--nd-shadow-panel`), the floor dial with its needle at the top below the header, a bare lamp with a glow that flickers from the first second, the roof shadow crossing within about 2 s, a bloody hand gripping the gate from about 2 s with blood running down the bar, the gate's bars and lattice across the whole screen, a vignette, and the Status_Plate low on the car: a small brass plate with `liftCopy.plate[stage]` in ink. The plate is `aria-hidden` because the notice's words say the same for assistive technology. At `stopped` the scene is dark and still, the needle between floors, and the Failed_Notice sits over it (`position: relative` at `--nd-z-content`), unchanged.

**The scare, longer and scarier.** The cap rises to 2.5 s.

| Phase | Starts at | What changes | Cue at entry |
|---|---|---|---|
| `jolt` | 0 ms | The car (walls, dial, gate) covers the page; the needle swings from Booking to G over `--nd-dur-2`; the car shakes twice over `--nd-dur-1`. | `lift-jolt` |
| `dark` | 300 ms | A `--nd-ground` layer goes to opacity 1 over `--nd-dur-1`. No new cue. | none |
| `face` | 600 ms | The face rushes from `scale(0.12)` to an overshoot of `scale(1.25)` and settles near `scale(1.1)` over `--nd-dur-3`, filling the screen behind the bars; the stage shakes; the face trembles until the gate opens. A hand grips the bars at each side. | `scream` |
| `gate` | 1700 ms | The gate leaves tear open sideways (`translateX(±100% × travel)` over `--nd-dur-3`), taking the hands; the face and the black go with them over `--nd-dur-2`, showing the Deed. | `gate-rattle` |
| `reveal` | 2000 ms | What is left of the overlay fades over `--nd-dur-2`. | none |
| `done` | 2400 ms | The overlay unmounts. | none |

`SCARE_MS = 2400`, `SCARE_CAP_MS = 2500`. The full-screen brightness changes are at 0, 300, 600, 1700 and 2000 ms (`BRIGHTNESS_CHANGES_AT_MS`); the widest one-second window holds three, so WCAG 2.3.1 holds and Property 2 keeps checking it. The face is drawn in `--nd-bone-dim` shaded to `--nd-shade`, with sockets in `--nd-ground`, eyes in `--nd-blood-wet` lit by a soft `--nd-lamp-dying` glow (steady, never flashing), blood in `--nd-blood`, `--nd-blood-wet` and `--nd-blood-dry`, cracks in `--nd-blood-dry` and `--nd-ground`, and teeth in `--nd-bone-dim`. The overlay sits at `calc(var(--nd-z-toast) + 1)`, over the hands-on-glass page turn that plays on a `test-balance` Pay, and over the header (it lets every pointer through). The face is an inline SVG sized to the larger side of the viewport (`100vmax`), so at full scale it fills the screen on any shape; no canvas, no `requestAnimationFrame`.

Scrape cue: `SCRAPE_FIRST_MS = 2000` (was 8000), then every 30 s, at most six.

Tests: `holdWaiting` is removed from `e2e/stay-support.ts`; the happy paths in `payment-flow.spec.ts` and `stripe-payment.spec.ts` press Pay and let the Worker confirm as it does, and the scare plays at Witching Hour. A new e2e test opens the confirmation of a stay booked without a Pay press in the page (booked through `page.request`) and checks no scare. Another checks the waiting lift fills the viewport and the brand lamp and Sound stay visible and focusable over it. Unit tests cover the Pay_Press record (set by Pay, read once, forgotten on a final state) and the latch with `rode`.

## Components and Interfaces

New files:

- `src/features/confirmation/booking-wait.ts` (pure, no React):
  - `type NeedleStop = "paying" | "booking" | "ground" | "between"`.
  - `needleFor(state: StayState): NeedleStop | null`: `paying` to `paying`, `booking` to `booking`, `confirmed` to `ground`, `booking_failed` to `between`, every other state `null`.
  - `createScareLatch(): { observe(state: StayState): boolean }`: returns `true` once, for a `confirmed` observed when the previous observed state was `paying` or `booking`; `false` for everything else, forever after the first `true`.
  - `type ScarePhase = "jolt" | "dark" | "face" | "gate" | "reveal" | "done"`, `SCARE_PHASE_AT_MS` (the table above), `SCARE_MS = 1500`, `scarePhaseAt(ms)`, `nextScareChangeAfter(ms): number | null`, `SCARE_CUES: Partial<Record<ScarePhase, SoundCue>>`, `BRIGHTNESS_CHANGES_AT_MS = [0, 240, 480, 1080, 1260]`.
  - `SCRAPE_FIRST_MS`, `SCRAPE_EVERY_MS`, `SCRAPE_MAX`.
- `src/features/confirmation/booking-wait-scene.tsx`: `BookingWaitScene({ stage })`, root `<div data-part="lift" data-stage={stage} aria-hidden="true">` with `data-part="lift-needle"` carrying `data-needle` from `needleFor`.
- `src/features/confirmation/confirmed-scare.tsx`: `ConfirmedScare({ timers, onEnd })`, root `<div data-part="lift-scare" data-phase={phase} aria-hidden="true">`. On mount: phase `jolt`, play its cue, schedule the next change, add the two document listeners. On `done` or a press: set phase `done`, clear the timer, remove the listeners, call `onEnd`. A `played` ref keeps StrictMode's double effect from playing a cue twice.
- `src/features/confirmation/lift.css`: the scene and the overlay. The overlay is `position: fixed; inset: 0; z-index: var(--nd-z-toast); pointer-events: none`.

Changed files:

- `src/features/confirmation/index.tsx`: drop the `Ferry` import; `Waiting` renders `BookingWaitScene` at `full` and runs the scrape schedule; `BookingFailed` renders `BookingWaitScene stage="stopped"` at `full`; `ConfirmationStay` holds the latch (`useState(createScareLatch)`), observes `view.state` in an effect when `status === "confirmation"`, and keeps `scaring` state that renders `ConfirmedScare` while `presentation === "full"`. It also runs the scrape schedule (above). `ConfirmationDeps` already carries `timers` through `UseStayDeps`; both default to `setTimeout` and `clearTimeout` when absent.
- `src/features/confirmation/copy.ts`: `liftCopy.dial = { paying: "Paying", booking: "Booking", ground: "G" }`.
- `src/features/confirmation/confirmation.css`: remove the ferry block (lines 102 to 147 today).
- `src/features/confirmation/ferry.tsx`: deleted.
- `src/sound/sound-state.ts`, `src/sound/cues.ts`, `src/sound/cues.test.ts`.
- `e2e/payment-flow.spec.ts`, `e2e/stripe-payment.spec.ts`, `e2e/stay-support.ts` (one helper).
- Steering and docs: `.kiro/steering/copy-voice.md` (cue table rows, a terms row "The lift: the wait for confirmation, Witching Hour only"), `.kiro/steering/night-desk-design.md` (an "amended 2026-12-01, lift scare" note on the scenery bullets "never jumps at the guest" and "no faces", and on the "at every level" accessibility bullet, pointing to the scare rule in `product.md`: a scare may cover the page for at most 1.5 s at Witching Hour, at most three flashes per second), `docs/asset-licences.md`, `.kiro/steering/status.md`, `docs/kiro-log.md`.

## Data Models

No new data. The only input is `StayView.state` from `shared/schemas/stay.ts`, already validated by `useStay` through the shared schema. The needle position, the latch and the phases are derived values held in React state and refs; nothing is stored or sent.

## Correctness Properties

### Property 1: the scare fires at most once, and only on a seen ride

For any sequence of observed stay states, `createScareLatch().observe` returns `true` at most once, and the one `true` is for a `confirmed` whose previous observed state is `paying` or `booking`. A sequence that starts with `confirmed`, or never has `paying` or `booking` directly before `confirmed`, gives no `true`. Tested against an independent statement of the rule. Tag `// Feature: lift-scare, Property 1: the scare fires at most once, only on a seen ride`, at least 200 runs, in `booking-wait.test.ts`.

**Validates: Requirements 3.1, 3.5, 6.3**

(amended 2026-12-01, owner) With `scareLatchStart(true)` (a Pay_Press this visit), the one `true` may also be the first `confirmed` of the sequence, whatever came before it; it is still at most once.

### Property 2: the scare timeline is safe

For any `ms` from 0 to 3000 (amended 2026-12-01, owner; was 2000): `scarePhaseAt` never goes backward as `ms` grows, is `done` at and after `SCARE_MS`, and `SCARE_MS <= SCARE_CAP_MS = 2500` (was 1500); `nextScareChangeAfter(ms)` is the next entry of `SCARE_PHASE_AT_MS` or `null` after `done`; and every one-second window `[t, t + 1000)` contains at most three entries of `BRIGHTNESS_CHANGES_AT_MS`. Tag `// Feature: lift-scare, Property 2: the scare timeline is safe`, at least 200 runs. A mutation that adds a brightness change at 700 ms must fail it (amended 2026-12-01, owner: at 900 ms for the new timeline, which puts four changes in the first second).

**Validates: Requirements 3.2, 3.3, 5.1**

`needleFor` is checked by an exhaustive example over `STAY_STATES` rather than a property, because the input space is a short list.

## Error Handling

There are no requests or external inputs in this work, so the failures are local:

| Condition | Behaviour | Logged |
|---|---|---|
| A read fails while waiting (rate limit, lost session, other) | Unchanged: `useStay` keeps the page and retries; the scene keeps its stage; the latch is not fed an error. | No (as today) |
| `confirmed` arrives with no deed (`deedFromStay` null) | Unchanged: `Confirmed` renders `Waiting`. The latch still fires on `confirmed`, but `ConfirmationStay` only starts the scare when `deedFromStay(view)` is non-null, so no scare plays over a waiting page. | No |
| Document hidden when the latch fires | Deed shown at once; the scare is armed and plays when the document is visible again (amended 2026-12-01, owner). | No |
| Sound unavailable, locked, muted or Lights On | `play` is already a no-op in the engine; the scene and scare still draw at Witching Hour. | No |
| Component unmounts mid-scare (route change, lamp to Lights On) | Effect cleanup clears the phase timer and removes both document listeners; no later cue plays. | No |
| StrictMode double effects | The latch is created once per mount by `useState`; `ConfirmedScare` guards its first cue with a ref. | No |

Nothing in this work can fail the booking: the overlay never touches the stay, the requests or focus.

## Testing Strategy

Unit and property tests (Vitest, Node or jsdom):

- `src/features/confirmation/booking-wait.test.ts`: properties 1 and 2, the `needleFor` table over `STAY_STATES`, and the scrape constants (first, every, max).
- `src/features/confirmation/index.test.tsx`: replace the "ferry and the coin" block with "the lift while the desk waits", using `openLive`, `poll`, `lampTo` and the `playCue` mock already there:
  - needle per state: `paying` gives `data-needle="paying"`, `booking` gives `booking`, the move from paying to booking moves the needle and plays `coin-drop` once; the scene is `aria-hidden`.
  - scrape schedule: no `roof-scrape` before 8 s, one at 8 s, one more at 38 s, never more than six (advance the fake timers).
  - the scare on confirmed at Witching Hour: after `booking` then `confirmed`, the overlay is present with `data-phase="jolt"` and `aria-hidden`, the Deed and the booking code are in the DOM, the Deed heading has focus and the live region says the confirmed announcement, all while the overlay is present; cues `lift-jolt`, `scream`, `gate-rattle` in order as the timers advance; the overlay is gone at 1500 ms.
  - any key or click ends it: a `keydown` and, in a second case, a `pointerdown` on the document remove the overlay at once, no later cue plays, and a click on "Start a new search" during the scare still navigates.
  - no scare for a stay confirmed on the first read, for `booking` then `booking_failed`, with `document.visibilityState` stubbed to `hidden`, and after `lampTo("lights-on")` mid-scare (overlay removed).
  - nothing at Lights On: no `[data-part="lift"]`, no `[data-part="lift-scare"]`, no lift cue for waiting, confirmed and refused stays.
  - `booking_failed` dark lift: `data-stage="stopped"`, `data-needle="between"`, the Failed_Notice text and link unchanged.
- `src/sound/cues.test.ts`: for each new cue, every node it creates is disconnected when its sources end, it stays within its `durationSec`, and its peak gain is no higher than 1 (the bus applies the cap).
- Existing guards keep running unchanged: `canvas-guard.test.ts` (no canvas or animation frames), the motion audit in `theme.test.ts` (tokens, transform and opacity only, `--nd-ambient-state`), and `lint:tokens`.

End to end (Playwright, fixture mode, both levels, axe):

- `e2e/stay-support.ts`: add `holdWaiting(page, reads = 1)`, which, like `asPaymentNone`, uses `page.route` on the stay read and rewrites the first `reads` answers that say `confirmed` into `booking` with `booking: null`, so the page sees the ride and then the real confirmation on the next poll. The Worker is unchanged.
- `e2e/payment-flow.spec.ts`: replace the ferry assertions on the waiting page with `[data-part="lift"]` (count 1 at Witching Hour with `data-needle="booking"` and `aria-hidden`, 0 at Lights On). Add a test per level with `holdWaiting`: at Witching Hour, `[data-part="lift-scare"]` appears, and while it is present the Deed heading is focused, the booking code is in the DOM and the live region has the confirmed announcement; a key press removes the overlay at once; axe on the Deed after the scare. At Lights On, no lift, no scare and no running animation. The Lights On motion test drops its ferry checks and checks `[data-part="lift"]` and `[data-part="lift-scare"]` have count 0.
- `e2e/stripe-payment.spec.ts`: in the happy path at both levels, the return check answers `booking` and the poll gives `confirmed`; assert the Deed is reached and announced, the scare appears only at Witching Hour, and axe stays at zero serious or critical.

Manual (owner, not a gate): the scare and sound on a real Safari and phone, and whether the scream level suits the demo video.

## Open for owner

- The scare is skipped when the tab is hidden at the moment of confirmation, and never plays on a reload of a confirmed stay. If the owner wants it on return to the tab, that would be a cover appearing on a visibility change, which the scare rule's "page underneath is already loaded" allows but "unprompted" arguably does not.
- A scream already playing is not cut when the guest presses a key; it lasts under a second.
