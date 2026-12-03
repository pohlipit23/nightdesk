# Requirements Document

## Introduction

"The Last Free Minute" lets a guest on the room door (`/hotel/:id`) answer "If my plans change at this moment, what will it cost me?" by winding a brass clock beside the selected room key's curse clause. The clock is a read-only preview over the offer already loaded in the browser. At Witching Hour, a forward crossing into a higher fee stamps the new fee into a small paper ledger with one brass strike, and winding back lifts the ink. At Lights On the same controls and readout are plain, silent and still.

The fee comes from one pure calculation over the offer's cancellation intervals in `shared/`, reusing the existing partner time comparisons (`shared/partner-time.ts`), the fee cap and the money formatter (`shared/money.ts`). The feature shows a number only where the supplied terms establish it, and keeps the uncertainty rules of the `cancellation-unconfirmed` bugfix.

Judges get a fixed demo at `/gallery#last-free-minute`, built from `nd-offer-1` in `fixtures/partner/rooms.refundable.json` with a fixed sample clock, using the same production component and calculation.

Constraints that apply to every requirement: dependency freeze (no new or upgraded packages), design tokens only (`src/theme/tokens.css` is read-only), UI SDK wrappers in `src/components/`, no canvas outside `src/components/blood/` (the clock is SVG and CSS), no network request from winding, copy in the night staff voice (`copy-voice.md`), and the costume principle that the clock carries real data (the fee at a time).

Owner decisions from clarify (2026-12-01):

- An animated SVG mock of the Witching Hour clock and ledger at desktop and phone width is shown to the owner and approved before the scene is built.
- The clock range stops at the end of the terms.
- After all checks pass, the release goes through the normal CI deploy from `main`, and the live site is the verified environment.
- The stamp moment darkens and shakes the rates panel briefly, never touching hotel photographs or booking controls.

## Amendment 2026-12-03 (owner): a read-only clock, struck by "Take this key"

The owner's review of the live build: the deadline and the clock were buried inside the cancellation notice while the right half of a wide room door stood empty, and pressing "Before deadline" or "At deadline" made no sense to a guest. The owner approved a second mock ("Take this key accepts the terms", option B) and these changes. Where they conflict with the requirements below, this section wins.

- **Read-only.** The Fee_Clock has no controls: no "Before deadline", "At deadline", previous or next deadline buttons and no draggable hand. It names the last minute before the next Fee_Change after the current time ("Last free minute", or "Last minute before the fee rises" when that minute already costs something), and the fee from that change ("Fee to cancel from <time>"). With no Fee_Change ahead it shows "Fee to cancel" with the current fee and "The fee does not change before check-in." This supersedes R2.3, R3.1 to R3.5 (the clock stands at that minute; the pure starting-time and span rules still hold in `shared/`), R4 in full, R6.4, R7.7, R8.2 (nothing to keep), R10.3 and the control cases of R10.7.
- **"Take this key" accepts the terms and strikes the clock.** The reserve bar says "Taking this key accepts its cancellation terms." under the total once a key is chosen. At Witching Hour each press moves the hands to the change, plays one `ledger-stamp` strike, stamps "Accepted" into the Ledger in ink and brass, and darkens and shakes the terms panel (`data-slot="offer-terms"`) for under a second, at most once a second. The press itself goes on at once, as before: nothing waits for the strike. A first show, a key change and refreshed terms never strike. At Lights On the press strikes nothing. This replaces the Forward_Crossing and Ink_Lift in R7.2 and R7.7; R7.3 to R7.6 and R7.8 to R7.11 hold with "Rates_Panel" read as the terms panel.
- **Layout.** The selected key's curse clause, the Fee_Clock and the closet stand in their own area of the room door panel (`data-area="terms"`), outside the keys. At 768 px and wider, a room without photographs puts the keys and the reserve bar on the left and the terms on the right, sticky in a tall window; a room with photographs puts the terms under the photographs on the left (which then stop being sticky) and the keys and the reserve bar on the right. On a phone the terms sit between the keys and the reserve bar. This amends R2.1 ("beside the Curse_Clause" now means in the same terms panel).
- **Gallery.** The Gallery_Demo stands at 8 Dec 2026 17:59 UTC with "Fee to cancel from 8 Dec 2026, 18:00 UTC" USD 162, and has its own "Take this key (sample)" button that strikes the clock the same way and books nothing; it then says "A sample. Nothing was booked." at both levels. This supersedes R9.4 to R9.8 as interactions; the fee cases of R9.5 to R9.9 stay as unit tests of the calculator.
- **Recording (R11.6).** Open `/gallery#last-free-minute` at Witching Hour with sound on, voiceover "Could I have one more minute?", press "Take this key (sample)" for the 18:00 strike and the Accepted stamp, voiceover "Certainly. That will be $162."

## Glossary

- **Room_Door**: The property page at `/hotel/:id` (`src/features/property/index.tsx`).
- **Selected_Offer**: The room offer whose key the guest has selected on the Room_Door, as already passed to the Curse_Clause.
- **Curse_Clause**: The existing written cancellation schedule component (`src/components/curse-clause.tsx`), rendered from `toTimeline(offer, { whole: true })` and `windowFaultNote(offer)`.
- **Fee_Clock**: The new preview component placed beside the Curse_Clause. It holds a Preview_Time and shows the Fee_Readout. One production component serves the Room_Door and the Gallery_Demo.
- **Fee_Calculator**: The new pure function in `shared/` that returns the Fee_Answer for an offer at an instant, with no I/O, clock or random input.
- **Fee_Answer**: The result of the Fee_Calculator for one instant: either a Confirmed_Fee in integer minor units with its currency, or Unconfirmed with any existing explanation.
- **Confirmed_Fee**: A fee that the supplied terms establish for that instant with no gap, conflict or ambiguity, capped at the offer total by the existing fee cap rule.
- **Unconfirmed**: The Fee_Answer for an instant inside the Covered_Span where a gap between intervals, conflicting intervals, or a time without an offset makes the fee uncertain.
- **Policy_Interval**: One entry of `offer.cancellations`, plus the free window from `freeWindowEnd`, read with its start inclusive and its end exclusive. An interval whose end is absent means "until check-in" as in the existing timeline.
- **Covered_Span**: The span from the earliest Policy_Interval start (or the current time, whichever is later) to the end of the last Policy_Interval, or to check-in for an open-ended "until check-in" interval.
- **Fee_Change**: An instant inside the Covered_Span at which the Confirmed_Fee changes, derived from Policy_Interval boundaries.
- **Snap_Point**: A Preview_Time the Fee_Clock offers as a stop: the minute before each Fee_Change, each Fee_Change, the start and end of the Covered_Span, and the current time.
- **Preview_Time**: The instant the Fee_Clock currently shows. It changes only through the Fee_Clock controls and affects nothing outside the Fee_Clock.
- **Fee_Readout**: The text block labelled "Preview time" and "Cancellation fee" that shows the Preview_Time date, time, time zone when known, and the Fee_Answer with its currency.
- **Ledger**: The small paper ledger shown at Witching Hour in which the Confirmed_Fee is stamped.
- **Stamp**: The Witching Hour effect on a Forward_Crossing: the new fee is stamped into the Ledger, the rates panel briefly darkens and shakes, and one brass strike plays.
- **Forward_Crossing**: A deliberate guest action that moves the Preview_Time forward across a Fee_Change into a higher Confirmed_Fee.
- **Ink_Lift**: The Witching Hour effect when the guest moves the Preview_Time backward across a Fee_Change: the stamped fee lifts off the Ledger.
- **Rates_Panel**: The Room_Door region that holds the room keys, their totals and the Curse_Clause. Hotel photographs (the gashes) and booking controls such as "Take this key" are outside the effect area.
- **Fright_Level**: The presentation preference set by the brand lamp: Witching Hour (default) or Lights On.
- **Sound_System**: The existing Web Audio engine and cue definitions in `src/sound/`, including mute.
- **Gallery_Demo**: The section at `/gallery#last-free-minute`, labelled "Sample room rate", built from `nd-offer-1` with the Sample_Clock.
- **Sample_Clock**: A fixed current time used only by the Gallery_Demo so the demo starts at 8 Dec 2026 17:59:00 UTC whatever the real date.
- **Mock**: An inline animated SVG of the Witching Hour Fee_Clock and Ledger at desktop and phone width, showing the clock beside the Curse_Clause, the 17:59 to 18:00 Stamp and a rewind.

## Requirements

### Requirement 1: Owner approval of the mock

**User Story:** As the owner, I want to see an animated mock of the clock and ledger before the scene is built, so that I can approve the look and size first.

#### Acceptance Criteria

1. THE implementation plan SHALL include, before any Witching Hour Fee_Clock scene work, a task that produces the Mock at desktop width and at phone width.
2. THE Mock SHALL show the Fee_Clock beside the Curse_Clause, the move from 17:59 to 18:00 with the Stamp of USD 162, and a rewind with the Ink_Lift.
3. WHEN the Mock is ready, THE implementation plan SHALL stop for the owner's approval before the Witching Hour Fee_Clock scene is built.

### Requirement 2: Clock on the room door

**User Story:** As a guest choosing a room, I want a clock beside the selected key's curse clause, so that I can see what cancelling would cost at any moment the terms cover.

#### Acceptance Criteria

1. WHEN a Selected_Offer is shown on the Room_Door, THE Room_Door SHALL render the Fee_Clock beside the Curse_Clause for that Selected_Offer.
2. WHILE the Fee_Clock is shown, THE Room_Door SHALL keep the Curse_Clause and any `windowFaultNote` text visible and unchanged.
3. THE Fee_Readout SHALL label the Preview_Time "Preview time" and the fee "Cancellation fee".
4. THE Fee_Readout SHALL show the Preview_Time date, time and currency, and SHALL show the time zone WHERE the Policy_Interval boundaries carry an offset.
5. WHEN the guest selects a different key, THE Fee_Clock SHALL recompute the Fee_Answer, the Snap_Points and the starting Preview_Time from the newly Selected_Offer.
6. WHEN refreshed terms for the Selected_Offer arrive, THE Fee_Clock SHALL recompute the Fee_Answer, the Snap_Points and the starting Preview_Time from the refreshed terms.
7. WHEN the guest moves the Preview_Time, THE Fee_Clock SHALL make zero network requests.
8. WHEN the guest moves the Preview_Time, THE Room_Door SHALL leave the actual time, the offer expiry, the room selection, any stay, any reservation and any payment state unchanged.
9. WHEN the guest presses "Take this key" after moving the Preview_Time, THE Room_Door SHALL proceed exactly as when the Fee_Clock was not touched.

### Requirement 3: Starting time and range

**User Story:** As a guest, I want the clock to open one minute before the next fee change, so that one press shows me what changes.

#### Acceptance Criteria

1. WHEN the Fee_Clock first shows for a Selected_Offer and the minute before the next Fee_Change after the current time is still ahead and inside the Covered_Span, THE Fee_Clock SHALL set the Preview_Time to one minute before that Fee_Change.
2. WHEN the Fee_Clock first shows for a Selected_Offer and no such minute exists, THE Fee_Clock SHALL set the Preview_Time to the current time.
3. THE Fee_Clock SHALL limit the Preview_Time to the Covered_Span, so that no control moves the Preview_Time past the end of the last Policy_Interval or past check-in for an open-ended "until check-in" interval.
4. THE Fee_Clock SHALL limit the Preview_Time to instants not before the current time.
5. WHERE the offer has a single known flat fee and no Fee_Change, THE Fee_Clock SHALL show that fee directly with the current time as the Preview_Time and SHALL show no deadline.
6. THE Fee_Clock SHALL derive every boundary, amount and Snap_Point from the Selected_Offer's terms and the current time only.

### Requirement 4: Controls

**User Story:** As a guest using mouse, touch or keyboard, I want simple controls to move the preview time, so that I can check the fee before and at each deadline.

#### Acceptance Criteria

1. THE Fee_Clock SHALL show visible "Before deadline" and "At deadline" buttons at both Fright_Levels.
2. WHEN the guest presses "Before deadline", THE Fee_Clock SHALL set the Preview_Time to one minute before the current target Fee_Change.
3. WHEN the guest presses "At deadline", THE Fee_Clock SHALL set the Preview_Time to the current target Fee_Change.
4. WHERE the Selected_Offer has more than one Fee_Change inside the Covered_Span, THE Fee_Clock SHALL show visible controls that step the target to the next and the previous Fee_Change.
5. WHILE the Fee_Clock is at Witching Hour, THE Fee_Clock SHALL let mouse and touch users drag the minute hand in either direction and SHALL settle the Preview_Time on the nearest Snap_Point when the drag ends.
6. WHEN the Preview_Time moves to an instant on a different calendar day from the previous Preview_Time, THE Fee_Readout SHALL show the new date.
7. THE Fee_Clock SHALL make every control operable by keyboard alone, with a visible focus indicator on each control.
8. THE Fee_Clock SHALL make every action available through buttons of at least 24 by 24 CSS pixels at a 320 CSS pixel viewport width, so that a phone user needs no drag.
9. WHEN the Preview_Time settles after a control action, THE Fee_Clock SHALL make one polite live-region announcement of the settled Preview_Time and Fee_Answer.

### Requirement 5: Fee calculation

**User Story:** As a guest, I want the previewed fee to be exactly what the terms say for that instant, so that I can trust the number.

#### Acceptance Criteria

1. THE Fee_Calculator SHALL be a pure function in `shared/` that takes the normalized offer and an instant and returns a Fee_Answer.
2. THE Fee_Calculator SHALL compute the Fee_Answer from the Policy_Intervals and the free window, and SHALL use no output of `toTimeline` as input.
3. THE Fee_Calculator SHALL treat each Policy_Interval start as inclusive and each Policy_Interval end as exclusive.
4. THE Fee_Calculator SHALL read timestamps through `shared/partner-time.ts`, honouring offsets and fractional seconds, and SHALL apply the existing "until check-in" meaning to an interval with no end.
5. THE Fee_Calculator SHALL compute in integer minor units and SHALL cap each fee at the offer total by the same rule as the existing fee cap.
6. WHEN exactly one Policy_Interval certainly covers the instant and no other Policy_Interval may cover the instant with a different fee, THE Fee_Calculator SHALL return that interval's fee as a Confirmed_Fee.
7. IF no Policy_Interval covers the instant inside the Covered_Span, THEN THE Fee_Calculator SHALL return Unconfirmed.
8. IF two Policy_Intervals that may cover the instant carry different fees, THEN THE Fee_Calculator SHALL return Unconfirmed.
9. IF a boundary without an offset has readings on both sides of the instant and the fees on the two sides differ, THEN THE Fee_Calculator SHALL return Unconfirmed for that instant.
10. WHEN a boundary without an offset makes one instant Unconfirmed, THE Fee_Calculator SHALL return a Confirmed_Fee for instants that every reading of that boundary places on the same side.
11. WHERE the existing `windowFaultNote` or `freeWindowStatus` reports a fault for the free window, THE Fee_Calculator SHALL return Unconfirmed for instants that the fault affects and SHALL carry the existing explanation.
12. FOR ALL offers and instants, THE Fee_Calculator SHALL return the same Fee_Answer for the same inputs.

### Requirement 6: Fee display

**User Story:** As a guest, I want the fee shown in the room page's money style, with honest words when it is uncertain, so that I am never shown a made-up number.

#### Acceptance Criteria

1. WHEN the Fee_Answer is a Confirmed_Fee, THE Fee_Readout SHALL show the fee through `formatMoney` with `{ whole: true }`, the convention of the Room_Door.
2. IF a Confirmed_Fee is above zero and rounds to zero whole units, THEN THE Fee_Readout SHALL show "Less than" followed by one whole unit of the offer currency, for example "Less than USD 1".
3. WHEN the Fee_Answer is Unconfirmed, THE Fee_Readout SHALL show "The cancellation fee could not be confirmed for this time." and SHALL keep any existing explanation visible.
4. WHEN the Preview_Time changes, THE Fee_Readout SHALL show the new Fee_Answer in the same render as the new Preview_Time.

### Requirement 7: Witching Hour stamp and ink

**User Story:** As a guest at Witching Hour, I want the clock to strike and a clerk to stamp the new fee when I cross a deadline, so that the moment the fee rises is impossible to miss.

#### Acceptance Criteria

1. WHILE the Fright_Level is Witching Hour, THE Fee_Clock SHALL show a brass clock face with a movable minute hand and the Ledger.
2. WHEN a Forward_Crossing occurs at Witching Hour, THE Fee_Clock SHALL perform one Stamp of the new Confirmed_Fee in the Ledger.
3. WHEN a Stamp occurs and the Sound_System is not muted, THE Fee_Clock SHALL play at most one short brass strike cue defined in `src/sound/`.
4. WHILE the Sound_System is muted, THE Fee_Clock SHALL play no sound.
5. WHEN a Stamp occurs, THE Room_Door SHALL darken and shake the Rates_Panel for at most 1 second and then return the Rates_Panel to rest.
6. THE Stamp SHALL leave hotel photographs, "Take this key" and every other booking control unmoved, undimmed and unobscured.
7. WHEN the guest moves the Preview_Time backward across a Fee_Change at Witching Hour, THE Fee_Clock SHALL perform the Ink_Lift on the Ledger and SHALL play no strike.
8. WHILE a Stamp or Ink_Lift runs, THE Fee_Readout text SHALL stay legible and SHALL already show the settled Fee_Answer.
9. THE Stamp and the Ink_Lift SHALL produce no more than three flashes in any one second, including under rapid repeated presses.
10. WHEN the Fee_Clock first shows or recomputes for a key change, THE Fee_Clock SHALL perform no Stamp and play no strike.
11. THE Ledger SHALL draw the stamped fee in ink and brass colours, never in a blood colour, because the stamped value is money.

### Requirement 8: Lights On

**User Story:** As a guest at Lights On, I want the same controls and readout with no motion or sound, so that I get the information plainly.

#### Acceptance Criteria

1. WHILE the Fright_Level is Lights On, THE Fee_Clock SHALL show the same buttons and Fee_Readout as at Witching Hour, with no clock face scenery, no Ledger effects, no animation and no sound.
2. WHEN the guest switches the Fright_Level, THE Fee_Clock SHALL keep the selected Preview_Time and Fee_Answer.
3. WHILE the Fright_Level is Lights On, THE Fee_Clock SHALL start no CSS animation, CSS transition or canvas loop.

### Requirement 9: Gallery demo for judges

**User Story:** As a hackathon judge, I want a fixed sample I can open from a link, so that I can see the stamp at any point during judging.

#### Acceptance Criteria

1. THE Gallery_Demo SHALL be reachable at `/gallery#last-free-minute` and SHALL be labelled "Sample room rate".
2. THE Gallery_Demo SHALL use the production Fee_Clock component and the Fee_Calculator with the terms of `nd-offer-1` from `fixtures/partner/rooms.refundable.json`, in USD.
3. THE Gallery_Demo SHALL use the Sample_Clock as its current time, so that the Gallery_Demo behaves the same on any real date.
The six Gallery_Demo acceptance cases are criteria 4 to 9 of this requirement.

4. WHEN a judge opens `/gallery#last-free-minute`, THE Gallery_Demo SHALL scroll the Fee_Clock into view with the Preview_Time at 8 Dec 2026 17:59:00 UTC, one "At deadline" press away from the Stamp.
5. THE Gallery_Demo SHALL return USD 0 at 8 Dec 2026 17:59:00 UTC and at 8 Dec 2026 17:59:59.999 UTC.
6. THE Gallery_Demo SHALL return USD 162 at 8 Dec 2026 18:00:00 UTC and at 9 Dec 2026 17:59:59.999 UTC.
7. THE Gallery_Demo SHALL return USD 486 at 9 Dec 2026 18:00:00 UTC.
8. WHEN the judge rewinds the Gallery_Demo to its first position, THE Gallery_Demo SHALL show USD 0.
9. THE Gallery_Demo SHALL stop the Preview_Time at 10 Dec 2026 15:00 UTC, the end of the last Policy_Interval of `nd-offer-1`.
10. THE Gallery_Demo SHALL keep the Sample_Clock out of the Room_Door, which uses the real current time.

### Requirement 10: Tests

**User Story:** As the owner, I want the boundaries and the flow covered by tests, so that the feature stays correct and serves as hackathon evidence.

#### Acceptance Criteria

1. THE test suite SHALL include unit or property tests of the Fee_Calculator for inclusive starts and exclusive ends at exact boundaries, an offset-bearing timestamp, fractional seconds, an ambiguous boundary without an offset, conflicting intervals, a gap, missing terms, a fee capped at the total and a positive fee that rounds to zero.
2. THE test suite SHALL include a property test that, for any generated offer and any two instants inside one Policy_Interval that no boundary reading separates, the Fee_Calculator returns the same Fee_Answer.
3. THE test suite SHALL include a property test that moving the Preview_Time forward and then back to the same instant returns the same Fee_Answer as before.
4. THE test suite SHALL include a test that every Snap_Point lies inside the Covered_Span.
5. THE test suite SHALL include the six Gallery_Demo acceptance cases (Requirement 9, criteria 4 to 9) as unit or component tests, including the exact instants 17:59:59.999 UTC on 8 Dec and 9 Dec 2026.
6. THE end-to-end suite SHALL drive the Fee_Clock through the real room-selection flow in fixture mode, with the browser clock controlled by the test, deriving every expected date and fee from the loaded offer and that controlled time.
7. THE end-to-end suite SHALL cover the Gallery_Demo link and every Gallery_Demo acceptance case a control can reach, a key change, a Fright_Level switch, keyboard-only use, phone-width touch use, mute and an axe check with zero serious or critical violations at both Fright_Levels.
8. THE end-to-end suite SHALL assert that moving the Preview_Time creates no stay and that "Take this key" still proceeds afterwards.
9. THE end-to-end suite SHALL save before-and-after screenshots of the Room_Door with the Fee_Clock at desktop and phone width in the test artifacts.

### Requirement 11: Delivery

**User Story:** As the owner, I want the feature checked, documented and released through CI, so that judges can try it on the live site.

#### Acceptance Criteria

1. WHEN implementation is complete, THE delivery SHALL run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` and `npm run test:e2e` (the contract name in `tech.md`, which runs `npm run e2e`, the `chromium` and `stripe-test` Playwright projects), and SHALL fix every regression the feature introduced.
2. THE README judge instructions SHALL include the `/gallery#last-free-minute` link and the clicks to see the Stamp.
3. THE delivery SHALL record the Kiro work through the existing `docs/kiro-log.md` workflow and SHALL update `.kiro/steering/status.md`.
4. WHEN every check passes, THE delivery SHALL commit and push to `main` so that the normal CI deploy runs.
5. WHEN the CI deploy finishes, THE delivery SHALL verify that `/api/health` on `https://nightdesk.09-09-09.com` returns status ok and that `https://nightdesk.09-09-09.com/gallery#last-free-minute` shows the Gallery_Demo at 17:59 with USD 0.
6. THE final report SHALL list the files changed, the check results, the screenshot paths, the environment actually verified with its demo link, and the exact clicks for a 15-second recording with the voiceover "Could I have one more minute?" and "Certainly. That will be $162."
