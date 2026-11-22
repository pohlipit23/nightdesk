# UI redesign build plan (owner UAT, 21 Nov 2026)

## Context

Owner UAT found the search door, guest details and payment pages too standard, the hall "stuck" on an empty mouth while availability loads, the walk into a room misaligned with the door that was opened, and asked for Dusk to go with Lights On hidden. Options were chosen in the artifact https://claude.ai/artifact/5fvCMUhAP9GtqFASFKQuHy.

Picks:

| Area | Pick |
|---|---|
| Search door | A, talking board: planchette spells the destination, moons for nights, candles for guests |
| While the hall searches | B, light under the doors: feet shadows pass through the threshold light, a door stays warm when its hotel has rooms |
| Between later pages | F, hands on the glass: bloody prints, then a smear wipe to the next page |
| Hall into room | A, one camera, one move: walk, turn to the door's side, leaf swings, push through into lamplight |
| Guest details | D, signed in blood: entries written in running blood, hold a thumb to sign |
| Blood look | D1, thick and slow (canvas + SVG goo and specular filter) |
| Hidden Lights On | A, lamp on the dot of the i in "Night Desk" |

Owner rulings: Dusk removed, full Witching Hour default; Lights On stays reachable but its control is hidden in plain sight; steering, specs and guard tests may be amended where a pick needs it, every change listed; payment, confirmation page and confirmation email follow the signed-in-blood motif.

## Process (unchanged house rules)

- Kiro-style spec first: `.kiro/specs/ui-redesign/{requirements,design,tasks}.md`, then implement against it. Log the session as `external` in `docs/kiro-log.md`, update `.kiro/steering/status.md`.
- Work in worktree subagents; each runs `ocr review --from main --audience agent` and fixes findings before merging to local main. No push.
- Fixture mode for all tests.
- Changes under `src/theme/` need `THEME_CHANGE_APPROVED=true`; this plan treats the owner's "amend as needed" as that approval for the items listed under "Rules changed".

## Workstreams

Order: W0, then W1, then W2 to W4 in parallel worktrees (disjoint files), then W5.

### W0. Spec and rule changes (main, first)
- Write the spec. Amend `night-desk-design.md` (two levels, the new scenes and motifs, blood beyond marks), `copy-voice.md` (allow blood and the morgue-adjacent dry jokes; keep "no faces", no threats to the guest, no shouting), `product.md` bans list, `property-and-key-rack/design.md` ("no page morph" stays true; the walk-in becomes a hall camera move).

### W1. Two fright levels and the hidden lamp (foundation)
- `src/theme/fright.ts`: levels `lights-on | witching-hour`; stored `dusk` migrates to `witching-hour`; default `witching-hour`, reduced motion still starts at `lights-on`. `tokens.css` / `tokens.ts`: drop the dusk block.
- Replace `fright-dial.tsx` in `Shell.tsx` with `brand-lamp.tsx`: the brand renders "N" + dotless i + a real `<button>` over the tittle (accessible name "Lights on, plain list" / "Lights off, the hall"; no `aria-pressed`, the name says the next action), visible focus ring, 24 px hit area; the dot brightens when lights are on. Reuse `setFrightLevel` (move the boundary allowance from the dial to the lamp).
- Sound: `sound-state.ts` / `engine.ts` drop dusk gain.
- Tests: every `FRIGHT_LEVELS` loop (unit and e2e) shrinks to two; `fright.test.ts`, `fright-dial.test.tsx` become `brand-lamp.test.tsx`; header tests in `shell.test.tsx`.

### W2. Talking board search door
- New `src/features/search/board/`: `talking-board.tsx` (SVG letter arc + planchette that glides to each typed letter, matches along the bottom edge), `moon-calendar.tsx` (UI SDK `Calendar` range mode inside the existing `DatePicker` content; each `CalendarDay` drawn as a moon, `inRange` days darkened), `candelabra.tsx` (each `NumberInput` dressed as candles; tall per adult, taper per child, one candelabra per room), stars pricked in a corner, sort as corner words.
- Real controls stay: `Combobox`, `DatePicker` inputs, `NumberInput`, `CheckboxGroup`, `Select`. `form-draft.ts` and validation untouched.
- Budget: the search chunk is preloaded and initial JS has about 15 KB left. Plain SVG, no libs; if it still overshoots, the board costume loads as its own chunk after first paint (fields work before it arrives).
- Tests: `search-door.test.tsx`, `stay-dates-field.test.tsx`, `e2e/search.spec.ts` selectors.

### W3. Hall: light under the doors, and the camera walk-in
- Waiting hall: on Knock, the hall shows six shut doors at once (`waiting-doors.tsx` in the hall scene) with threshold strips; a feet-shadow pair walks the strips (transform only). Strips stay warm as real hotels arrive (`hotels.length`), and `progress` (new `HallProps` prop from `search-run.ts`) paces the walker. Status copy: "Checking the rooms. N hotels have answered." When the first hotel lands the waiting doors become the real doors without a cut. A soft `door-knock` per door when sound is on. The creep stays off until complete.
- Camera walk-in: a pathless layout route in `src/app/routes.tsx` around `/results` and `/hotel/:id` keeps `ResultsScene` mounted (frozen, inert, aria-hidden) for the length of the move. `use-open-door.ts` still navigates synchronously; the hall plays: walk to the door, `--hall-yaw` (sign from `doorSideOf`) and `--hall-push` on the eye transform, `data-opening` leaf swings, lamplight fill; the room page rises out of that light. Cap stays 1.6 s; Back plays it in reverse and restores the held run. `walk-in.tsx` portal overlay is removed (kept only as the fallback when there is no held hall, e.g. a deep link).
- Keep `e2e/performance.spec.ts` contracts: the track still transitions `transform` within 100 ms, restore within 300 ms, `[data-slot="walk-in"]` gone within 3 s (renamed selector updated in the test if needed).

### W4. Blood: engine, transitions, ledger, payment, confirmation, email
- `src/components/blood/`: `blood-engine.ts` (pure drip simulation from the prototype: bead, stick-slip, merge, sheet, drain; seeded and unit tested), `blood-canvas.tsx` (canvas + one SVG filter; colours from `--nd-blood*` via computed style and CSS `var()`, nothing literal), `use-blood.ts` (runs only with full motion; cut otherwise).
- Hands on the glass: `page-turn.tsx` wraps room to guests, guests to payment, payment to confirmation. Up to four prints (reusing the hall handprint path), a thud per print when sound is on, then the smear; navigation happens while the screen is covered; about 1.4 s, no flashes.
- Signed in blood (`src/features/ledger/`): the sheet becomes "Terms of residence"; each `LedgerField` keeps its `Input`/`Select`, with the typed text rendered in blood above it and drips from the letters; party names as "With" lines; Continue becomes a hold-to-sign thumbprint button (Enter or Space works as a press, `aria-describedby` explains). Pen stroke and ink blot are replaced by the blood equivalents; `ledger-form.ts` and the API calls are unchanged.
- Payment: same contract sheet, now countersigned; Pay stays inactive with its note. Money, dates and policy terms stay typeset, never in blood.
- Confirmation ("Deed of stay") and email: see decision 1 below.
- Sound: new cues `hand-slap` (from `thud()`), `thumb-press`; update the cue lists in tests and the gallery.

### W5. Integration and checks
- Merge W2 to W4, update `docs/design` notes and `status.md`, full `npm test`, `npm run lint`, `lint:tokens`, bundle check, Playwright suite (axe at both levels, keyboard-only and reduced-motion runs), ocr on the merged result.

## Rules changed (to be listed in the final report)
- Three fright levels become two; dusk tokens removed (`src/theme/`).
- `--nd-blood-wet` allowed in `src/components/blood/` and the ledger, payment and confirmation features.
- Copy voice: gore ban narrowed to "no wounds on people, no faces, no threats to the guest".
- 44 px target rule: documented exception for the hidden lamp (keyboard path stays first-class).
- Motion audit: canvas animation allowed in `src/components/blood/` only, still gated by motion level.
- (2026-11-22, owner feedback) A fourth font: `--nd-font-script` (Night Desk Blood Script, a subset and renamed Meddon, SIL OFL 1.1) in `src/theme/tokens.css`, `tokens.ts`, `global.css`, a note in `fonts.css`, the files and licence in `src/theme/fonts/`; its `@font-face` is lazy, in `src/components/blood/blood-script.css`. Steering: "a dripping or scribbled display font" stays banned; the script signs the guest's name only.
- (2026-11-22, owner feedback) The Booked_Demo is also reachable from the payment page through "Skip payment (demo)", with the stay's real details, as a stamped demonstration that makes no request (R07.9.12, R07.10.12).
- (2026-11-22, owner ruling: "ignore the OS setting, always animate") The operating system's `prefers-reduced-motion` setting is ignored. Motion follows the fright level alone: Witching Hour (the default) always plays full motion, and a first visit with the OS asking for reduced motion starts at Witching Hour (the W1 rule "reduced motion still starts at `lights-on`" is withdrawn). Lights On, behind the hidden lamp, is the documented way to stop the motion, and the lamp's name says so: "Lights on, plain list, no motion". Under `THEME_CHANGE_APPROVED=true` (owner approval): `src/theme/fright.ts` reads no media query (`resolveLevel(stored)`, `viewOf(level)`, `profileOf(level)`; `data-motion="reduced"` only at Lights On), `tokens.css` drops its `@media (prefers-reduced-motion: reduce)` block (the `data-motion` block stays as Lights On's motion profile), `tokens.ts` drops `reducedMotion`. Every component keeps its motion-free path, now reached through Lights On. Accessibility trade-off, accepted by the owner: a guest whose system asks for reduced motion sees the full motion until they turn the lights on. Spec: ui-redesign R07.1.3, R07.1.4, R07.1.5, R07.2.2, R07.12.4, P07.1, the Motion_Flag glossary; the older specs' OS rules are marked superseded; steering `night-desk-design.md`, `testing.md`, `product.md`, `copy-voice.md`.

## Owner decisions (21 Nov)
1. Confirmation page and email: design now, wire in phase 2. Build the Deed of stay page and the HTML email template, viewable in `/gallery` and through a fixture-only "booked" demo; real booking and sending connect when payment lands (Nov 27).
2. Bundle budget: if the board still overshoots after lazy loading its costume, raise initial JS from 200 KB to 215 KB gzip.

## Verification
- Unit: blood engine (deterministic frames), brand lamp, moon calendar keyboard, candle steppers, waiting hall states, camera timing, ledger hold-to-sign.
- e2e: search to confirmation at both levels; Lights On cuts every transition and the OS reduced-motion setting cuts none (amended 2026-11-22); keyboard-only through the whole flow; performance spec unchanged contracts.
- Manual: preview build in the browser pane, screenshots of each scene at Witching Hour and Lights On, phone width.
