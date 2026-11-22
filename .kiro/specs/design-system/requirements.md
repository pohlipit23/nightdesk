# Requirements Document

## Introduction

The design system gives Night Desk its costume as a system, not as one-off styling: themed wrappers over UI SDK components built on externally supplied design tokens, the shared components that draw raked marks (`RakedText` and `Tally`), the fright dial that sets presentation and scales motion and sound, a synthesized sound engine, and a lint script that keeps every screen on-token. Every later screen is built only from these parts, and every costume element keeps a plain accessible name.

This spec was written design-first from `docs/handoff/02-design-system.md`, revised 2026-11-19 for the design direction "The Residential Floor, raked". The requirement IDs (R02.x.x) and the correctness property IDs (P02.x) are the brief's, unchanged. Requirements marked (new) were added by that revision. Requirements marked (changed) have text that changed, either in that revision or by an owner decision of 2026-11-19 (see `design.md`, "Decisions already made"). The wording of each requirement is the brief's except where it is marked (changed).

Out of scope:

- The design tokens themselves. `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css` and `src/theme/fonts/` are built outside Kiro (by the owner, in Claude Code) and are read-only here. See section 10 of `docs/handoff/00-plan.md`.
- Feature screens (briefs 04 to 06). This spec ships parts and a gallery route, not flows.
- (new) The search door, the hall, its doors and lamps, the gashes in the room door and all scenery (briefs 04 and 05). This spec ships only the shared mark components and the flags those scenes read.
- The coin drop cue and ferry animation (phase 2 payment).
- Stretch visuals: guest ghosts, moon almanac, fog map (brief 04 stretch list).

Owner decisions D1 to D10 of 2026-11-19 (listed in `design.md`) are built into the requirements marked (changed). D6 to D10 changed R02.2.1, R02.3.7, R02.3.8, R02.4.3, R02.4.4, R02.5.5, R02.5.6, R02.7.4, R02.8.6 and properties P02.8 and P02.13.

(Amended 2026-11-21, owner UAT.) Owner decision D11 ("Witching Hour: hall plus every page", listed in `design.md`) adds R02.3.11 and R02.3.12 and changes the Witching Hour column of the Design table. The search door at `/` is left for a follow-up (its files were being reworked in parallel); it keeps its raked "COME IN" and door scenery at both levels.

Constraint on every requirement: no task creates, edits, reformats or regenerates the four supplied token paths, and no implementation task starts until all four exist.

## Glossary

- **Level**: one of `lights-on`, `dusk`, `witching-hour`, set by the fright dial.
- **Flags**: the three values of `FrightView` (presentation, scenery, motion) returned by `useFrightView` (R02.3.7).
- **Raked mark**: a value drawn as claw marks by `RakedText` or `Tally`, with the same value as real text beside it.
- **Real text**: the value as text in the DOM, for assistive technology and for the plain presentation. Also called the text twin.
- **Audible**: the resolved sound state is on and the level is not `lights-on`. A sound control that is not audible is "muted" in R02.4.3.
- **Supplied token files**: `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css`, `src/theme/fonts/`.

## Requirements

### Story 1 - Consume the supplied design tokens

As Kiro, I want to build on one externally supplied source of truth for every visual value so the look stays coherent across specs.

- R02.1.1 THE SYSTEM SHALL treat `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css` and `src/theme/fonts/` as externally supplied and read-only, and SHALL NOT create, edit, reformat or regenerate them.
- R02.1.2 THE SYSTEM SHALL expose the supplied tokens to Tailwind v4 through its theme layer in `src/theme/global.css` so utilities resolve to tokens, not to Tailwind defaults.
- R02.1.3 THE SYSTEM SHALL use the token names exactly as they appear in the supplied files (prefix `--nd-`) and SHALL NOT rename, alias or duplicate them.
- R02.1.4 IF the token files are missing when this spec starts THEN THE SYSTEM SHALL stop and ask the owner; IF a component needs a token that does not exist THEN THE SYSTEM SHALL append the request to `docs/handoff/token-requests.md`, use the nearest existing token, and mark the spot with a `TODO(token)` comment instead of using a raw value.
- R02.1.5 THE SYSTEM SHALL use only the font families declared in the supplied `fonts.css` and SHALL NOT add a font family or a third-party font request.

### Story 2 - Themed wrappers over UI SDK

As a feature author, I want ready-made Night Desk components so I never style a raw primitive in a feature folder.

- R02.2.1 (changed) THE SYSTEM SHALL provide wrappers in `src/components/` for Button, Field, Input, Combobox, Date Picker, Number Input, Select, Listbox, Carousel, Dialog, Alert Dialog, Tabs, Toast and Progress, with one file per UI SDK component that holds all the parts of that component.
- R02.2.2 THE SYSTEM SHALL style wrappers only against UI SDK `data-slot` and state attributes (such as `data-open`, `data-selected`, `data-invalid`) and SHALL NOT change component behavior, keyboard handling or ARIA output.
- R02.2.3 WHEN a wrapper renders a popup part (Combobox list, Select list, Date Picker content, Dialog) THE SYSTEM SHALL fully style it so no browser default popover styling is visible.
- R02.2.4 THE SYSTEM SHALL import `@ui-sdk/*` packages only inside `src/components/`; feature folders import the wrappers.
- R02.2.5 WHEN a Button `onClick` returns a Promise THE SYSTEM SHALL show a pending state until it settles and SHALL ignore further presses while pending.

### Story 3 - Fright dial

As a guest, I want to choose how much atmosphere I get, and to be safe by default if I prefer reduced motion.

- R02.3.1 THE SYSTEM SHALL offer three dial levels: `lights-on`, `dusk` and `witching-hour`, shown in the header on every route as a single control with the accessible name "Fright level" and visible labels "Lights On", "Dusk", "Witching Hour".
- R02.3.2 THE SYSTEM SHALL default to `dusk`, and SHALL default to `lights-on` when `prefers-reduced-motion: reduce` matches and no choice is stored. (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded. The operating system's reduced-motion setting is ignored; motion follows the level alone and only Lights On has the motion-free profile. See ui-redesign R07.1.3 and R07.1.5.)
- R02.3.3 WHEN the guest changes the level THE SYSTEM SHALL set `data-fright="<level>"` on the root element before the next paint and persist the choice under the localStorage key `nd-fright` (all storage access wrapped in try/catch).
- R02.3.4 WHILE `prefers-reduced-motion: reduce` matches THE SYSTEM SHALL set `data-motion="reduced"` on the root and apply the Lights On motion profile at every dial level; sound still follows the dial. (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded. The operating system's reduced-motion setting is ignored; motion follows the level alone and only Lights On has the motion-free profile. See ui-redesign R07.1.3 and R07.1.5.)
- R02.3.5 (changed) THE SYSTEM SHALL apply the per-level behavior in the Design table (presentation, scenery, ambient motion, transition length, sound default, cue volume, ambient bed volume).
- R02.3.6 (changed) THE SYSTEM SHALL never, at any level, change the luminance of any region more than once in one second, SHALL never make a full-screen brightness change faster than half a second, and SHALL never show a full-screen sudden image or sound.
- R02.3.7 (changed) THE SYSTEM SHALL expose the resolved fright level to components in exactly one place, the `useFrightView` hook in `src/theme/fright.ts`. It SHALL return a presentation flag (`plain` at Lights On, `full` at Dusk and Witching Hour), a scenery flag (`none` at Lights On, `still` at Dusk, `changing` at Witching Hour) and a motion flag (`reduced` at Lights On or while `prefers-reduced-motion: reduce` matches, otherwise `full`). The level itself SHALL be exported separately, as `useFrightLevel`, `setFrightLevel`, `getFrightLevel` and `subscribeFright`, for `src/components/fright-dial.tsx` and the sound engine only.
- R02.3.8 (changed) THE SYSTEM SHALL NOT read `data-fright`, `data-motion`, the stored level or the reduced-motion media query in any file outside `src/theme/`, in TypeScript or in CSS. Components and features SHALL branch only on the flags of R02.3.7. No file other than `src/components/fright-dial.tsx` and the sound engine's store bridge `src/sound/use-sound.ts` SHALL import or name `useFrightLevel`, `setFrightLevel`, `getFrightLevel` or `subscribeFright`.
- R02.3.9 (new) THE SYSTEM SHALL derive the presentation and scenery flags from the dial level alone. Reduced motion SHALL change the motion flag only, so a guest at Dusk with reduced motion still gets the full presentation, with every mark simply present and every walk a cut. (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded. The operating system's reduced-motion setting is ignored; motion follows the level alone and only Lights On has the motion-free profile. See ui-redesign R07.1.3 and R07.1.5.)
- R02.3.10 (new) WHEN the dial level changes THE SYSTEM SHALL update the flags of R02.3.7 before the next paint, together with `data-fright` (R02.3.3).
- R02.3.11 (new; amended 2026-11-21, owner UAT) WHILE the scenery flag is `changing` (Witching Hour) THE SYSTEM SHALL make the level visibly different from Dusk on the hall and on every page: in the hall the figure stands nearer from the first door with its eyes clearly lit, steps nearer while the guest is idle (also at the first door), the fog closes in behind it, and one bare lamp near the figure, which is not a door's Lamp, fades out once; on the room door, the ledger and the payment page a guttering lamp glow and a darker edge lie on the scene; the room door's photographs take a deeper grade; the ledger and payment paper is aged at its edge and scratched in its margin; and the parchment notices are scorched at the edge. WHEN the guest moves the dial between Dusk and Witching Hour THE SYSTEM SHALL show the difference within two seconds, without a reload. The Shell SHALL mirror the scenery flag as `data-scenery` on `<main data-shell="main">`, read from `useFrightView`, so page stylesheets branch on the flag and never on the level (R02.3.8).
- R02.3.12 (new; amended 2026-11-21, owner UAT) Every Witching Hour difference of R02.3.11 SHALL obey R02.3.6 (every fade and every glow cycle takes at least one second and is regional; nothing full-screen changes suddenly), SHALL take its timing and movement from the motion tokens so that it is still while reduced motion is set, SHALL be scenery (decoration only, `aria-hidden` where it is an element, never over content or a control, nothing drawn on or over a hotel's photograph beyond its grade, the whole photograph still ungraded in the full-size dialog), and SHALL be absent at Dusk and at Lights On. The ledger and the payment page stay typeset: no raked mark is added to them.

### Story 4 - Sound engine

As a guest, I want quiet sounds that tell me what just happened, and a mute control I can always find.

- R02.4.1 THE SYSTEM SHALL create the `AudioContext` lazily on the first user gesture (pointer down or key down) and SHALL produce no sound before it.
- R02.4.2 (changed) THE SYSTEM SHALL synthesize all phase 1 cues in code with Web Audio nodes, with no audio files: `door-knock` (search complete; replaces `desk-bell`), `key-jingle`, `pen-scratch` (each 1.5 seconds or shorter) and the looping `ambient-hall` bed (replaces `ambient-lobby`).
- R02.4.3 (changed) THE SYSTEM SHALL show a sound control in the header on every route with the accessible name "Sound" and a pressed state; WHEN muted THE SYSTEM SHALL bring master gain to zero within 100 ms. WHILE the level is `lights-on` THE SYSTEM SHALL keep the control visible and focusable, not pressed, with `aria-disabled` and a short description of why it is silent.
- R02.4.4 (changed) THE SYSTEM SHALL persist the guest's sound choice under `nd-sound`. WHEN no choice is stored THE SYSTEM SHALL default by level: silent at `lights-on` whatever the stored choice, muted at `dusk` until the guest enables sound, and on at `witching-hour` once the first gesture has unlocked audio. WHEN sound is on, cue and bed volumes SHALL come from the dial level (Design table). THE SYSTEM SHALL NOT change the stored choice while the level is `lights-on`, so leaving `lights-on` restores it.
- R02.4.5 WHILE the document is hidden THE SYSTEM SHALL suspend the ambient bed, and SHALL resume it with a 2 second fade when the document is visible again and sound is unmuted.
- R02.4.6 THE SYSTEM SHALL cap master gain at 0.5 and SHALL play the same cue at most once per 300 ms.
- R02.4.7 IF Web Audio is unavailable or `resume()` is rejected THEN THE SYSTEM SHALL turn every `play` call into a no-op without throwing or logging an error to the guest.

### Story 5 - Token lint

As the entrant, I want off-token styling caught by a script that an agent hook and CI can both run.

- R02.5.1 WHEN `npm run lint:tokens` runs THE SYSTEM SHALL scan `src/**` outside `src/theme/` and exit 1 if it finds a raw color literal (hex, `rgb()`, `hsl()`, `oklch()` or a named color in a style value).
- R02.5.2 THE SYSTEM SHALL also exit 1 when a file outside `src/components/` imports from `@ui-sdk/`.
- R02.5.3 WHEN violations exist THE SYSTEM SHALL write one line per violation to stderr as `path:line: message`, so a hook can feed the output back to the agent.
- R02.5.4 THE SYSTEM SHALL run the token lint in CI as part of `npm run lint`.
- R02.5.5 (changed) THE SYSTEM SHALL also exit 1 when any file under `src/`, other than `src/theme/tokens.css` and `src/theme/tokens.ts`, refers to `--nd-neon` or to a utility mapped to it. The token is retired with the VACANCY sign. The rest of `src/theme/`, including `global.css`, `motion.css` and `fright.ts`, is not exempt.
- R02.5.6 (changed) THE SYSTEM SHALL also exit 1 when a file other than `src/components/raked-text.tsx`, `src/components/tally.tsx`, `src/components/raked-text.css`, `src/theme/tokens.css` or `src/theme/tokens.ts` refers to `--nd-blood-wet` or to a utility mapped to it. The rest of `src/theme/`, including `global.css`, `motion.css` and `fright.ts`, is not exempt.

### Story 6 - Focus, contrast and plain names

As a guest using a keyboard or screen reader, I want the costume to never hide what a control is.

- R02.6.1 THE SYSTEM SHALL draw a visible focus ring at least 2 px thick in the `ectoplasm` token on every focusable element, with at least 3:1 contrast against adjacent colors, at every dial level.
- R02.6.2 THE SYSTEM SHALL keep body text contrast at 4.5:1 or higher and large text and control boundaries at 3:1 or higher, at every dial level.
- R02.6.3 THE SYSTEM SHALL give every interactive target a hit area of at least 44 by 44 CSS pixels.
- R02.6.4 THE SYSTEM SHALL give every control a plain accessible name that states its function ("Search hotels", not "Ring the bell"); costume wording may appear as visible decoration next to it.
- R02.6.5 WHEN a costume heading is shown THE SYSTEM SHALL show its plain meaning next to it ("Skeletons in the closet" with "Taxes and fees").
- R02.6.6 THE SYSTEM SHALL mark purely decorative costume elements `aria-hidden="true"` and keep them out of the tab order.
- R02.6.7 (new) THE SYSTEM SHALL use the `ectoplasm` token for the focus ring and for nothing else. A selected or chosen state SHALL be shown in type and by its own styling, never by the focus colour.
- R02.6.8 (new) THE SYSTEM SHALL NOT set running text in the `blood-wet` token. It is approved for raked marks only.

### Story 7 - Component gallery

As a reviewer, I want one page that shows every part in every state.

- R02.7.1 THE SYSTEM SHALL serve a `/gallery` route (marked `noindex`) that renders every wrapper in its default, hover, focus, pending, invalid, disabled and open states.
- R02.7.2 THE SYSTEM SHALL include the fright dial, the sound control and one button per sound cue on the gallery.
- R02.7.3 WHEN the e2e suite runs THE SYSTEM SHALL open `/gallery` at each dial level and assert zero serious or critical axe violations.
- R02.7.4 (changed) THE SYSTEM SHALL show `RakedText` and `Tally` on the gallery, so that each dial level shows them in that level's presentation: a word, a date, a total, a chosen mark, a struck mark, a value with an accent, a value with an unsupported character, a value with nothing drawable, a partly drawable value such as "€412", a value longer than 12 characters, and tallies of 1, 2, 5, 20 and 21.
- R02.7.5 (new) THE SYSTEM SHALL show on the gallery the current values of the three flags of R02.3.7.

### Story 8 - Raked marks (new)

As a feature author, I want one component that draws a value as claw marks, so that every mark in the house looks the same and none of them hides what it says.

A raked mark is a claw gouge through dark varnish into raw wood. The steering file section "Raked marks" is the visual reference. Which values are raked is decided by briefs 04 and 05, not here.

- R02.8.1 (new) THE SYSTEM SHALL provide `RakedText` and `Tally` in `src/components/`. `RakedText` takes `text`, `height`, and the optional `chosen` and `struck`. `Tally` takes `count` and `height`. No feature SHALL draw a raked mark of its own.
- R02.8.2 (new) THE SYSTEM SHALL draw the letters A to Z, the digits 0 to 9 and the plus sign. Lower-case letters SHALL be drawn as capitals.
- R02.8.3 (new) THE SYSTEM SHALL draw each character on the skeleton of a segment display, a digit with at most seven strokes and a letter with at most fourteen.
- R02.8.4 (new) THE SYSTEM SHALL draw each stroke as three parallel slivers, tapered to a point at both ends, the middle one longest, each with a dark copy offset down and right as its shadow.
- R02.8.5 (new) THE SYSTEM SHALL let strokes overshoot their ends and wobble by a few degrees, and SHALL lean the whole word about 11 degrees. The wobble SHALL be seeded by the text alone, so the same text always renders identically.
- R02.8.6 (changed) IF `text` is longer than 12 characters, or `text` is not empty and has no drawable character, THEN THE SYSTEM SHALL draw nothing and SHALL show the value in type only. A value that is only partly drawable (for example "€412") SHALL draw its drawable part; any currency or unit stays in the typeset caption that the feature places beside it.
- R02.8.7 (new) THE SYSTEM SHALL drop accents in the drawing only ("São" is drawn SAO). A space SHALL be drawn as a gap. Any other unsupported character SHALL be skipped in the drawing. The text of R02.8.8 SHALL keep every character as given.
- R02.8.8 (new) THE SYSTEM SHALL mark the drawing `aria-hidden="true"` and SHALL also render the same value as real text for assistive technology: `text` unchanged for `RakedText`, the count as a decimal number for `Tally`. The components SHALL add no label, unit or caption of their own.
- R02.8.9 (new) THE SYSTEM SHALL colour a mark at rest in `--nd-raw` and a mark with `chosen` in `--nd-blood-wet`, with shadows from the wood tokens (`--nd-wood`, `--nd-wood-deep`). No other colour SHALL appear in a mark.
- R02.8.10 (new) WHEN `struck` is set THE SYSTEM SHALL rake the mark through again corner to corner and dim it. `struck` SHALL take precedence over `chosen`.
- R02.8.11 (new) WHEN a value first appears or changes THE SYSTEM SHALL bring its strokes in one after another, using only `transform` and `opacity`. WHILE the motion flag is `reduced` THE SYSTEM SHALL show every stroke at once with no animation.
- R02.8.12 (new) WHILE the presentation flag is `plain` THE SYSTEM SHALL render the value once, in type, with no drawing. A `chosen` or `struck` value SHALL then be styled as type, without `--nd-blood-wet`.
- R02.8.13 (new) THE SYSTEM SHALL reserve the component's box from `text` (or `count`) and `height` before anything is drawn, so that drawing causes no layout shift.
- R02.8.14 (new) THE SYSTEM SHALL compute the drawing as a pure function of the props: no network request, no clock, no stored state and no randomness beyond the seed of R02.8.5.
- R02.8.15 (new) THE SYSTEM SHALL draw marks at least 40 CSS pixels tall, measured on the glyph and not on the padding or the room for trails around it, raising a smaller `height` to 40, and SHALL keep at least 3:1 contrast between a mark and the wood behind it.
- R02.8.16 (changed) THE SYSTEM SHALL draw `Tally` as exactly one mark per unit of `count` for a `count` from 1 to 20, never more and never fewer, and nothing drawn when `count` is 0. IF `count` is above 20 THEN THE SYSTEM SHALL draw nothing and SHALL show the number in type only.
- R02.8.17 (new) THE SYSTEM SHALL NOT use a typeface, an image file or a canvas for raked marks. They are drawn in the DOM by these components.
- R02.8.18 (new) WHILE the scenery flag is `changing` and the motion flag is `full` THE SYSTEM SHALL let a `chosen` mark run: thin `--nd-blood-wet` trails that grow down from the mark, inside the component's reserved box and never over other content. At every other setting a chosen mark SHALL be still.

## Non-functional requirements

- (new) A raked mark makes no network request and causes no layout shift. Drawing a 12 character value takes one frame or less on a mid-range laptop.
- Tokens and global CSS under 20 KB gzipped. No animation runs on layout properties; use `transform` and `opacity`.
- Ambient effects pause when the tab is hidden and use no more than one continuously animating full-viewport layer.
- Sound synthesis uses under 5% of one CPU core on a mid-range laptop while the bed plays.
- WCAG 2.2 AA for contrast, focus visibility and target size. No flashing: R02.3.6 is stricter than the WCAG limit of 3 per second.

## Correctness properties

The properties are verified by property tests with fast-check, listed in `design.md` and scheduled in `tasks.md`. A property marked (changed) has text that changed with the requirement it covers.

- P02.1 (R02.3.2, R02.3.4) For any combination of stored level, reduced-motion setting and dial input, the resolved motion profile is Lights On whenever reduced motion is set, and the resolved level is always one of the three levels. (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded. The operating system's reduced-motion setting is ignored; motion follows the level alone and only Lights On has the motion-free profile. See ui-redesign R07.1.3 and R07.1.5.)
- P02.2 (R02.3.5, R02.4.6) For any level and mute state, effective cue gain and bed gain are within 0 to 0.5, and both are 0 when muted.
- P02.3 (R02.4.1, R02.4.7) For any sequence of `play`, `setMuted`, `setAmbient` and `setLevel` calls made before `unlock` or after failure, no audio node is created and no call throws.
- P02.4 (R02.5.1) For any generated source line containing a raw color literal outside `src/theme/`, the lint script reports it; for any line using only token references, it reports nothing.
- P02.5 (R02.4.6) For any timed sequence of `play(cue)` calls, the same cue starts at most once per 300 ms.
- P02.6 (new; R02.8.5, R02.8.14) For any text, `rakedStrokes(text)` called twice returns equal results, and so does `tallyStrokes(count)` for any count.
- P02.7 (new; R02.8.8) For any text, including empty text, text over 12 characters and text with unsupported characters, the real text rendered by `RakedText` equals `text` exactly. For any count, the real text rendered by `Tally` equals the count as a decimal number.
- P02.8 (changed; R02.8.6) For any text longer than 12 characters, and for any non-empty text with no drawable character, `rakedStrokes(text)` is empty.
- P02.9 (new; R02.8.2, R02.8.7) For any text of 12 characters or fewer, `drawableText(text)` contains only A to Z, 0 to 9, the plus sign and spaces, in the order they appear in `text`, and the strokes drawn are those of `drawableText(text)`.
- P02.10 (new; R02.8.3) For any supported character, the number of strokes is at most seven for a digit and at most fourteen for a letter.
- P02.11 (changed; R02.8.16) For any count from 0 to 20, `tallyStrokes(count)` has exactly `count` marks. For any count above 20, it has none.
- P02.12 (new; R02.3.7, R02.3.9) For any dial level and reduced-motion setting, the presentation flag is `plain` if and only if the level is `lights-on`, and the motion flag is `reduced` if and only if the level is `lights-on` or reduced motion is set. (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded. The operating system's reduced-motion setting is ignored; motion follows the level alone and only Lights On has the motion-free profile. See ui-redesign R07.1.3 and R07.1.5.)
- P02.13 (changed; R02.5.5, R02.5.6) For any generated source line outside `src/theme/tokens.css` and `src/theme/tokens.ts` that refers to `--nd-neon`, and for any line outside those two files, `raked-text.tsx`, `tally.tsx` and `raked-text.css` that refers to `--nd-blood-wet`, the lint script reports it. A line in any other file of `src/theme/` is reported.

## Dependencies

- Brief 01 (shell header slots, test stack, CI). The shell already has the header slots `data-slot="fright-dial"` and `data-slot="sound-control"` in `src/app/Shell.tsx`.
- The externally supplied token files in `src/theme/` (section 10 of `00-plan.md`). This spec cannot start implementation without them.
- Used by briefs 04, 05 and 06.
- (new) Briefs 04 and 05 draw every raked value with `RakedText` and `Tally` and branch on presentation only through `useFrightView`. Brief 04 plays `door-knock` where it used to play `desk-bell`.
- (new) The supplied token files must carry the roles named in `design.md`, "Palette and type". If one is missing, R02.1.4 applies.
