# Design Document

## Overview

"The Last Free Minute" adds a read-only **Fee_Clock** beside the selected key's Curse_Clause on the room door (`/hotel/:id`) and in a fixed demo at `/gallery#last-free-minute`. Winding the clock moves a **Preview_Time** over the offer that is already loaded in the browser and shows what cancelling would cost at that instant. Nothing is fetched, no stay is touched, and the booking flow is unchanged.

The feature is two parts:

1. A pure module in `shared/last-free-minute/` that answers, for one offer and one instant, "what is the cancellation fee here, and is it certain?" (the **Fee_Calculator**), plus the derivations the clock needs: the **Covered_Span**, the **Fee_Changes**, the **Snap_Points** and the **starting Preview_Time**. It reuses `shared/partner-time.ts` for all timestamp reading, `freeWindowEnd`/`freeWindowStatus`/`windowFaultNote` from `shared/cancellation-timeline.ts` for the free window and its faults, and the fee-cap rule and `formatMoney` from `shared/money.ts`. It never reads the output of `toTimeline`.
2. A presentation component in `src/components/fee-clock/` (the **FeeClock**) that holds the Preview_Time, draws the brass clock, ledger and controls at Witching Hour and the plain controls at Lights On, and renders the Fee_Readout. One production component serves both the room door and the gallery; only the current time it reads differs (real time on the door, the fixed **Sample_Clock** in the gallery).

Boundaries kept (from `structure.md`): pure logic lives in `shared/` so the Worker could use it too; the component lives in `src/components/` so the property feature and the gallery both import it; `src/` never imports from `worker/`. No new dependency is added (Dec 2 freeze). All colour, spacing, radius and duration come from tokens; the clock is SVG and CSS, with no canvas (canvas is allowed only in `src/components/blood/`).

### Rework 2026-12-03 (owner): read-only clock, terms in their own area

This section wins over the rest of the document where they differ (requirements, "Amendment 2026-12-03").

- **Pure core.** Unchanged, plus `lastMinute(model)` in `clock-model.ts`: `{ lastAt, strikeAt }`, where `strikeAt` is the first Fee_Change after now and `lastAt` is `clamp(max(now, strikeAt - 60 s))`; `null` when no change is ahead (Property 16). The control helpers (`beforeDeadline`, `atDeadline`, `stepTarget`, `settleDrag`) and their properties stay as tested pure functions; the component no longer calls them.
- **FeeClock.** Props `offer`, `nowMs`, `checkInMs`, `headingLevel`, `accepted` (the count of "Take this key" presses) and `scrollOnHash`. It renders a `dl`: "Last free minute" (or "Last minute before the fee rises") with `lastAt`, and "Fee to cancel from <strikeAt>" with `feeDisplay(feeAt(offer, strikeAt))`; with no change ahead, "Fee to cancel" and the current fee plus "The fee does not change before check-in." It has no focusable element. At Witching Hour the `aria-hidden` ClockFace (no pointer handlers) stands at `lastAt`, and the Ledger shows "Until <strikeAt>" and "From <strikeAt>" with their fees.
- **The strike.** The count `accepted` is held as render state: the value the clock mounts with is never struck; a higher value at Witching Hour sets `struck`, which moves the hands to `strikeAt` and stamps "Accepted" into the Ledger. An effect keyed on `struck` plays `ledger-stamp` once and sets `data-fee-stamp` on the closest `[data-slot="offer-terms"]` (the clock itself in the gallery) for one second, at most once a second. Refreshed terms reset `struck`. At Lights On a press changes nothing in the clock.
- **Room door.** `index.tsx` keeps `accepted` in state and adds one at the top of `onReserve`, before the stay request, so nothing waits for the strike. The terms (`CurseClause`, `FeeClock`, `ClosetBreakdown`) render as `<section data-area="terms" data-slot="offer-terms">`, a child of the door panel after `RoomRates` and before the foot (so the tab order is keys, terms, reserve bar); `RoomRates` loses its `terms` prop. `ReserveBar` adds "Taking this key accepts its cancellation terms." under the plain line.
- **Grid (`door.css`).** Phone: areas `view / offers / terms / foot`. At 768 px and up with photographs: `"view offers" "terms offers" "terms foot"`, rows `auto minmax(0, 1fr) auto`, and the photographs are not sticky while terms are shown. Without photographs: `"offers terms" "foot terms"`, columns `1fr 1.1fr`, and the terms are sticky in a window at least 40rem tall.
- **Gallery.** `LastFreeMinuteDemo` holds its own count and a primary "Take this key (sample)" button, and a `role="status"` line that says "A sample. Nothing was booked." after a press.

### Confirming the assumptions the requirements flagged

- **Room page preview never before now (R3.4).** Confirmed and adopted. The clock clamps the Preview_Time to `[now, spanEnd]`. On the room door `now` is the injected real clock (`clock.now()`, the same clock the page already uses); in the gallery `now` is the Sample_Clock (`2026-12-08T17:59:00Z`). The lower clamp is the reason the starting preview can be the current time itself when the next change's "minute before" is already in the past.
- **Shake ≤ 1 second (R7.5).** Confirmed. The darken-and-shake uses `--nd-dur-2` (240 ms at Witching Hour, 120 ms at Lights On) for the shake and `--nd-dur-3` (≤ 480 ms) for the darken, both well under one second, and the panel returns to rest. Rapid presses could otherwise darken the panel several times a second, so the darken is rate-limited: a Stamp within 1 s of the previous darken still updates the Ledger and the readout but does not darken or shake again. That keeps at most one darken per second, inside WCAG 2.3.1 (three flashes per second) (R7.9).
- **24 × 24 px targets (R4.8).** Adjusted with a note. The design language sets a 44 × 44 px minimum for touch targets, with the brand lamp as the only 24 px exception. R4.8 only requires 24 × 24 px at a 320 px viewport so a phone user needs no drag. We honour the design language: every FeeClock control is laid out at the 44 × 44 px target on all widths where it fits, and **24 × 24 px is treated as the hard floor** that the test asserts, never the goal. At 320 px the stepper arrows and the two deadline buttons stay ≥ 44 px tall; only if a row cannot fit four 44 px controls does an arrow shrink toward the 24 px floor. This keeps us inside both the requirement and the house rule.

## Architecture

```
shared/
  last-free-minute/
    fee-at-time.ts        Fee_Calculator: feeAt(offer, instantMs) -> FeeAnswer. Pure.
    fee-at-time.test.ts   Unit + property tests (boundaries, offsets, conflicts, gaps, cap, rounds-to-zero).
    clock-model.ts        coveredSpan, feeChanges, snapPoints, startingPreview, nearestSnap,
                          crossing(from,to), feeDisplay(answer). Pure, over (offer, nowMs, checkInMs?).
    clock-model.test.ts   Property tests (span clamp, snap within span, rewind, nearest snap, crossing).
    sample.ts             SAMPLE_OFFER (normalized nd-offer-1) + SAMPLE_NOW_MS, shared by demo + tests.

src/
  components/
    fee-clock/
      fee-clock.tsx       FeeClock: owns Preview_Time, renders readout + controls + (Witching Hour) clock face & ledger.
      fee-clock.css       Tokens only. Clock face, hand, ledger, darken/shake. data-fright branch in one place.
      clock-face.tsx      aria-hidden SVG brass face + minute hand (scenery around the controls).
      ledger.tsx          aria-hidden SVG ledger: stamped fee, ink-lift. Ink, paper and brass tokens via var(),
                          never a --nd-blood* token: the stamped value is money (R7.11, product.md).
      fee-clock.test.tsx  Component tests (labels, levels, live region, keep-on-switch, no fetch).
  features/
    property/index.tsx    Renders <FeeClock> inside `terms`, beside <CurseClause>. Passes the real clock + checkIn.
    gallery/
      gallery.tsx         New <LastFreeMinuteDemo> section with id="last-free-minute", label "Sample room rate".
      last-free-minute-demo.tsx  Wraps FeeClock with SAMPLE_OFFER + Sample_Clock; scroll-into-view on the hash.
  sound/
    cues.ts               New cue "ledger-stamp" (one short brass strike) + its definition.
    sound-state.ts        "ledger-stamp" added to the SoundCue union.
```

### Data flow (room door)

```
selected.offer ─┐
clock.now()     ├─► FeeClock (mounts/keys on offer.id)
checkInMs       ┘        │
                         ├─ startingPreview(offer, now, checkIn) ─► previewTime (state)
                         ├─ snapPoints(offer, now, checkIn)      ─► snaps, feeChanges
                         ▼
          control press / drag end ─► clampToSnap ─► new previewTime
                         ▼
          feeAt(offer, previewTime) ─► FeeAnswer ─► feeDisplay ─► Fee_Readout (one render)
                         ▼ (Witching Hour only)
          crossing(prev, next) ─► "stamp" | "lift" | "none" ─► ledger effect + optional strike + panel shake
```

The FeeClock reads `now` **once per offer** (captured when the offer id changes), not on every tick, so the preview and the derivations are stable and the component does not re-render with the wall clock. This matches R3.6 ("derive … from the terms and the current time only") and R5.12 (same inputs → same answer).

### Why the component holds the clock, not the calculator

`feeAt` is a pure function of `(offer, instant)` only (R5.1), so it has no notion of "now", a span, a target or a direction. Everything that needs "now" — the span, the snap points, the starting time, the crossing direction — lives in `clock-model.ts` (still pure, taking `nowMs` and an optional `checkInMs` as arguments) and in the component's state. This keeps the Worker-usable core minimal and keeps the Sample_Clock out of the room door: the gallery passes `SAMPLE_NOW_MS`, the door passes `clock.now()`, and neither leaks into the other (R9.10).

## Components and Interfaces

### Fee_Calculator — `shared/last-free-minute/fee-at-time.ts`

```ts
import type { Money } from "../money";
import type { Offer } from "../schemas/offer";

export type FeeAnswer =
  | { kind: "confirmed"; fee: Money }           // amount in integer minor units, capped at the offer total
  | { kind: "unconfirmed"; note: string | null }; // note is the existing windowFaultNote text, or null

/**
 * The cancellation fee the supplied terms establish for `instantMs` (whole epoch ms), or Unconfirmed.
 * Pure: no clock, no I/O, no randomness. Timestamps are read through shared/partner-time.ts, so offsets
 * and fractional seconds are honoured and a time without an offset keeps its UTC+14..UTC-12 ambiguity.
 * Starts are inclusive, ends exclusive; an interval with no end runs until check-in (open on the right here).
 */
export function feeAt(offer: Offer, instantMs: number): FeeAnswer;
```

**Algorithm.** Build the list of **Policy_Intervals** from `offer.cancellations` (each `{ from, to, fee }`, `to === null` meaning open). Add a synthetic zero-fee interval `{ from: earliestStart, to: freeWindowEnd(offer), fee: 0 }` when `freeWindowEnd` is non-null and no listed zero-fee entry already closes at that end (so the deadline is honoured even when it was sent only as `freeCancellationDeadline`). For `instantMs`:

1. **Window fault first (R5.11).** If `windowFaultNote(offer)` is non-null (an `unreadable` or `contradicted` free window) and the free interval may cover the instant, return `{ kind: "unconfirmed", note }`. A `straddles` fault (an unzoned deadline whose readings include the instant) is caught by step 4 below, which also returns Unconfirmed there.
2. **Classify each interval** against the instant using `partner-time` comparisons, with starts inclusive and ends exclusive:
   - *certainly covers*: `certainlyNotAfter(from, instantMs)` and (`to === null` ? instant before the open bound : `certainlyAfter(to, instantMs)`).
   - *may cover*: `!certainlyAfter(from, instantMs)` and (`to === null` or `!certainlyNotAfter(to, instantMs)`), treating an unreadable boundary as "may".
3. **Decide:**
   - If no interval *may* cover the instant (and the instant is inside the Covered_Span) → `unconfirmed` (**gap**, R5.7).
   - Else collect the distinct **capped** fees of every interval that *may* cover. If they are all one value **and** at least one interval *certainly* covers → `confirmed` with that fee (R5.6). The cap applies the existing rule: a fee above `offer.total` (same currency, total ≥ 0) is shown as the total; otherwise the fee as sent (R5.5).
   - Else (two or more distinct possible fees, i.e. **conflict** R5.8, or an unzoned **boundary straddle** with differing sides R5.9) → `unconfirmed`.
4. **Unzoned boundary ambiguity is local to the straddled boundary (R5.9/R5.10).** Because "may cover" uses `partnerInstantRange`'s earliest/latest readings, an unzoned boundary only pulls both neighbouring intervals into the *may* set for instants inside that boundary's UTC+14..UTC-12 window. Outside that window every reading places the instant on one side, so only one fee is possible and the answer is `confirmed`. No clock-wide guess is made.

The cap reuses the policy of `clampFee` in `cancellation-timeline.ts`; the shared helper is factored to a small exported `capFee(fee, total)` so both modules apply the identical rule (no behaviour change to the existing timeline).

### Clock model — `shared/last-free-minute/clock-model.ts`

```ts
export interface Span { startMs: number; endMs: number }

/** [max(earliest interval start, now), end of last interval] ; an open-ended interval's end is
 *  `checkInMs` when given, else the last readable boundary (the offer carries no check-in). */
export function coveredSpan(offer: Offer, nowMs: number, checkInMs?: number | null): Span;

/** Instants inside the span where the confirmed fee changes, ascending, de-duplicated. Derived from
 *  interval boundaries only; an unconfirmed region is not a change. */
export function feeChanges(offer: Offer, nowMs: number, checkInMs?: number | null): number[];

/** The stops the clock offers: for each Fee_Change the minute before it and the change itself, plus the
 *  span start, the span end and `nowMs`; all clamped into the span, sorted, de-duplicated. */
export function snapPoints(offer: Offer, nowMs: number, checkInMs?: number | null): number[];

/** One minute before the first Fee_Change after `nowMs` when that minute is in [now, spanEnd]; else nowMs. */
export function startingPreview(offer: Offer, nowMs: number, checkInMs?: number | null): number;

/** The snap point nearest `t` (ties resolve to the earlier point). */
export function nearestSnap(snaps: number[], t: number): number;

/** How the confirmed fee moved between two settled instants, for the Witching Hour effects. */
export function crossing(offer: Offer, fromMs: number, toMs: number): "stamp" | "lift" | "none";

/** The Fee_Readout string for an answer: formatMoney(fee, { whole: true }); "Less than USD 1" when a
 *  positive fee rounds to zero whole units; the fixed sentence for Unconfirmed. */
export function feeDisplay(answer: FeeAnswer): { text: string; note: string | null };
```

`crossing` returns `"stamp"` only when both instants are confirmed and the fee strictly increased, `"lift"` only when it strictly decreased, and `"none"` otherwise — including any move into or out of an Unconfirmed answer, and the reset/first-show transition, which the component represents as `crossing` with equal from/to so it never stamps (R7.10).

`feeDisplay` builds "Less than " + one whole unit by formatting `{ amount: 10 ** minorDigits(currency), currency }` with `{ whole: true }`, so the currency is always the offer's own (R6.2).

### FeeClock component — `src/components/fee-clock/fee-clock.tsx`

```ts
export interface FeeClockProps {
  offer: Offer;            // the Selected_Offer (room door) or SAMPLE_OFFER (gallery)
  nowMs: number;           // real clock on the door, Sample_Clock in the gallery
  checkInMs?: number | null;
  headingLevel?: 2 | 3 | 4;
  /** Gallery only: scroll this element into view when the hash matches. Room door passes nothing. */
  scrollOnHash?: string;
}
```

Behaviour:

- State is `previewTime` and a `targetIndex` into `feeChanges`. On mount and whenever `offer.id` changes, `now` is captured, `previewTime = startingPreview(...)`, `targetIndex` points at the first change at/after the preview, and no stamp fires (R2.5, R2.6, R7.10). A key change recomputes everything because the component is keyed on `offer.id` from the room door.
- Controls (R4): **Before deadline** → `clampPreview(max(now, target - 60_000))`; **At deadline** → `clampPreview(target)`; **previous/next deadline** (shown only when `feeChanges.length > 1`) move `targetIndex`; at Witching Hour the minute hand is draggable and settles to `nearestSnap` on pointer up. Every setter routes through one `settle(next, { viaControl })` that clamps into the span, snaps to the nearest snap point for drags, recomputes the answer, makes one polite announcement (R4.9), and — at Witching Hour only — runs `crossing(prev, next)` to drive the ledger stamp/lift, the optional single strike, and the panel shake.
- The two deadline buttons and the readout render at both levels (R4.1, R8.1). The SVG clock face and the ledger are rendered only at Witching Hour and are `aria-hidden` scenery around the real controls; at Lights On nothing animates and no clock face is drawn (R8.1, R8.3).
- Motion comes from tokens (`--nd-dur-*`, `--nd-motion-travel`). The one `data-fright`-dependent difference (clock face + ledger present, effects on) is expressed by rendering those sub-components only when `useFrightLevel() === "witching-hour"`; the CSS never branches on the level except through the token values, satisfying the design rule "branch on the level in one place".
- No `fetch`, no stay, no router navigation, no timer that outlives the component except the shake/darken reset (a single `setTimeout` cleared on unmount). This gives R2.7, R2.8, R2.9 for free.
- Buttons are the SDK `Button` from `src/components/button`. A control that cannot act (e.g. "At deadline" when no change is ahead in a flat-fee offer) uses `disabled focusableWhenDisabled` with an `aria-describedby` hint, so it stays in the tab order (SDK button doc).

### Sound — `src/sound/cues.ts`

Add one cue `"ledger-stamp"`: a short brass strike (a filtered noise transient plus a damped sine around 520 Hz, ≤ ~0.25 s), defined like the existing cues and added to `CUES` and the `SoundCue` union in `sound-state.ts`. The FeeClock plays it with `useSound().play("ledger-stamp")` only on a `"stamp"` crossing; the engine already drops the cue when muted or at Lights On (`soundStateOf` makes Lights On `silentHere`), so R7.3 and R7.4 need no level check in the component. The existing `CUE_MIN_GAP_MS` gate guarantees "at most one" strike under rapid presses.

### Room door integration — `src/features/property/index.tsx`

Inside `terms`, next to the existing `<CurseClause … />`:

```tsx
<FeeClock
  offer={selected.offer}
  nowMs={clock.now()}
  checkInMs={checkInMsFromContext}
  headingLevel={3}
/>
```

`checkInMsFromContext` comes from the search context already on the page (`context?.state.checkIn`), read through `partnerInstant`/`Date.parse` of the check-in date; when absent, `undefined` is passed and an open-ended interval's span end falls back to its last readable boundary. `terms` is built in `index.tsx` (around line 586) and handed to `room-rates.tsx`, whose root is `<section data-area="offers" data-slot="room-rates">`; task 3 confirms in the DOM that `terms` renders inside that section before targeting it. The FeeClock sits inside `data-slot="room-rates"` (the Rates_Panel), so the darken/shake can target that region while the photos (`data-area="view"`) and the reserve bar with "Take this key" (`data-area="foot"`) stay outside it (R7.6).

### Gallery demo — `src/features/gallery/last-free-minute-demo.tsx`

A `<Section title="Sample room rate">` wrapper (reusing the gallery's `Section`) containing `id="last-free-minute"` and the production `FeeClock` with `offer={SAMPLE_OFFER}` and `nowMs={SAMPLE_NOW_MS}` (`2026-12-08T17:59:00Z`). `SAMPLE_OFFER` is the normalized `nd-offer-1` built once in `shared/last-free-minute/sample.ts` from the same literal terms as the fixture (invented data, no request — `security.md`), so the demo cannot drift from the fixture and behaves the same on any real date (R9.2, R9.3). On mount, if `window.location.hash === "#last-free-minute"`, the section calls `element.scrollIntoView({ block: "start" })` and the clock opens with the preview at `17:59:00Z`, one "At deadline" press from the 162 stamp (R9.4). Starting preview = `startingPreview(SAMPLE_OFFER, SAMPLE_NOW_MS)` = `18:00:00Z − 60 s = 17:59:00Z`, which equals `now`, satisfying the "ahead and inside the span" clamp. The span end is `2026-12-10T15:00:00Z`, so no control moves past it (R9.9). Scrolling uses `block: "start"` (no smooth behaviour) so it introduces no ambient motion.

## Data Models

**FeeAnswer** (above) is the only new serialisable shape; it is not sent over the wire (the feature makes no request) and is consumed only in the browser.

**SAMPLE_OFFER** mirrors the normalizer's output for `nd-offer-1`:

| Field | Value |
|---|---|
| `id` | `"nd-offer-1"` |
| `total` | `{ amount: 48600, currency: "USD" }` |
| `freeCancellationDeadline` | `"2026-12-08T18:00:00Z"` |
| `cancellations` | `[{ from: "2026-11-20T00:00:00Z", to: "2026-12-08T18:00:00Z", fee: 0 }, { from: "2026-12-08T18:00:00Z", to: "2026-12-09T18:00:00Z", fee: 16200 }, { from: "2026-12-09T18:00:00Z", to: "2026-12-10T15:00:00Z", fee: 48600 }]` (sorted by `from`, as the normalizer sorts) |

Sample cases (all `Z`-offset, exact instants):

| Instant (UTC) | Covering interval | Fee |
|---|---|---|
| `2026-12-08T17:59:00` and `…17:59:59.999` | `[Nov 20 00:00, Dec 8 18:00)` fee 0 | USD 0 |
| `2026-12-08T18:00:00` and `2026-12-09T17:59:59.999` | `[Dec 8 18:00, Dec 9 18:00)` fee 16200 | USD 162 |
| `2026-12-09T18:00:00` | `[Dec 9 18:00, Dec 10 15:00)` fee 48600 | USD 486 |

The `17:59:59.999` cases confirm the exclusive end: `certainlyAfter("2026-12-08T18:00:00Z", t)` is true for `t = …17:59:59.999`, so the instant stays in the 0-fee interval; `certainlyNotAfter(from, t)` turns true exactly at `18:00:00.000`.

## Error Handling

- **Unreadable or contradicted terms (R5.11).** `feeAt` returns `unconfirmed` carrying `windowFaultNote(offer)`; the readout shows the fixed sentence "The cancellation fee could not be confirmed for this time." and keeps the existing explanation (R6.3). The Curse_Clause and its note are unchanged (R2.2).
- **Gaps and conflicts (R5.7/R5.8).** Return `unconfirmed` with `note: null`; the readout shows only the fixed sentence.
- **Unzoned boundary straddle (R5.9).** `unconfirmed` only for instants inside the boundary's reading window; confirmed on either side.
- **Flat fee with no change (R3.5).** `feeChanges` is empty, `startingPreview` is `now`, the deadline controls are disabled-but-focusable with a hint, and no deadline is shown.
- **No offer selected.** The room door already renders the clock only when a key is selected (`inGroup && selected !== null`), so the FeeClock never mounts without an offer.
- **Blocked storage / no audio.** Irrelevant to the clock: it stores nothing and treats a muted or unavailable sound engine as silence (the engine guards this).
- **Lights On.** No animation, transition or canvas starts (R8.3); the stamp and lift become instant state changes with no sound. The OS reduced-motion setting is ignored (owner ruling 2026-11-22, `testing.md`): at Witching Hour the effects play whatever that setting says, and Lights On is the only way to stop them.

## Testing Strategy

Unit and example tests (Vitest) cover the fixed shapes: labels, both fright levels, the live region, keep-preview-on-switch, the flat-fee case, the Unconfirmed sentence, the gap/conflict/window-fault examples, the "rounds to zero" display, and the six Gallery cases as one model-based test over the production calculator (R10.1, R10.5). Property tests (fast-check, ≥ 100 runs, tagged `Feature: last-free-minute, Property N`) cover the universal rules below. End-to-end (Playwright + axe, `e2e/last-free-minute.spec.ts` in the `chromium` project, run by `npm run test:e2e`, which is `npm run e2e`) drives the real room-selection flow in fixture mode with the browser clock controlled through Playwright's `page.clock`, deriving every expected date and fee from the loaded offer and that controlled time, and covers the gallery link, a key change, a fright switch, keyboard-only use, 320 px touch use, mute, no-stay, "Take this key" afterwards, the ≤ 1 s shake, the untouched reserve bar and photos, and zero serious/critical axe violations at both levels, with before/after screenshots at desktop and phone width (R10.6–R10.9).

Generators build offers with 0–4 intervals over a bounded window, a mix of `Z`, fixed-offset and no-offset boundaries, occasional fractional seconds, occasional overlaps and gaps, and fees that sometimes exceed the total, so the edge cases (R5.7, R5.8, R5.9, R5.11, fractional seconds, cap) are exercised inside the property runs as well as in named unit examples.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — a formal statement about what the system should do. Properties bridge the human-readable specification and machine-verifiable guarantees. All properties are universally quantified and run at least 100 times with generated inputs.*

### Property 1: Exact boundaries — start inclusive, end exclusive

For any offer whose intervals are read from offset-bearing (unambiguous) boundaries, and for any boundary `b` that ends interval A (fee `a`) and starts interval B (fee `b`) with `a ≠ b`, `feeAt(offer, b)` is a Confirmed_Fee of `b` (start inclusive) and `feeAt(offer, b − 1 ms)` is a Confirmed_Fee of `a` (end exclusive).

**Validates: Requirements 5.3, 5.6**

### Property 2: Constant inside one interval

For any offer and any two instants that lie strictly inside a single Policy_Interval and that no boundary reading separates, `feeAt` returns the same Fee_Answer for both.

**Validates: Requirements 5.6, 5.12**

### Property 3: Offset equivalence and determinism

For any offer and instant, shifting the instant and every policy boundary by the same real offset (so the underlying instants are unchanged) yields the same Fee_Answer, and calling `feeAt` twice with identical inputs yields the equal answer.

**Validates: Requirements 5.4, 5.12, 3.6**

### Property 4: Unzoned ambiguity is local to the straddled boundary

For any offer in which a boundary carries no offset, `feeAt` returns Unconfirmed exactly for the instants inside that boundary's UTC+14..UTC-12 reading window whose two sides carry different fees, and returns the single applicable Confirmed_Fee for every instant that every reading of that boundary places on one side.

**Validates: Requirements 5.9, 5.10**

### Property 5: Gaps and conflicts are Unconfirmed

For any offer and any instant inside the Covered_Span, `feeAt` returns Unconfirmed when no interval may cover the instant (a gap) and when two intervals that may cover the instant carry different capped fees (a conflict); otherwise, when at least one interval certainly covers and all possibly-covering intervals share one capped fee, it returns that Confirmed_Fee.

**Validates: Requirements 5.6, 5.7, 5.8**

### Property 6: Fee cap and integer minor units

For any offer and instant, a Confirmed_Fee's amount is an integer in minor units and, when its currency matches the offer total and the total is non-negative, does not exceed `offer.total.amount`.

**Validates: Requirements 5.5**

### Property 7: Fractional fee shows "Less than"

For any currency and any Confirmed_Fee whose amount is above zero but rounds to zero whole major units, `feeDisplay` shows "Less than " followed by exactly one whole unit of that offer's currency (for USD, "Less than USD 1").

**Validates: Requirements 6.2**

### Property 8: Starting Preview_Time

For any offer and current time, `startingPreview` is one minute before the first Fee_Change after the current time when that minute lies in `[now, spanEnd]`, and is the current time otherwise; in every case it lies within the Covered_Span.

**Validates: Requirements 3.1, 3.2, 3.5**

### Property 9: Preview stays within `[now, spanEnd]`

For any offer, current time and any sequence of control actions (before/at deadline, step target, drag-settle), the resulting Preview_Time is never before the current time and never past the end of the Covered_Span.

**Validates: Requirements 3.3, 3.4**

### Property 10: Snap points are ordered and within the Covered_Span

For any offer and current time, the Snap_Points are strictly ascending, de-duplicated, and every one lies within the Covered_Span; each contains, clamped into the span, every Fee_Change, the minute before each Fee_Change, the span start, the span end and the current time.

**Validates: Requirements 4.2, 4.3, 10.4**

### Property 11: A control press and a drag land on a snap point

For any offer, current time and target Fee_Change, "Before deadline" settles to `max(now, change − 60 s)` and "At deadline" settles to the change (each clamped into the span and equal to a Snap_Point); and for any pointer instant, a drag settles to the Snap_Point nearest that instant.

**Validates: Requirements 4.2, 4.3, 4.5**

### Property 12: Rewind returns the same answer

For any offer, current time and any instant `t` reachable by the controls, moving the Preview_Time forward to another reachable instant and then back to `t` yields the same Fee_Answer and the same displayed text as reading `t` directly.

**Validates: Requirements 10.3, 5.12, 6.4**

### Property 13: Crossing direction drives stamp and ink-lift

For any offer and any move from a settled instant `t0` to a settled instant `t1`, `crossing` is `"stamp"` exactly when both answers are Confirmed_Fees and the fee strictly increased, `"lift"` exactly when both are Confirmed_Fees and the fee strictly decreased, and `"none"` otherwise, including every move touching an Unconfirmed answer and every first-show or key-change reset (`t0 === t1`), so a reset never stamps and never plays a strike.

**Validates: Requirements 7.2, 7.7, 7.10**

### Property 14: Zone label follows the boundaries

For any offer, the Fee_Readout shows a time-zone label exactly when the Policy_Interval boundaries carry an offset (every reading of `partnerInstantRange` is zoned), and shows none when they do not.

**Validates: Requirements 2.4**

### Property 15: Gallery sample cases

For the Sample_Offer (`nd-offer-1`, USD) evaluated by the production Fee_Calculator, `feeAt` returns USD 0 at `2026-12-08T17:59:00Z` and `2026-12-08T17:59:59.999Z`, USD 162 at `2026-12-08T18:00:00Z` and `2026-12-09T17:59:59.999Z`, and USD 486 at `2026-12-09T18:00:00Z`; and the Covered_Span end for the Sample_Clock is `2026-12-10T15:00:00Z`.

**Validates: Requirements 9.5, 9.6, 9.7, 9.9** (the rewind of 9.8 is covered by Property 12 and the gallery component test)

### Property 16: The read-only clock stands at the last minute before the next change (amended 2026-12-03)

For any offer and current time, `lastMinute` is null exactly when no Fee_Change lies after the current time; otherwise `strikeAt` is the first Fee_Change after it, `lastAt` lies within the Covered_Span, at or before `strikeAt` and at most one minute before it, and no Fee_Change lies strictly between them.

**Validates: Requirements amendment 2026-12-03 (read-only clock)**
