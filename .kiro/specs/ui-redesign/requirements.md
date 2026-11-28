# Requirements Document

## Introduction

The UI redesign carries the owner's second UAT pass (2026-11-21) into the code. The search door, the guest ledger and the payment page read as too standard, the hall sat on an empty mouth while availability loaded, the walk into a room did not line up with the door that was opened, and the owner asked for Dusk to go and for Lights On to be hidden in plain sight. Seven options were picked in the artifact `https://claude.ai/artifact/5fvCMUhAP9GtqFASFKQuHy`. The plan that orders the work is `docs/plans/2026-11-21-ui-redesign-plan.md`; this spec is the written form of it, with workstreams W1 to W5 that separate engineers can own.

Requirement IDs are `R07.x.y` and property IDs `P07.n`. Each requirement names its workstream in square brackets: `[W1]` to `[W5]`. There is no handoff brief for this spec; the plan and the owner's rulings are the source.

The owner's picks, as built here:

| Area | Pick | Workstream |
|---|---|---|
| Fright levels | Dusk removed. Two levels: Lights On and Witching Hour (the default). | W1 |
| Lights On control | A lamp on the dot of the i in "Night Desk", hidden in plain sight, still a real button. | W1 |
| Search door | A, talking board: a planchette spells the destination, moons for nights, candles for guests. | W2 |
| While the hall searches | B, light under the doors: feet shadows pass the thresholds, a door stays warm when its hotel has rooms. | W3 |
| Hall into room | A, one camera, one move: walk, turn to the door's side, the leaf swings, push through into lamplight. | W3 |
| Between later pages | F, hands on the glass: bloody prints, then a smear wipe to the next page. | W4 |
| Guest details | D, signed in blood: entries written in running blood, hold a thumb to sign. | W4 |
| Blood look | D1, thick and slow (canvas plus an SVG goo and specular filter). | W4 |
| Payment, confirmation, email | Follow the signed-in-blood motif. | W4 |

Owner rulings (2026-11-21): Dusk is removed and full Witching Hour is the default; Lights On stays reachable but its control is hidden in plain sight; steering, specs and guard tests may be amended where a pick needs it, with every change listed ("Rules changed" below); payment, the confirmation page and the confirmation email follow the signed-in-blood motif.

Owner decisions (2026-11-21):

1. Confirmation page and email: design now, wire in phase 2. This spec builds the Deed of stay page and the HTML email template, viewable in `/gallery` and through a fixture-only "booked" demo. Real booking and sending connect when payment lands (Nov 27).
2. Bundle budget: if the board still overshoots after its costume loads as its own chunk, initial JS rises from 200 KB to 215 KB gzip (`scripts/check-bundle-size.mjs`).

Out of scope: taking payment, the book call, the real confirmation route behaving on a real booking, sending the real email (phase 2); any change to the Worker, the partner API or `shared/` contracts other than the new email template module; any change to `ledger-form.ts` or the stay API calls; new accounts or storage of guest details; the owner's phase 2 night porter.

## Rules changed

These amendments are made on purpose and are recorded in steering as "(amended 2026-11-21, UI redesign)". Each is listed in the final report of the build.

1. Three fright levels become two. Dusk and its tokens are removed from `src/theme/` (needs `THEME_CHANGE_APPROVED=true`; the plan treats the owner's "amend as needed" as that approval for the items listed here).
2. `--nd-blood-wet` is allowed in `src/components/blood/` and in the ledger, payment and confirmation features, for blood drawn as a mark (a running line, a print, a drip). Running body text still never uses it.
3. Copy voice: the gore ban narrows to "no wounds on people, no faces, no threats to the guest". Blood and morgue-adjacent dry jokes are allowed in words. No shouting stays.
4. 44 px target rule: a documented exception for the hidden lamp (24 px hit area, with the keyboard path first-class and the control reachable in the tab order from the first stop).
5. Motion audit: canvas animation is allowed in `src/components/blood/` only, still gated by the motion level. Every other canvas, and the raked marks, stay banned (R02.8.17 stands).
6. Imagery: blood may be written, run and smeared as an interface material (entries, prints, page turns), not only as scenery marks. It is never on a person, never a face, and never over a hotel's photograph or text.
7. "No page morph" (property-and-key-rack) stays true. The walk-in is no longer an overlay copy of the door over the room page; it is the hall's own camera move, and the route changes under it.

## Glossary

- **Fright_Level**: `lights-on` or `witching-hour`. Stored in `localStorage` under `nd-fright`, mirrored as `data-fright` on `<html>`.
- **Brand_Lamp**: The `brand-lamp.tsx` component: "N", a dotless i, a real `<button>` over the tittle, then "ght Desk". Replaces `FrightDial` in the header.
- **Talking_Board**: The search door's costume: an SVG arc of letters with a planchette that glides to each typed letter of the destination, and the matches along its bottom edge (`src/features/search/board/`).
- **Moon_Calendar**: The stay-dates calendar with each day drawn as a moon, days inside the range darkened.
- **Candelabra**: A guests control dressed as candles: tall per adult, tapering per child, one candelabra per room.
- **Waiting_Doors**: The six shut doors the hall shows from Knock until the first hotel lands (`waiting-doors.tsx`).
- **Threshold_Strip**: The strip of light under a door. Warm when that door's hotel has arrived.
- **Walker**: The pair of feet shadows that crosses the Threshold_Strips while the hall searches.
- **Hall_Stage**: The pathless layout route around `/results` and `/hotel/:id` that keeps the hall mounted, frozen, for the length of the camera move.
- **Camera_Walk_In**: The one continuous hall move: walk to the door, yaw toward its side, the leaf swings, push through into lamplight. Replaces the `walk-in.tsx` overlay except as a fallback.
- **Blood_Engine**: The pure, seeded drip simulation in `src/components/blood/blood-engine.ts`: bead, stick-slip, merge, sheet, drain.
- **Blood_Canvas**: The canvas plus one SVG filter that draws the Blood_Engine's frames.
- **Page_Turn**: The hands-on-the-glass transition (`page-turn.tsx`): up to four prints, a smear wipe, navigation while covered.
- **Terms_Of_Residence**: The guest ledger sheet, reworded (plain meaning "Guest details").
- **Hold_To_Sign**: The thumbprint button that replaces Continue to payment on the ledger at Witching Hour.
- **Deed_Of_Stay**: The booking confirmation page and the same words in the HTML email.
- **Booked_Demo**: The fixture-only "booked" stay used to show the Deed_Of_Stay in `/gallery`. (amended 2026-11-22, owner feedback: also the base of the demo confirmation reached by "Skip payment (demo)", filled with that stay's real details, R07.9.12, R07.10.12.)
- **Motion_Flag**: `full` or `reduced`, from `useFrightView().motion`. (amended 2026-11-22, owner ruling: "ignore the OS setting, always animate") The flag follows the level alone: `reduced` at Lights On, `full` at Witching Hour, whatever `prefers-reduced-motion` says. Wherever a criterion in this spec says "reduced motion" or "under reduced motion" it means the Motion_Flag is `reduced`, which is now only at Lights On; the operating system's setting never selects it. Lights On is the documented way to stop the motion.
- **Scenery_Flag**: `none` at Lights On, `changing` at Witching Hour (no `still` value remains).

## Requirements

### Requirement 1: Two fright levels [W1]

**User Story:** As a guest, I want the house at full strength by default and a plain version one click away, so that the costume never costs me a booking.

#### Acceptance Criteria

1. THE SYSTEM SHALL define exactly two Fright_Levels, `lights-on` and `witching-hour`, in `FRIGHT_LEVELS` (`src/theme/tokens.ts`), with `DEFAULT_FRIGHT_LEVEL` equal to `witching-hour`. [R07.1.1]
2. WHEN the stored value is `dusk` THE SYSTEM SHALL read it as `witching-hour` and write `witching-hour` back on the next `setFrightLevel`; no other unknown value is accepted (`isFrightLevel` stays strict, the migration is in `resolveLevel`). [R07.1.2]
3. (amended 2026-11-22, owner ruling: "ignore the OS setting, always animate") WHEN there is no stored value THE SYSTEM SHALL start at `witching-hour` with full motion, whether or not `prefers-reduced-motion: reduce` matches; the operating system's setting is not read at all. The earlier rule "reduced motion still starts at lights-on" is withdrawn. [R07.1.3]
4. THE SYSTEM SHALL remove the Dusk token block and the `dusk` motion profile: `:root` values are the Witching Hour values, `data-fright="lights-on"` overrides them, with its `data-motion="reduced"` block (written only at Lights On; amended 2026-11-22, the `@media (prefers-reduced-motion: reduce)` block is removed). `motionByLevel` has two keys and `reducedMotion` is removed. [R07.1.4]
5. THE SYSTEM SHALL map presentation as: Lights On is `plain` with scenery `none` and motion `reduced`; Witching Hour is `full` with scenery `changing` and motion `full`, always (amended 2026-11-22, owner ruling: no longer `reduced` under the operating system's reduced-motion setting; `viewOf`, `profileOf` and `resolveLevel` take the level only). The `still` scenery value and every branch on it are removed. [R07.1.5]
6. THE SYSTEM SHALL remove the dusk gains from the sound state: Lights On is silent, Witching Hour keeps its cue and bed gains, and the sound default is on after the first gesture at Witching Hour. [R07.1.6]
7. THE SYSTEM SHALL keep Witching Hour's page touches (`src/app/witching-hour.css`) and the hall's creep as the default presentation, still branching on the scenery flag only. [R07.1.7]

### Requirement 2: The hidden brand lamp [W1]

**User Story:** As a guest who wants the plain list, I want a control I can find, and as a guest who does not, I want the header to stay the house's name.

#### Acceptance Criteria

1. THE SYSTEM SHALL replace `FrightDial` in the Shell header with `BrandLamp`, which renders the name "Night Desk" as "N", a dotless i, then "ght Desk", with a real `<button>` positioned over the tittle of the i. The name stays one text string for assistive technology; the drawn letters are decoration. [R07.2.1]
2. THE BrandLamp button SHALL have the accessible name "Lights on, plain list, no motion" (amended 2026-11-22: the name says the lamp also stops the motion, since it is the documented way to) while the level is `witching-hour` and "Lights off, the hall" while it is `lights-on`, no `aria-pressed` (the name already says the next action, so a pressed state would be read as "Lights off, the hall, pressed"), and a visible focus ring from the base `:focus-visible` rule. [R07.2.2]
3. THE button SHALL be a real, focusable `<button>` in DOM order after the brand text and before the Sound control, activated by Enter, Space and pointer, with a hit area of at least 24 by 24 px. [R07.2.3]
4. THE dot SHALL be dim at `witching-hour` and bright at `lights-on`; the state is also carried by the accessible name (and the `data-on` styling hook on the button), never by the dot alone. [R07.2.4]
5. WHEN the button is activated THE SYSTEM SHALL call `setFrightLevel` with the other level and move no focus. The boundary allowance for writing `data-fright` moves from `fright-dial.tsx` to `brand-lamp.tsx` (`src/theme/fright-boundary.test.ts` updated). [R07.2.5]
6. THE lamp SHALL be the one documented exception to the 44 px target rule (Rules changed 4); every other control keeps `--nd-target-min`. The axe run at both levels SHALL report no target-size or name violation for it. [R07.2.6]
7. THE SYSTEM SHALL delete `fright-dial.tsx` and its header styles that no other control uses; the sound toggle copy "Silent at Lights On. Choose Dusk or Witching Hour for sound." is reworded to name the lamp instead. [R07.2.7]
8. THE header SHALL keep the Sound control visible at both levels. The "Lights On" note shown on a phone is kept or replaced by the lamp's own state, whichever the Shell test pins. [R07.2.8]

### Requirement 3: Talking board search door [W2]

**User Story:** As a guest, I want the search door to feel like something is answering me, with every real control still there.

#### Acceptance Criteria

1. THE search door SHALL draw a Talking_Board: an SVG arc of the letters A to Z and the digits 0 to 9, a planchette, and the destination's matches along the bottom edge. It is decoration over the real Combobox, which keeps its own text, role and keyboard behaviour. [R07.3.1]
2. WHEN the guest types in the destination THE planchette SHALL glide to each typed letter in order (transform only), at most one letter per 120 ms; letters outside the board (spaces, punctuation, accents) are skipped, as in `RakedText`. [R07.3.2]
3. THE board SHALL draw at most the first 12 characters of the destination (the raked limit), and SHALL be `aria-hidden`. A typed field always shows exactly what the guest typed in plain type. [R07.3.3]
4. THE stay dates SHALL be chosen in a Moon_Calendar: the UI SDK `Calendar` in range mode inside the existing `DatePicker` content, each `CalendarDay` drawn as a moon, days inside the range darkened (`inRange`), with the number of nights typeset beside it. The date inputs, their typing, the open-on-focus behaviour and `openDatePickerKeepingFocus` stay. [R07.3.4]
5. THE moon calendar SHALL keep the SDK's keyboard model (arrows, Page Up and Page Down, Home and End, Enter and Space to pick, Escape to close) and every day's accessible name; the moon is drawn as an `aria-hidden` child. [R07.3.5]
6. THE guests control SHALL be dressed as a Candelabra: one per room, a tall candle per adult, a tapered candle per child, flames still. The real `NumberInput` with its steppers stays; candle count equals the value, to the existing maximums (adults 1 to 6, children 0 to 4, rooms 1 to 4). [R07.3.6]
7. THE other controls (`CheckboxGroup` for stars, `Select` for sort, the child age fields) SHALL stay real controls. Stars are pricked into a corner of the door as a decoration that mirrors the checked stars, and sort is set as corner words beside the `Select`. [R07.3.7]
8. THE search form's draft, validation and submit SHALL be unchanged: `form-draft.ts`, `search-request.ts`, `search-url.ts` and every API call are not edited. [R07.3.8]
9. WHERE the Motion_Flag is `reduced` THE board SHALL jump the planchette to the last letter with no glide, and the moons and candles are still. At Lights On the door is the plain boxed form (no board, no moons, no candles). [R07.3.9]
10. THE board costume SHALL load without delaying the fields: plain SVG, no library. IF the initial JS budget is exceeded THEN the costume (`board/`) loads as its own chunk after first paint and the fields work before it arrives; only if that still overshoots may the budget rise to 215 KB gzip (Owner decision 2). [R07.3.10]
11. THE door SHALL keep its accessible names: "Knock, search hotels", the plain labels of every field, and the page's `h1`. [R07.3.11]

### Requirement 4: The hall waits with light under the doors [W3]

**User Story:** As a guest who has pressed Knock, I want the hall to show me it is working, not a dark mouth.

#### Acceptance Criteria

1. WHEN a search starts (the run is `searching` and holds no hotel) THE hall SHALL show six shut Waiting_Doors at once, three on each side, each with a Threshold_Strip, in place of the empty mouth. [R07.4.1]
2. THE Walker SHALL cross the Threshold_Strips as a pair of feet shadows moving by `transform` only, paced by a new `progress` prop (0 to 1) on `HallProps`, supplied from `run.progress`; with no progress it still walks at the ambient pace. [R07.4.2]
3. THE number of warm strips SHALL equal `min(hotels.length, 6)`: a strip stays warm once its hotel has arrived, and never goes cold within a run. The warm strip count is data: it is the number of hotels received. [R07.4.3]
4. THE status line SHALL read "Checking the rooms. N hotels have answered." (singular "1 hotel has answered", "No hotels have answered" at zero), as text, announced politely, with `N` equal to the hotels received. [R07.4.4]
5. WHEN the first hotel arrives THE Waiting_Doors SHALL become the real doors without a cut: the same elements, the same positions, the first door taking its hotel's blade sign. [R07.4.5]
6. WHILE the run is `searching` THE figure's creep SHALL stay off; it starts when the run is complete, as before. [R07.4.6]
7. WHEN sound is on THE hall SHALL play one soft cue per arriving hotel (the new `door-tap`, one thud at low level), at most one per 300 ms and none at Lights On. The `door-knock` for search complete is unchanged. [R07.4.7]
8. WHERE the Motion_Flag is `reduced` THE Waiting_Doors SHALL show their strips warm or cold with no Walker; at Lights On there is no hall, and the flat list's existing "Searching for hotels" progress stays. [R07.4.8]
9. THE Waiting_Doors SHALL be scenery plus the data above: `aria-hidden`, never focusable, never over the status line or the controls. The Walk on, Step back and Open the door controls keep their current disabled states until a hotel exists. [R07.4.9]

### Requirement 5: Camera walk-in [W3]

**User Story:** As a guest who opens a door, I want to walk through that door, not watch a copy of it.

#### Acceptance Criteria

1. THE router SHALL gain a pathless layout route (the Hall_Stage) around `/results` and `/hotel/:id` that keeps the hall scene mounted while the room route renders, frozen, `inert` and `aria-hidden`, for the length of the move only. [R07.5.1]
2. `use-open-door.ts` SHALL still hold the run, emit the `DoorOpened` signal and navigate synchronously, in that order and without awaiting anything; a second open is ignored. [R07.5.2]
3. THE hall SHALL then play one camera move: walk to the opened door, set `--hall-yaw` toward the door's side (sign from `doorSideOf(index)`), set `--hall-push` on the eye transform, swing the leaf (`data-opening`), and fill with lamplight; the room page rises out of that light. Transform and opacity only. [R07.5.3]
4. THE whole move SHALL take at most 1.6 s (`WALK_IN_MAX_MS`), with the same phase split as today (`walkPhases`), and SHALL end by removing the frozen hall and moving focus to the room's `h1`. [R07.5.4]
5. WHEN "Back to the hall" is pressed and the page was reached from the hall THE move SHALL play in reverse, and the hall SHALL restore the held run at the door the guest came through with focus on that door's control (R04.12.4). [R07.5.5]
6. WHEN there is no held hall (a direct load, a reload, a shared link) or history navigation is back or forward THE room SHALL show with no move, and the `walk-in.tsx` portal overlay SHALL remain only as the fallback for a PUSH from a hall that has already unmounted. [R07.5.6]
7. WHERE the Motion_Flag is `reduced` THE move SHALL be a cut. At Lights On there is no hall and the page changes as it does now. [R07.5.7]
8. THE performance contracts in `e2e/performance.spec.ts` SHALL hold unchanged: the hall track transitions `transform` within 100 ms of Walk on, the held run restores within 300 ms, and `[data-slot="walk-in"]` is gone within 3 s (the selector is renamed in the test only if the element is renamed). [R07.5.8]
9. THE frozen hall SHALL not issue a request, run a timer other than the move, play a cue or hold focus; mounting it SHALL NOT delay the room page's first paint. [R07.5.9]

### Requirement 6: The blood engine [W4]

**User Story:** As the operator, I want one blood that every page can use, that is deterministic to test and never runs when it should not.

#### Acceptance Criteria

1. THE SYSTEM SHALL provide `src/components/blood/blood-engine.ts`, a pure module that simulates drips: a bead forms, runs with stick-slip, merges with another bead it meets, spreads as a sheet, and drains. Given the same seed, config and step count it returns the same frames. [R07.6.1]
2. THE engine SHALL take its randomness from an injected seeded generator and its time from the caller's step; it reads no clock, no DOM and no `Math.random`. [R07.6.2]
3. THE `Blood_Canvas` SHALL draw the engine's frames on one canvas through one SVG filter (goo and specular), with colours read from `--nd-blood`, `--nd-blood-wet` and `--nd-blood-dry` through computed style and CSS `var()`; no colour literal appears in the component. [R07.6.3]
4. `use-blood.ts` SHALL run the simulation only while the Motion_Flag is `full` and the document is visible, with one animation frame loop per canvas, stopped on unmount and on `visibilitychange` hidden. WHERE the Motion_Flag is `reduced` it SHALL draw nothing animated: the final dry state is drawn once, or nothing where the surface has a static form. [R07.6.4]
5. THE engine SHALL cap the number of live beads (a named constant) and the canvas SHALL be sized to its box at the device pixel ratio, capped, so a long page cannot grow the cost. [R07.6.5]
6. THE canvas SHALL be `aria-hidden`, `pointer-events: none`, below content (`--nd-z-scenery`) and never over a control or a hotel's photograph; it is absent at Lights On. [R07.6.6]
7. THE blood SHALL never take a face, a wound or a body: its shapes are beads, runs, sheets, prints and smears only. [R07.6.7]
8. Canvas animation SHALL exist only under `src/components/blood/` (Rules changed 5). A test SHALL fail if `getContext("2d")` or `requestAnimationFrame` appears under `src/` outside that folder and the existing allowances. [R07.6.8]

### Requirement 7: Hands on the glass [W4]

**User Story:** As a guest moving through the booking, I want each step to feel like passing through the house, without ever waiting on it.

#### Acceptance Criteria

1. THE SYSTEM SHALL provide `page-turn.tsx` in `src/components/blood/`, wrapping the three moves room to guests (`/hotel/:id` to `/ledger/:stayId`), guests to payment (`/ledger/:stayId` to `/payment/:stayId`) and payment to confirmation. [R07.7.1]
2. THE Page_Turn SHALL draw up to four prints, reusing the hall's handprint path (`handprint()` in `hall-scenery.tsx`, moved to a shared module under `src/components/`), then a smear wipe to the next page; it takes about 1.4 s in total and flashes nothing more than once per second. [R07.7.2]
3. THE navigation SHALL happen while the screen is covered, and SHALL NOT wait for the animation to start: the route change is requested at the same moment as before, and the cover only delays the paint of the new page by at most the cover's own time. [R07.7.3]
4. WHEN sound is on THE Page_Turn SHALL play the new `hand-slap` cue once per print, at most one per 300 ms. [R07.7.4]
5. WHERE the Motion_Flag is `reduced`, or at Lights On, THE Page_Turn SHALL be a cut: no cover, no prints, no cue. [R07.7.5]
6. THE cover SHALL be `aria-hidden`, `inert`, never take focus and never cover content while it is not playing; after it, focus is on the new page's heading as for every scene change. [R07.7.6]
7. THE Page_Turn SHALL never block or fake the booking: it ends on a timer cap whatever the page does, a failed step shows its error as it does now, and a press while it plays is not swallowed (a second press is ignored only where the step itself already ignores it). [R07.7.7]
8. THE prints and the smear SHALL not cross a hotel's photograph or text beyond the cover moment; the cover is a whole-screen layer, not an image drawn over a photo. [R07.7.8]

### Requirement 8: Signed in blood, the ledger [W4]

**User Story:** As a guest, I want the form to be a document I sign, and I want it to be as fast and as clear as any form.

#### Acceptance Criteria

1. THE ledger sheet SHALL be reworded Terms_Of_Residence with the plain meaning "Guest details" kept beside it (the plate keeps "Sign the ledger" as its costume line, the sheet heading becomes "Terms of residence"). [R07.8.1]
2. EACH `LedgerField` SHALL keep its `Input` or `Select` and every attribute it has now (label, description, error, `autocomplete`, `aria-invalid`). The typed text SHALL also be rendered in blood above it, with drips from the letters, as an `aria-hidden` echo; the field itself shows exactly what the guest typed in plain mono type. [R07.8.2] (amended 2026-11-22, ledger and payment layout: the echo is no longer a separate line above the control. The guest's value is written in blood on the entry's own ink rule, where the real control sits, with drips running down from its letters; at Witching Hour the control's own glyphs are made clear so the blood is the one thing drawn in that place, and at Lights On and under forced colours the control's own ink text is the entry. The control keeps its hit area, focus ring, caret, name and every attribute. See criteria 12 to 18.)
3. THE party's other members SHALL be shown as "With" lines (for example "With Adult 2", "With Child 1, age 7"), read-only, as the party list is today. [R07.8.3] (amended 2026-11-22, ledger and payment layout: the lead guest is the Name entry and is no longer repeated in the party list; each other member is one "With" entry in ink, since the lead guest wrote nothing for them.)
4. THE Continue to payment control SHALL become the Hold_To_Sign button at Witching Hour: a thumbprint that fills while held for `SIGN_HOLD_MS` (about 900 ms), then runs the same continue path as today (check the lead guest's lines, save, prebook). A pointer or touch release before the end cancels and signs nothing. [R07.8.4]
5. WHEN the button is activated by Enter or Space, or by a click that is not a pointer hold (assistive technology), THE SYSTEM SHALL sign at once with no hold; the keyboard path is first-class and as fast as a plain Button. `aria-describedby` SHALL explain "Hold to sign, or press Enter or Space". [R07.8.5]
6. THE accessible name SHALL begin with the visible words and then give the plain meaning, for example "Sign, continue to payment" (WCAG 2.5.3). The button keeps `data-agent-confirm` semantics where it has them, returns the Promise from its handler, and shows the pending state "Checking the price and the room" as now. [R07.8.6]
7. THE pen stroke and the ink blot SHALL be replaced by blood equivalents: an accepted line gets a blood underline (the `pen-scratch` cue still plays through `createPenGate`), an invalid line gets a blot in `--nd-ember` text with the words carrying the error, never colour alone. [R07.8.7]
8. WHERE the Motion_Flag is `reduced`, the blood in the ledger SHALL be still (typed text echoed in dried blood, no drips, no running), the thumb fill is replaced by an immediate sign on activation, and the page works at once. At Lights On the ledger is today's plain ink sheet and a plain Continue button. [R07.8.8]
9. `ledger-form.ts`, the shared rules, the stay API calls and the data sent SHALL be unchanged: only the lead guest's title, names and email are sent, others `type`, `room`, `age`. [R07.8.9]
10. Money, dates, deadlines and policy terms on the page SHALL stay typeset in ink, never in blood. Blood may appear only on guest-typed entries and the sign control. [R07.8.10]
11. Contrast: the blood echo is a decoration over a field that has its own legible text; the real text is `--nd-ink` on parchment at 4.5:1 or better, and the echo's drawn colour meets 3:1 against parchment. [R07.8.11] (amended 2026-11-22, ledger and payment layout: at Witching Hour the control's own glyphs are clear and the echo draws them, so the echo's colour carries the reading. Its dried colour `--nd-blood` is about 8:1 on parchment and its wet colour about 5:1; both clear the 4.5:1 text bar, so the entry is legible while wet and dry. At Lights On the control's own `--nd-ink` text is the entry.)
12. (amended 2026-11-22, ledger and payment layout, the owner's pick option D "Signed in blood", which replaces the standard boxed form of the 2026-11-21 UAT) THE ledger SHALL be one parchment sheet, a short contract: its heading "Terms of residence" (plain meaning "Guest details") in small capitals over a heavy ink rule, then no separate boxed form chrome. The stay summary MAY stay beside it (below 45rem, as the pinned bar) but SHALL be small and SHALL NOT dominate the sheet. [R07.8.12]
13. (amended 2026-11-22) THE sheet SHALL open with one sentence in the hotel's voice built only from the held stay's real facts (its room, hotel and nights): "The undersigned takes <room> at <hotel> for <n> nights and agrees to the house rules, which are few and are enforced." A fact the stay does not hold (no hotel name, no room name) is left out and never invented. The same sentence opens the payment sheet (R07.9.7). [R07.8.13]
14. (amended 2026-11-22) THE entries SHALL be rows, each a two-column grid: a small mono uppercase label on the left ("Name", "Letters to", "With") and the value on the right sitting on a 1px ink rule. Title, given name and family name are the one Name row; the email is "Letters to"; each other party member is a "With" row. Each control keeps a full accessible name that begins with its row's visible label and then the field's own label ("Name: Given name", "Letters to: Email address"), with the word "required" (WCAG 2.5.3). An empty rule shows the field's own name and "(required)" as a faint `aria-hidden` caption. The rows are a decorated reading of the same real controls: `ledger-form.ts`, validation and the data sent are unchanged. [R07.8.14]
15. (amended 2026-11-22) AT Witching Hour THE value SHALL be written in blood (display face, bold, large for the name and smaller for the email), with drips from its letters that run into the gap below the rule and never over other text, and an accepted line SHALL be inked along its rule in blood. UNDER reduced motion the same value is drawn still, in dried blood, with no canvas and no drips. AT Lights On the same rows stand in plain ink, mono, with no echo, drips, underline or print. [R07.8.15]
16. (amended 2026-11-22) THE foot SHALL be a thumbprint hold-to-sign control: a drawn print of concentric ridges that forms in blood while held (a clip, never a width), with the words "Press and hold your thumb here to sign and go to payment" beside it (under reduced motion: "Press your thumb here to sign and go to payment"). It SHALL stay a real button: Enter or Space signs at once, a click that is not a pointer hold signs at once, its name begins "Sign" and it is described by "Hold to sign, or press Enter or Space" (and the held note while held). Nothing about the hold, the gate, the sound cue or the continue path changes. [R07.8.16]
17. (amended 2026-11-22) AN error SHALL appear as a dried-brown note in the margin under its entry, never as red or ember text under a box: italic, a bar on its inner edge, hung out into the label column, in the colour `--note` (a mix of `--nd-blood-dry` and `--nd-brass-dim`, about 9:1 on parchment), with the words carrying the error and what to do. The rule of an invalid line is dashed in the same colour. The blot of R07.8.7 is retired; section and action problems use the same note style. [R07.8.17]
18. (amended 2026-11-22) Typeset money, dates, terms and the stay summary SHALL never be in blood (R07.8.10 unchanged). `--nd-blood-wet` stays allowed in `src/features/ledger/` only as a stroke (the print's fill) and in `src/components/blood/` for the echo and the drips; the token lint's mark rule is unchanged. [R07.8.18]
19. (amended 2026-11-22, owner feedback: "display the entered guest name in a written-in-blood script") AT Witching Hour THE lead guest's Name row (title, given name, family name) SHALL be written in a handwritten script in blood: the self-hosted face Night Desk Blood Script (`--nd-font-script`, a subset of Meddon renamed under the SIL OFL 1.1, one weight, never synthesised, its `@font-face` declared only with the blood components so it loads with the pages that sign a name), run through an SVG blood ink filter (a soaked edge, strokes pooled through the same goo threshold as the canvas, and the lamp's specular sheen while wet, gone once dry) with the canvas drips from its letters. The real control takes the same face with its glyphs clear, so the caret stands under the blood; it stays the accessible control. The email stays in the display face. Under reduced motion the script is dried with no sheen and no canvas; at Lights On and in forced colours the control's own text is the entry, in mono or the display face. The same script signs the name on the payment page (R07.9.11) and on the Deed (R07.10.11). This criterion replaces "display face, bold" for the Name row in R07.8.15. [R07.8.19]
20. (amended 2026-11-22, owner feedback: "can the press your thumb be an actual thumb press?") THE hold-to-sign control SHALL show a real thumb press: at rest a thumb pad's print (a whorl that flattens into arches towards the joint, worn and forked, drawn in SVG from a seeded pure generator, `thumb-ridges.ts`), and on pointer down a print of the same thumb presses in at the actual contact point, as wide as the contact the device reports (`PointerEvent.width`, `height`, a little wider, within a thumb's range) and as deep as its pressure (`PointerEvent.pressure`), where it reports them; a mouse or pen tip gets an average thumb pressed evenly. The paper dents and darkens under it, more the harder and longer it is pressed, and changes as the reported contact or pressure changes during the hold. While held, blood spreads from the whorl's core along the ridges over exactly `SIGN_HOLD_MS` (a clip and a stroke width, never a size). Released early, the thumb lifts and takes its print. Signed, it lifts and leaves a smudged print in blood on the sheet as the signature, with blood running from its foot at full motion only; a signature that does not go on to payment fades so the guest can sign again. Enter, Space and a click with no pointer sign at once and leave the print where the drawn one is; a reduced motion tap leaves it where it went down, still. The gate, its timing, the one activation path, the accessible name and `aria-describedby` are unchanged (R07.8.16). This criterion replaces "a drawn print of concentric ridges that forms in blood" in R07.8.16. [R07.8.20]

### Requirement 9: Payment, countersigned [W4]

**User Story:** As a guest, I want the payment page to read as the same contract, with the money exactly as clear as before.

#### Acceptance Criteria

1. THE payment page SHALL show the same Terms_Of_Residence sheet as a contract the guest has signed and the desk countersigns: the lead guest's name as signed, a countersignature line, the stay summary, the closet and the curse clause, as they are today. [R07.9.1]
2. THE "Pay the ferryman" control SHALL stay present and inactive (`aria-disabled`, focusable, announced, the note "Card payment opens in the next release" linked by `aria-describedby`), with its accessible name and `data-agent-confirm` unchanged. A press does nothing. [R07.9.2] (Amended 2026-11-25, payment spec: the control is live when the stay's payment mode is `test-balance` or `stripe-test` and stays inactive, with this note, only for `none`. This line is superseded.)
3. THE total, the price lines, the dates, the deadlines and the cancellation terms SHALL stay typeset in ink, never in blood (R07.8.10). [R07.9.3]
4. THE page SHALL keep every behaviour of `payment-page.tsx`: the hold badge, the price-shift handling through `StayGate`, `ChangeDetails`, the judge notice and the `PaymentProvider` seam. [R07.9.4]
5. WHERE the Motion_Flag is `reduced` or at Lights On, the countersignature SHALL be drawn once, still (Witching Hour) or absent (Lights On). [R07.9.5] (amended 2026-11-22, ledger and payment layout: at Lights On the two lines of words, "Signed by the lead guest" and "Countersigned by the night desk", stand in plain ink with nothing drawn, so the sheet keeps the same structure at both levels.)
6. THE step from payment to confirmation SHALL be a cut in phase 1: no navigation inside the app leads from payment to the confirmation, and a hosted checkout leaves and returns by full page loads that end any in-memory Page_Turn. The payment page SHALL therefore cover only a hand-off that stays in the app (`staysInApp`, false for every phase 1 provider), under the motion preference as it is when the provider's start arrives. The Page_Turn into the confirmation SHALL be played by the confirmation route itself on a verified return from the provider in phase 2, and is not reachable in phase 1 except through the Booked_Demo. [R07.9.6]
7. (amended 2026-11-22, ledger and payment layout, the owner's pick option D: "the same contract sheet, now countersigned") THE payment page SHALL open with the same sheet as the ledger: the heading "Terms of residence" (plain meaning "Your stay and its terms") over a heavy ink rule, then the same sentence of contract built from the stay's own facts (R07.8.13). [R07.9.7]
8. (amended 2026-11-22) THEN the guest's entries SHALL follow as the same label-and-value rows ("Name", "Letters to"), in dried blood at Witching Hour (display face, bold, on a 1px ink rule) and in plain mono ink at Lights On. They are real text, not an `aria-hidden` echo, so they read, select and scale as any value does. A value the ledger did not hold says "Not recorded" in plain ink. THEN the stay, the total, the closet, the curse clause and `ChangeDetails` follow in normal type; every amount keeps its exact decimals. [R07.9.8]
9. (amended 2026-11-22) AT the foot of the sheet, the guest's thumbprint (the ledger's print, dried, still) SHALL stand beside the countersignature: "Signed by the lead guest" under the print, and to its right "Countersigned by the night desk" over the desk's own mark on a rule. The fare (the hold, the total, Pay and its note) stays beside the sheet, small, and pinned to the bottom edge on a phone; Pay stays inactive. [R07.9.9]
10. (amended 2026-11-22, owner feedback: "the payment page needs a much creepier overhaul") THE payment page SHALL be a distinct page in the same signed-in-blood family, a leaf of the hotel's old book of accounts read by candlelight, replacing the ledger's sheet of R07.9.7: its heading "The book of accounts" (plain meaning "Your stay and its price"), the same sentence of contract (R07.8.13), the guest's entries (R07.9.8, the name per R07.9.11), the stay as the account's particulars, the total as "Balance owing" (plain meaning "Total charged now") over a double rule in old blood, the closet and the curse clause, and at the foot the guest's thumbprint (the same thumb as the ledger's, dried, smudged) beside the desk's countersignature sealed in wax with blood running slowly from it (the canvas, full motion only). AT Witching Hour the room darkens at its edges and a candle's warmth wavers over the page (an ambient flicker that pauses with `--nd-ambient-state`), the paper is foxed and ruled with a double margin rule in old blood, and faint notes in an old hand come up in the wide margins (about the book and the house only, never the guest, money, a date or a term; `aria-hidden`; still and simply there at reduced motion; none on a phone). Money, dates and terms stay typeset ink with exact decimals; Pay stays present and inactive with its note (R07.9.2); at Lights On the page is the same structure in plain ink with nothing drawn. [R07.9.10]
11. (amended 2026-11-22, owner feedback) AT Witching Hour THE lead guest's name on the payment page SHALL be set in the blood script of R07.8.19, dried (no sheen), as real text under the blood ink filter: it reads, selects and scales as any value does. At Lights On it is plain mono ink. [R07.9.11]
12. (amended 2026-11-22, owner feedback: "mock the standard confirmation page skipping payment") WHILE the payment provider cannot take payment (phase 1), THE payment page SHALL offer "Skip payment (demo)" (accessible name "Skip payment (demo), show a demonstration confirmation"), a secondary control beside the fare, outside the bar pinned on a phone, described by a note that says it is a demonstration and that nothing is booked or charged. It SHALL make no request of any kind: it builds the Deed's props from the stay already on the page (the Booked_Demo with this stay's hotel, dates, guests, lead guest's name, total and cancellation terms; the booking code stays the demo's own) and goes to `/confirmation/demo` with them in the router's location state, under the Page_Turn at full motion (a cut at reduced motion and at Lights On). This amends R07.9.6 for the demo path only; Pay's hand-off is unchanged. [R07.9.12]

### Requirement 10: The Deed of stay, page and email [W4]

**User Story:** As a guest who has booked, I want a deed I can read and keep; as the operator, I want it designed before payment lands so that Nov 27 only connects it.

#### Acceptance Criteria

1. THE SYSTEM SHALL build a presentational `DeedOfStay` component in `src/components/deed/` that takes a plain props object (hotel name, dates, nights, party, lead guest name, total, booking code, cancellation terms, countersign state) and no stay or API type; the page, the gallery and the email share its words. [R07.10.1]
2. THE Deed SHALL read as a signed deed: heading "Deed of stay" with the plain meaning "Booking confirmation", the lead guest's name signed in blood, the desk's countersignature, and the booking code in mono. [R07.10.2]
3. THE hotel's name, dates, total and cancellation terms SHALL be typeset in type, never in blood, and taken only from the data (never invented); a count the data lacks is never shown. [R07.10.3]
4. THE SYSTEM SHALL provide a route page `/confirmation/:stayId` in `src/features/confirmation/` that renders the Deed from a `StayView` once phase 2 states exist, and in phase 1 renders only the not-found state for a real stay. [R07.10.4]
5. THE SYSTEM SHALL provide `shared/email/deed-email.ts`, a pure function that returns `{ subject, html, text }` from the same props: table layout, inline styles only, no script, no web fonts, no remote images, a 600 px column, an equal plain-text part, and every colour a literal (email clients take no CSS variables). The module lives outside `src/` so `lint:tokens` does not scan it, and a test pins that it contains no remote URL other than the booking link placeholder. [R07.10.5]
6. THE email's words SHALL follow `copy-voice.md`: the night staff voice, blood allowed in the signature line, no wounds on people, no faces, no threats to the guest, no shouting. Money, dates and terms are plain. [R07.10.6]
7. THE `/gallery` page SHALL show the Deed and the email (rendered in a sandboxed `iframe` with `srcdoc`, no scripts) from the Booked_Demo, with the rest of the gallery's sections. [R07.10.7]
8. THE Booked_Demo SHALL be fixture-only: it builds its props from invented data in `fixtures/` or a gallery module, makes no request, creates no stay and is unreachable outside `/gallery` and tests. No real hotel name appears (security.md). [R07.10.8]
9. THE confirmation Page_Turn and the countersign SHALL animate only at full motion; under reduced motion and at Lights On the Deed is still, plain ink for the guest's name at Lights On. [R07.10.9]
10. Sending the real email and reading a real booking SHALL NOT be built here; the template's function signature is the contract phase 2 connects to. [R07.10.10]
11. (amended 2026-11-22, owner feedback) THE Deed SHALL sign the lead guest's name in the blood script of R07.8.19 and seal the desk's countersignature in wax with blood running from it at full motion only (the payment page's seal, R07.9.10); the facts stay typeset. [R07.10.11]
12. (amended 2026-11-22, owner feedback: the demo confirmation) THE confirmation route SHALL show the Deed for a valid demo deed in its location state (R07.9.12), and only then: every field is checked; without one, a shared or opened `/confirmation/demo` link shows the not-found notice as any phase 1 confirmation link does. The demo SHALL never be mistaken for a booking: the Deed's heading's plain meaning is "Booking confirmation, demonstration", it carries a typeset stamp "Demonstration - not a booking" at every level, a note above it says nothing was booked or charged, the booking code is the demo's, and the page makes no request. Its heading takes focus; a link leads to a new search. This amends R07.10.4 and R07.10.8: the Booked_Demo is now also reachable through this path, with the stay's real details, still with no request, no stay change and no real booking code. [R07.10.12]

### Requirement 11: Sound [W1, W3, W4]

**User Story:** As a guest with sound on, I want each new thing to have a sound that matches what it means, and none to surprise me.

#### Acceptance Criteria

1. THE SYSTEM SHALL add the cues `hand-slap` (a print on the glass, built from `thud()`), `thumb-press` (the signing press) and `door-tap` (a hotel answered, one soft thud) to `SoundCue`, `CUES` and the cue lists in the tests and in the gallery's cue table, with plain meanings "Page turn", "Signed" and "A hotel answered". [R07.11.1]
2. THE cue ids SHALL be named for their function in `copy-voice.md`'s table, and the gallery SHALL list them. [R07.11.2]
3. THE engine's mute, level gains and 300 ms gap SHALL apply to the new cues unchanged; Lights On is silent. [R07.11.3]
4. THE new cues SHALL start no audio of their own: while the engine is locked or unavailable a cue is dropped, as the existing cues are. [R07.11.4]

### Requirement 12: Constraints on every workstream [W1-W5]

**User Story:** As the operator, I want the redesign held to the same rules as everything else.

#### Acceptance Criteria

1. THE SYSTEM SHALL keep the flat list and keyboard path complete at both levels; every new costume sits over a real control and never blocks or slows the booking. [R07.12.1]
2. THE SYSTEM SHALL use tokens only in `src/` (colour, spacing, radius, font, duration); the hall's geometry constants stay in their module. `npm run lint:tokens` passes. A token that is missing goes to `docs/handoff/token-requests.md` with a `TODO(token)` comment. [R07.12.2]
3. THE SYSTEM SHALL animate `transform` and `opacity` only, except inside `src/components/blood/` where the canvas draws; every ambient layer pauses when the document is hidden and no more than one continuously animating full-viewport layer exists. [R07.12.3]
4. THE SYSTEM SHALL pass axe with zero serious or critical violations on every page of the flow at both levels, a keyboard-only run through the whole flow, and a Lights On run in which every transition is a cut (amended 2026-11-22: and a run with `prefers-reduced-motion: reduce` emulated in which Witching Hour still plays its full motion). [R07.12.4]
5. THE SYSTEM SHALL keep initial JS within the budget (200 KB gzip, or 215 KB by Owner decision 2 and only after R07.3.10), and CSS within its budgets. [R07.12.5]
6. ALL tests SHALL run in fixture mode with injected clock and seeded generators. No test calls the live partner API. [R07.12.6]
7. EVERY copy line SHALL follow `copy-voice.md` as amended: dry, exact, no exclamation marks, the plain meaning always present, errors say the fact then the next step. [R07.12.7]
8. NO hotel photograph or text SHALL be drawn on, covered by blood or captioned; blood is never placed so that it reads as part of a named hotel. [R07.12.8]
9. THE integration SHALL leave `docs/design` notes, `status.md` and `docs/kiro-log.md` accurate, with every rule change listed (Requirement list above). [R07.12.9]

## Properties

- **P07.1** (R07.1.2, R07.1.3; amended 2026-11-22): for any stored string, `resolveLevel` returns one of the two levels; `dusk` and `witching-hour` give `witching-hour`; no stored value gives `witching-hour` (there is no reduced-motion input).
- **P07.2** (R07.2.2, R07.2.4): for each level the lamp's accessible name and dot state (`data-on`) agree, and the lamp never carries `aria-pressed`.
- **P07.3** (R07.3.2, R07.3.3): the planchette path for any destination string visits only board letters, in order, at most 12.
- **P07.4** (R07.3.6): the candle count for any rooms, adults and children equals the sum of the values, within the limits.
- **P07.5** (R07.4.3): warm strips equal `min(hotels.length, 6)` and never decrease within a run.
- **P07.6** (R07.5.4): for any `--nd-dur-walk` the camera move's phases sum to at most 1.6 s.
- **P07.7** (R07.6.1, R07.6.2): the blood engine is deterministic: the same seed, config and steps give equal frames; the live bead count never exceeds the cap.
- **P07.8** (R07.8.4, R07.8.5): the hold-to-sign gate signs exactly when a hold lasts `SIGN_HOLD_MS` or a keyboard or click activation occurs, and never on an early release.
- **P07.9** (R07.10.5): the email builder's html contains no `<script>`, no remote image and no CSS variable for any props, and its text part contains every figure in its html.
