# Requirements Document

## Introduction

The confirmation waiting page (`/confirmation/:stayId`) shows the ferry crossing at Witching Hour while a stay is `paying` and then `booking` (`src/features/confirmation/ferry.tsx`). The owner finds it boring and picked "the lift" as its replacement (2026-12-01): the guest rides an old cage lift down through the hotel while the desk waits for the hotel, and the ride ends in a jump scare when the booking is confirmed.

This is an SPA-only change. No Worker route, schema, stay state or partner call changes. The stay states and view come from `shared/schemas/stay.ts`, and the page keeps reading the stay through `useStay` in `src/lib/stay/`.

Fixed inputs from the owner:

1. A brass floor needle above the lift gate shows the real booking state: "Paying" for `paying`, "Booking" for `booking`, ground floor for `confirmed`. The needle is the data the costume carries.
2. While waiting: slow flickering light, something scraping across the car roof, fingers curling through the gate between floors.
3. On `confirmed`: the car jolts to a stop, goes black, a face slams against the gate with a scream, then the gate rattles open onto the Deed of stay.
4. On `booking_failed`: the lift stops between floors and stays dark, and the existing plain notice shows.
5. Witching Hour only. Lights On keeps the plain waiting text and then the Deed, with no scene, no sound and no animation.
6. The ferry, its code and its tests are removed. The `coin-drop` cue stays as it is.

Rules this spec follows, as amended on 2026-12-01 (`product.md`, `copy-voice.md`, `night-desk-design.md`): jump scares, sudden loud cues and faces are allowed at Witching Hour. A scare may cover the page for a moment, but the page underneath is already loaded, announced and usable, and any click or key ends it. Nothing flashes more than three times in any one second (WCAG 2.3.1). Nothing is drawn over a hotel's photograph or text, or over money, dates or terms.

Changes after the owner's preview (amended 2026-12-01, owner). The first build never fired in practice: the fixture Worker (and often the live one) books before the confirmation page's first read, so the page never saw a waiting state, and the owner saw "just a boring elevator image". The owner approved, after a mock:

7. A guest who pressed Pay for this stay during this browser visit counts as having ridden the lift, so the scare plays when the Deed first appears even if the booking confirmed at once. A confirmation link opened later, with no Pay press this visit, still does not scare.
8. At Witching Hour the waiting lift fills the whole viewport, edge to edge: wood walls with panels, the gate's bars and lattice across the screen, the brass floor dial at the top, a flickering lamp from the start and a vignette. No page layout around it. The only visible words are a small plate low on the car with the plain status. The site header stays over the top as a thin dark strip, usable and focusable. The roof scrape comes within about 2 s and a bloody hand grips the gate early. The refused booking keeps the dark, stopped lift, full screen too, under the existing plain notice.
9. The scare: the needle swings to G and the car jolts (about 0.3 s), the light goes out with no sound (about 0.3 s), a face rushes from far away to fill the screen behind the bars with a scream, camera shake, lit red eyes, bleeding sockets, a stretched screaming mouth with teeth, cracks, blood and a hand gripping the bars on each side, holds and trembles about 1 s, then the gate leaves tear open sideways onto the Deed. Total about 2 to 2.5 s; the cap is raised from 1.5 s to 2.5 s.

Assumptions (noted for the design review):

- The scare plays only when this page saw the stay waiting (`paying` or `booking`) and then saw it `confirmed`, or when the guest pressed Pay for this stay earlier in this browser visit (amended 2026-12-01, owner). A guest who opens or reloads a stay that is already confirmed, with no Pay press this visit, goes straight to the Deed with no scare, because there was no ride to end. A Pay press is used once: after the stay shows a final state on this page, a reload does not scare again.
- (amended 2026-12-01, owner: the scare is always shown, however fast or slow the booking) If the tab is hidden when `confirmed` arrives, the scare waits and plays as soon as the tab is visible again. The guest's own Pay press prompted it, so it is not unprompted.
- No new words are added. The scene and the scare are wordless, so the existing copy tests (`src/features/search/copy.test.ts`, `src/features/property/copy.test.ts`, `src/components/sound-toggle.test.tsx`) need no change. (amended 2026-12-01, owner): the full-screen scene adds one plain status line per waiting state on its plate, in the night staff's voice; the notice's heading and notes stay in the DOM for assistive technology, so what is announced does not change.
- The payment page's `payment_failed` heading "The ferryman turned back" is payment copy, not the ferry crossing, and stays.

Out of scope: any Worker change, new house text or shouted words in the scare, a scare on any other page, replacing `coin-drop`, audio files, renaming the payment page's ferryman copy, the confirmation email.

## Glossary

- **Confirmation_Page**: The route `/confirmation/:stayId` in `src/features/confirmation/index.tsx`.
- **Waiting_Notice**: The notice the Confirmation_Page shows for a stay in `paying` or `booking` (`data-kind="waiting"`).
- **Failed_Notice**: The notice for a stay in `booking_failed` (`data-kind="booking-failed"`).
- **Deed**: The Deed of stay with the partner's booking code, shown for a `confirmed` stay.
- **Live_Region**: The one polite `role="status"` region of the Confirmation_Page.
- **Lift_Scene**: The Witching Hour picture of the lift car beside the Waiting_Notice or the Failed_Notice: gate, car, light and the Floor_Needle. (amended 2026-12-01, owner): it fills the viewport under the header.
- **Pay_Press**: A press of Pay for this stay in this browser visit (this tab), recorded by the payment page before it hands the guest on, and read once by the Confirmation_Page.
- **Status_Plate**: The small plate low on the full-screen Lift_Scene that carries the plain status line (`aria-hidden`; the Waiting_Notice's words stay in the DOM).
- **Floor_Needle**: The brass needle on a dial above the gate, whose position is the stay's state.
- **Scare**: The overlay that plays once when the stay moves from waiting to `confirmed`: jolt, black, face, gate opening.
- **Fright_Level**: Lights On or Witching Hour, read through `useFrightView` (`presentation` is `full` at Witching Hour and `plain` at Lights On).
- **Sound_Engine**: `src/sound/engine.ts` with its cue definitions in `src/sound/cues.ts`.

## Requirements

### Requirement 1: The floor needle carries the booking state

**User Story:** As a guest waiting for a booking, I want the lift's floor needle to show how far the booking has got, so that the scene tells me something true.

#### Acceptance Criteria

1. WHILE the stay is `paying` at Witching Hour, THE Lift_Scene SHALL show the Floor_Needle at "Paying".
2. WHILE the stay is `booking` at Witching Hour, THE Lift_Scene SHALL show the Floor_Needle at "Booking".
3. WHEN the stay moves from `paying` to `booking`, THE Floor_Needle SHALL move to "Booking" without the page reloading or the Waiting_Notice losing its words.
4. WHILE the Scare plays, THE Floor_Needle SHALL stand at the ground floor.
5. WHILE the stay is `booking_failed` at Witching Hour, THE Floor_Needle SHALL stand between floors.
6. THE Lift_Scene SHALL be `aria-hidden`, non-interactive and never focusable; the Waiting_Notice and the Failed_Notice keep saying the same state in words.

### Requirement 2: The wait holds up over a long wait

**User Story:** As a guest whose booking takes minutes, I want the waiting scene to keep its tension without becoming noise, so that a long wait is not tiring.

#### Acceptance Criteria

1. WHILE the stay is waiting at Witching Hour, THE Lift_Scene SHALL show a flicker of the car light from the start, a scrape moving across the car roof within about 2 s, and a bloody hand gripping the gate early in the wait (amended 2026-12-01, owner).
2. THE flicker SHALL dip the light at most once in any one second, and every ambient cycle SHALL take at least `--nd-dur-ambient`.
3. THE Lift_Scene SHALL pause every ambient animation through `--nd-ambient-state` and while the document is hidden (`html[data-doc="hidden"]`).
4. WHILE the stay is waiting and sound is on, THE Confirmation_Page SHALL play the scrape cue first 2 s after the Waiting_Notice shows (amended 2026-12-01, owner; was 8 s), then every 30 s, at most 6 times per page visit.
5. THE Confirmation_Page SHALL keep playing `coin-drop` once when the Waiting_Notice first shows, as it does today.
6. (amended 2026-12-01, owner) WHILE the stay is waiting at Witching Hour, THE Lift_Scene SHALL fill the viewport edge to edge under the header (walls with panels, the gate's bars and lattice, the Floor_Needle's dial at the top, the lamp, a vignette), with no page layout around it, and the only visible words SHALL be the Status_Plate's plain status line, readable at 320 px wide. The Waiting_Notice's heading and notes stay in the DOM, visually hidden, so focus and announcements are unchanged.
7. (amended 2026-12-01, owner) WHILE the Lift_Scene fills the viewport, THE site header (the brand lamp and the sound control) SHALL stay visible over it as a thin dark strip, in the tab order and operable.

### Requirement 3: The scare on confirmed

**User Story:** As a guest at Witching Hour, I want the ride to end with a fright when my booking is confirmed, so that the wait pays off.

#### Acceptance Criteria

1. WHEN the Confirmation_Page has shown the stay as `paying` or `booking`, or a Pay_Press for this stay was recorded in this browser visit (amended 2026-12-01, owner), and a read then gives `confirmed`, at Witching Hour with the document visible, THE Confirmation_Page SHALL play the Scare once. This holds for `test-balance` (Pay moves in the app to `/confirmation/:stayId`) and for `stripe-test` (the return from the hosted page to `/confirmation/:stayId?payment=return`).
2. THE Scare SHALL run in order (amended 2026-12-01, owner): the needle swings to G and the car jolts; the light goes out to black with no new cue; a face rushes from far away to fill the screen behind the bars with a scream and camera shake, with lit red eyes, bleeding sockets, a stretched screaming mouth with teeth, cracks, blood, and a hand gripping the bars on each side; it holds and trembles; the gate leaves tear open sideways onto the Deed.
3. THE Scare SHALL end and leave the document at most 2.5 s after it starts (amended 2026-12-01, owner; was 1.5 s).
4. WHEN the guest presses any key or pointer button while the Scare plays, THE Scare SHALL end at once, and THE key or press SHALL reach the page beneath it unchanged.
5. THE Scare SHALL not play for a stay that is `confirmed` on the first read of this page visit with no Pay_Press recorded, after a reload once the stay has shown a final state, or a second time in one page visit. A Pay_Press is never carried in a URL.
6. IF the document is hidden when `confirmed` arrives, THEN THE Confirmation_Page SHALL show the Deed at once and play the Scare once the document is visible again, keeping the Pay press until it has played (amended 2026-12-01, owner).
7. IF the guest switches to Lights On while the Scare plays, THEN THE Scare SHALL end at once.

### Requirement 4: The scare never blocks, delays or fakes the booking

**User Story:** As any guest, including a screen reader or keyboard user, I want the Deed to be there the moment the booking is confirmed, so that the scare costs me nothing.

#### Acceptance Criteria

1. WHEN a read gives `confirmed`, THE Confirmation_Page SHALL put the Deed with the booking code in the DOM in the same render that starts the Scare.
2. WHEN a read gives `confirmed`, THE Live_Region SHALL announce "Your booking is confirmed. The deed of stay is below." while the Scare plays.
3. THE Deed heading SHALL take focus when the Deed appears, as it does today, whether or not the Scare plays.
4. THE Scare SHALL be `aria-hidden`, hold no focusable element, and let pointer events through (`pointer-events: none`).
5. THE Scare SHALL not change the booking code, the stay state, any request the page makes, or the timing of any read.

### Requirement 5: Flashes, colour and imagery

**User Story:** As a guest with photosensitivity, I want the scare to stay within safe flash limits, so that it cannot harm me.

#### Acceptance Criteria

1. THE Scare SHALL contain at most three full-screen brightness changes in any one-second window, which keeps it under three flashes in any one second (WCAG 2.3.1).
2. THE Scare SHALL never show white or a near-white full-screen surface; its lightest colour is `--nd-bone-dim`, used only on the face and its teeth.
3. THE Lift_Scene and the Scare SHALL take every colour from `--nd-` tokens, every duration from `--nd-dur-*` tokens, and animate `transform` and `opacity` only, with movement scaled by `--nd-motion-travel`.
4. THE face SHALL be drawn only in the Scare overlay, never on or over a hotel's photograph or text, and never over money, dates or terms once the Scare has ended.
5. THE Lift_Scene and the Scare SHALL use no canvas and no `requestAnimationFrame`.

### Requirement 6: The stopped lift on booking_failed

**User Story:** As a guest whose booking was refused, I want the scene to stop and the plain notice to tell me what happened, so that I am not misled.

#### Acceptance Criteria

1. WHILE the stay is `booking_failed` at Witching Hour, THE Failed_Notice SHALL show over a dark, still, full-screen Lift_Scene stopped between floors (amended 2026-12-01, owner), with no ambient animation and no cue.
2. THE Failed_Notice SHALL keep its heading, its note from `bookingFailedNote` and its Search again link unchanged.
3. WHEN the stay moves from waiting to `booking_failed`, THE Confirmation_Page SHALL not play the Scare.

### Requirement 7: Sound

**User Story:** As a guest with sound on, I want the lift to be heard, and as a guest with sound off I want silence.

#### Acceptance Criteria

1. THE Sound_Engine SHALL define four new synthesized cues: `roof-scrape`, `lift-jolt`, `scream` and `gate-rattle`, made from oscillators and generated noise, with no audio file.
2. THE Scare SHALL play `lift-jolt` as the car stops, `scream` as the face hits the gate and `gate-rattle` as the gate opens.
3. THE cues SHALL play only when sound is on and audible, through the existing `play` of `useSound` (which already stays silent at Lights On, when muted and when the document is hidden).
4. WHEN the Scare ends early, THE Confirmation_Page SHALL dispatch no cue that had not yet played.
5. THE cues SHALL each disconnect every node they create when they end, and stay under the existing master cap.

### Requirement 8: Lights On

**User Story:** As a guest at Lights On, I want a plain booking page, so that nothing moves or sounds.

#### Acceptance Criteria

1. WHILE the Fright_Level is Lights On, THE Confirmation_Page SHALL render no Lift_Scene and no Scare, play no lift cue, and run no animation.
2. WHILE the Fright_Level is Lights On, THE Confirmation_Page SHALL show the same Waiting_Notice, Failed_Notice and Deed words as at Witching Hour.

### Requirement 9: Removal, docs and checks

**User Story:** As the owner, I want the ferry gone and the rules and records kept in line, so that the repo stays coherent.

#### Acceptance Criteria

1. THE ferry component, its CSS and its tests SHALL be removed, and nothing under `src/` or `e2e/` SHALL reference `data-part="ferry"`.
2. THE steering SHALL record the new cues in the `copy-voice.md` cue table, the lift in its terms table, and an amendment note in `night-desk-design.md` that aligns its scenery and "at every level" bullets with the 2026-12-01 scare rule in `product.md`.
3. `docs/asset-licences.md` SHALL list the four new cues as synthesized.
4. `.kiro/steering/status.md` SHALL get a short section for this work and `docs/kiro-log.md` one line.
5. `npm run typecheck` and `npm run lint` SHALL be clean, and `npm test` SHALL pass.
6. `e2e/payment-flow.spec.ts` and `e2e/stripe-payment.spec.ts` SHALL pass at both levels with zero serious or critical axe violations, including a check that the Deed is in the DOM and announced while the Scare plays and that Lights On shows no Lift_Scene. (amended 2026-12-01, owner): the happy path runs as it really runs, with no faked waiting read: Pay, an instant confirmation, and the Scare at Witching Hour with the Deed focused and announced under it; a key ends it; a confirmation opened without a Pay_Press does not scare; the waiting Lift_Scene fills the viewport and the header controls stay reachable.
7. (amended 2026-12-01, owner) The scare cap SHALL read 2.5 s wherever it is stated: this spec, the "Scenery" and "fright levels" amendments in `night-desk-design.md`, and `product.md` if it states a duration.
