# 02 - Design system

Revised 2026-11-19 by the owner for the design direction "The Residential Floor, raked" (see `.kiro/steering/night-desk-design.md` and the mockup at `docs/design/residential-floor-mockup.html`). The file name and every existing requirement ID are unchanged. Requirements whose text changed are marked (changed). Requirements added in this revision are marked (new).

## Goal

Give Night Desk its costume as a system, not as one-off styling: themed wrappers over UI SDK components built on externally supplied design tokens, the shared components that draw raked marks, the fright dial that sets presentation and scales motion and sound, a synthesized sound engine, and a lint script that keeps every screen on-token. Every later screen is built only from these parts, and every costume element keeps a plain accessible name.

## Out of scope

- The design tokens themselves. `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css` and `src/theme/fonts/` are built outside Kiro (in Claude Code, by the owner) and are read-only here. See section 10 of `00-plan.md`.
- Feature screens (briefs 04 to 06). This brief ships parts and a gallery route, not flows.
- (new) The search door, the hall, its doors and lamps, the gashes in the room door and all scenery (briefs 04 and 05). This brief ships only the shared mark components and the flags those scenes read.
- The coin drop cue and ferry animation (phase 2 payment).
- Stretch visuals: guest ghosts, moon almanac, fog map (brief 04 stretch list).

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

- R02.2.1 THE SYSTEM SHALL provide wrappers in `src/components/` for Button, Field, Input, Combobox, Date Picker, Number Input, Select, Listbox, Carousel, Dialog, Alert Dialog, Tabs, Toast and Progress.
- R02.2.2 THE SYSTEM SHALL style wrappers only against UI SDK `data-slot` and state attributes (such as `data-open`, `data-selected`, `data-invalid`) and SHALL NOT change component behavior, keyboard handling or ARIA output.
- R02.2.3 WHEN a wrapper renders a popup part (Combobox list, Select list, Date Picker content, Dialog) THE SYSTEM SHALL fully style it so no browser default popover styling is visible.
- R02.2.4 THE SYSTEM SHALL import `@ui-sdk/*` packages only inside `src/components/`; feature folders import the wrappers.
- R02.2.5 WHEN a Button `onClick` returns a Promise THE SYSTEM SHALL show a pending state until it settles and SHALL ignore further presses while pending.

Kiro: read the docs bundled with the installed version (`node_modules/@ui-sdk/react/docs/llms.txt` and the skill under `node_modules/@ui-sdk/core/skills/`) before writing any wrapper. The library is a fast-moving beta; do not rely on memory or invent props.

### Story 3 - Fright dial
As a guest, I want to choose how much atmosphere I get, and to be safe by default if I prefer reduced motion.

- R02.3.1 THE SYSTEM SHALL offer three dial levels: `lights-on`, `dusk` and `witching-hour`, shown in the header on every route as a single control with the accessible name "Fright level" and visible labels "Lights On", "Dusk", "Witching Hour".
- R02.3.2 THE SYSTEM SHALL default to `dusk`, and SHALL default to `lights-on` when `prefers-reduced-motion: reduce` matches and no choice is stored.
- R02.3.3 WHEN the guest changes the level THE SYSTEM SHALL set `data-fright="<level>"` on the root element before the next paint and persist the choice under the localStorage key `nd-fright` (all storage access wrapped in try/catch).
- R02.3.4 WHILE `prefers-reduced-motion: reduce` matches THE SYSTEM SHALL set `data-motion="reduced"` on the root and apply the Lights On motion profile at every dial level; sound still follows the dial.
- R02.3.5 (changed) THE SYSTEM SHALL apply the per-level behavior in the Design table (presentation, scenery, ambient motion, transition length, cue volume, ambient bed volume).
- R02.3.6 THE SYSTEM SHALL never, at any level, change the luminance of any region more than 3 times in one second, and SHALL never show a full-screen sudden image or sound.
- R02.3.7 (new) THE SYSTEM SHALL expose the resolved fright level to components in exactly one place, the `useFrightView` hook in `src/theme/fright.ts`. It SHALL return a presentation flag (`plain` at Lights On, `full` at Dusk and Witching Hour), a scenery flag (`none` at Lights On, `still` at Dusk, `changing` at Witching Hour) and a motion flag (`reduced` at Lights On or while `prefers-reduced-motion: reduce` matches, otherwise `full`).
- R02.3.8 (new) THE SYSTEM SHALL NOT read `data-fright`, `data-motion`, the stored level or the reduced-motion media query in any file outside `src/theme/`, in TypeScript or in CSS. Components and features SHALL branch only on the flags of R02.3.7.
- R02.3.9 (new) THE SYSTEM SHALL derive the presentation and scenery flags from the dial level alone. Reduced motion SHALL change the motion flag only, so a guest at Dusk with reduced motion still gets the full presentation, with every mark simply present and every walk a cut.
- R02.3.10 (new) WHEN the dial level changes THE SYSTEM SHALL update the flags of R02.3.7 before the next paint, together with `data-fright` (R02.3.3).

### Story 4 - Sound engine
As a guest, I want quiet sounds that tell me what just happened, and a mute control I can always find.

- R02.4.1 THE SYSTEM SHALL create the `AudioContext` lazily on the first user gesture (pointer down or key down) and SHALL produce no sound before it.
- R02.4.2 (changed) THE SYSTEM SHALL synthesize all phase 1 cues in code with Web Audio nodes, with no audio files: `door-knock` (search complete; replaces `desk-bell`), `key-jingle`, `pen-scratch` (each 1.5 seconds or shorter) and the looping `ambient-hall` bed (replaces `ambient-lobby`).
- R02.4.3 THE SYSTEM SHALL show a sound control in the header on every route with the accessible name "Sound" and a pressed state; WHEN muted THE SYSTEM SHALL bring master gain to zero within 100 ms.
- R02.4.4 THE SYSTEM SHALL persist the mute state under `nd-sound`; the default is unmuted, with cue and bed volumes taken from the dial level.
- R02.4.5 WHILE the document is hidden THE SYSTEM SHALL suspend the ambient bed, and SHALL resume it with a 2 second fade when the document is visible again and sound is unmuted.
- R02.4.6 THE SYSTEM SHALL cap master gain at 0.5 and SHALL play the same cue at most once per 300 ms.
- R02.4.7 IF Web Audio is unavailable or `resume()` is rejected THEN THE SYSTEM SHALL turn every `play` call into a no-op without throwing or logging an error to the guest.

### Story 5 - Token lint
As the entrant, I want off-token styling caught by a script that an agent hook and CI can both run.

- R02.5.1 WHEN `npm run lint:tokens` runs THE SYSTEM SHALL scan `src/**` outside `src/theme/` and exit 1 if it finds a raw color literal (hex, `rgb()`, `hsl()`, `oklch()` or a named color in a style value).
- R02.5.2 THE SYSTEM SHALL also exit 1 when a file outside `src/components/` imports from `@ui-sdk/`.
- R02.5.3 WHEN violations exist THE SYSTEM SHALL write one line per violation to stderr as `path:line: message`, so a hook can feed the output back to the agent.
- R02.5.4 THE SYSTEM SHALL run the token lint in CI as part of `npm run lint`.
- R02.5.5 (new) THE SYSTEM SHALL also exit 1 when any file under `src/`, other than the supplied token files, refers to `--nd-neon` or to a utility mapped to it. The token is retired with the VACANCY sign.
- R02.5.6 (new) THE SYSTEM SHALL also exit 1 when a file other than `src/components/RakedText.tsx`, `src/components/Tally.tsx` or a stylesheet that belongs to one of them refers to `--nd-blood-wet` or to a utility mapped to it.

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
- R02.7.4 (new) THE SYSTEM SHALL show `RakedText` and `Tally` on the gallery, so that each dial level shows them in that level's presentation: a word, a date, a total, a chosen mark, a struck mark, a value with an accent, a value with an unsupported character, a value longer than 12 characters, and tallies of 1, 2 and 5.
- R02.7.5 (new) THE SYSTEM SHALL show on the gallery the current values of the three flags of R02.3.7.

### Story 8 - Raked marks (new)
As a feature author, I want one component that draws a value as claw marks, so that every mark in the house looks the same and none of them hides what it says.

A raked mark is a claw gouge through dark varnish into raw wood. The steering file section "Raked marks" is the visual reference. Which values are raked is decided by briefs 04 and 05, not here.

- R02.8.1 (new) THE SYSTEM SHALL provide `RakedText` and `Tally` in `src/components/`. `RakedText` takes `text`, `height`, and the optional `chosen` and `struck`. `Tally` takes `count` and `height`. No feature SHALL draw a raked mark of its own.
- R02.8.2 (new) THE SYSTEM SHALL draw the letters A to Z, the digits 0 to 9 and the plus sign. Lower-case letters SHALL be drawn as capitals.
- R02.8.3 (new) THE SYSTEM SHALL draw each character on the skeleton of a segment display, a digit with at most seven strokes and a letter with at most fourteen.
- R02.8.4 (new) THE SYSTEM SHALL draw each stroke as three parallel slivers, tapered to a point at both ends, the middle one longest, each with a dark copy offset down and right as its shadow.
- R02.8.5 (new) THE SYSTEM SHALL let strokes overshoot their ends and wobble by a few degrees, and SHALL lean the whole word about 11 degrees. The wobble SHALL be seeded by the text alone, so the same text always renders identically.
- R02.8.6 (new) IF `text` is longer than 12 characters THEN THE SYSTEM SHALL draw nothing and SHALL show the value in type only.
- R02.8.7 (new) THE SYSTEM SHALL drop accents in the drawing only ("São" is drawn SAO). A space SHALL be drawn as a gap. Any other unsupported character SHALL be skipped in the drawing. The text of R02.8.8 SHALL keep every character as given.
- R02.8.8 (new) THE SYSTEM SHALL mark the drawing `aria-hidden="true"` and SHALL also render the same value as real text for assistive technology: `text` unchanged for `RakedText`, the count as a decimal number for `Tally`. The components SHALL add no label, unit or caption of their own.
- R02.8.9 (new) THE SYSTEM SHALL colour a mark at rest in `--nd-raw` and a mark with `chosen` in `--nd-blood-wet`, with shadows from the wood tokens (`--nd-wood`, `--nd-wood-deep`). No other colour SHALL appear in a mark.
- R02.8.10 (new) WHEN `struck` is set THE SYSTEM SHALL rake the mark through again corner to corner and dim it. `struck` SHALL take precedence over `chosen`.
- R02.8.11 (new) WHEN a value first appears or changes THE SYSTEM SHALL bring its strokes in one after another, using only `transform` and `opacity`. WHILE the motion flag is `reduced` THE SYSTEM SHALL show every stroke at once with no animation.
- R02.8.12 (new) WHILE the presentation flag is `plain` THE SYSTEM SHALL render the value once, in type, with no drawing. A `chosen` or `struck` value SHALL then be styled as type, without `--nd-blood-wet`.
- R02.8.13 (new) THE SYSTEM SHALL reserve the component's box from `text` (or `count`) and `height` before anything is drawn, so that drawing causes no layout shift.
- R02.8.14 (new) THE SYSTEM SHALL compute the drawing as a pure function of the props: no network request, no clock, no stored state and no randomness beyond the seed of R02.8.5.
- R02.8.15 (new) THE SYSTEM SHALL draw marks at least 40 CSS pixels tall, raising a smaller `height` to 40, and SHALL keep at least 3:1 contrast between a mark and the wood behind it.
- R02.8.16 (new) THE SYSTEM SHALL draw `Tally` as exactly one mark per unit of `count`, never more and never fewer, and nothing drawn when `count` is 0.
- R02.8.17 (new) THE SYSTEM SHALL NOT use a typeface, an image file or a canvas for raked marks. They are drawn in the DOM by these components.
- R02.8.18 (new) WHILE the scenery flag is `changing` and the motion flag is `full` THE SYSTEM SHALL let a `chosen` mark run: thin `--nd-blood-wet` trails that grow down from the mark, inside the component's reserved box and never over other content. At every other setting a chosen mark SHALL be still.

## Design

### Files

```
src/theme/tokens.css, tokens.ts, fonts.css, fonts/   (supplied externally, read-only)
src/theme/global.css, motion.css                     (Tailwind theme mapping, base styles, keyframes)
src/theme/fright.ts            (level store, root attributes, media query listener, the useFrightView hook)
src/components/*.tsx           (one wrapper per UI SDK component)
src/components/FrightDial.tsx, SoundToggle.tsx, CostumeHeading.tsx
src/components/RakedText.tsx, Tally.tsx              (new: the only components that draw raked marks)
src/components/rakedStrokes.ts                       (new: pure drawing module, text or count in, strokes out)
src/sound/engine.ts, cues.ts, useSound.ts
src/features/gallery/Gallery.tsx
scripts/lint-tokens.mjs
```

`RakedText` and `Tally` only render what `rakedStrokes.ts` returns. All geometry, the seed and the character table live in that module, so the correctness properties can be tested without a browser.

### Palette and type

Not defined here. The supplied token files are the authority for names and values, and the design-language steering file describes the intended direction ("The Residential Floor, raked": one dark corridor of a grand old hotel, wood, brass and damask, with values raked into the wood as claw marks; deliberately not pine and gold). Wherever this brief says `ectoplasm`, `brass`, `wood`, `wood-deep`, `raw`, `damask`, `damask-figure`, `blood`, `blood-wet`, `blood-dry` or `ember`, read it as the role and use the matching `--nd-` token from the supplied files.

Roles that are new in this direction: `wood` and `wood-deep` (door and panel wood), `raw` (raw wood under the varnish, the colour of a raked mark at rest), `damask` and `damask-figure` (wallpaper), `blood` (the primary action button, old stains), `blood-wet` (a chosen mark or a filter that is on; marks only, never text), `blood-dry` (stains in the scenery). `ectoplasm` is now the focus ring and nothing else. `neon` is retired with the VACANCY sign.

The steering file names the typefaces as Bodoni Moda (display), Newsreader (body) and IBM Plex Mono (codes). R02.1.5 still holds: use only what the supplied `fonts.css` declares.

### Per-level behavior

| | Lights On | Dusk | Witching Hour |
|---|---|---|---|
| Presentation flag | `plain` | `full` | `full` |
| What `plain` and `full` mean | Flat results list, typeset prices and search values, whole ungraded photographs | The hall, raked marks, photographs through the gashes | As Dusk |
| Scenery flag (blood, damage, the figure) | `none` | `still` | `changing` |
| Ambient motion (lamp light) | off | subtle, cycle of 4 s or longer | as Dusk, plus the scenery changes |
| Transitions | opacity only, 150 ms max | 250 ms | up to 400 ms |
| Walking and walking in (briefs 04 and 05) | cut | animated | animated |
| Raked strokes | none, the value is typeset | arrive one after another | arrive one after another; a chosen mark runs |
| Cue volume (of master) | 40% | 70% | 100% |
| Ambient bed volume | off | 20% | 40% |

While `prefers-reduced-motion: reduce` matches, the motion rows use the Lights On column at every level: no ambient motion, opacity transitions only, walking and walking in are cuts, raked strokes are simply present. The presentation and scenery rows do not change (R02.3.9).

### Data shapes

```ts
export type FrightLevel = "lights-on" | "dusk" | "witching-hour";
export type SoundCue = "door-knock" | "key-jingle" | "pen-scratch";   // phase 2 adds "coin-drop"
export interface SoundEngine {
  unlock(): void;                     // called from the first gesture
  play(cue: SoundCue): void;          // no-op if locked, muted or unavailable
  setAmbient(on: boolean): void;      // the "ambient-hall" bed
  setMuted(muted: boolean): void;
  setLevel(level: FrightLevel): void;
}
export interface FrightProfile { ambientMotion: "off" | "subtle" | "full"; maxTransitionMs: number; cueGain: number; bedGain: number }

// new in this revision
export type Presentation = "plain" | "full";
export interface FrightView {
  presentation: Presentation;                  // plain at Lights On; from the dial level alone
  scenery: "none" | "still" | "changing";      // from the dial level alone
  motion: "reduced" | "full";                  // reduced at Lights On or under prefers-reduced-motion
}
export function useFrightView(): FrightView;   // src/theme/fright.ts, the only place features learn the level

export interface RakedTextProps {
  text: string;        // the value; also rendered unchanged as real text
  height: number;      // drawn height in CSS pixels, 40 or more
  chosen?: boolean;    // drawn in --nd-blood-wet
  struck?: boolean;    // raked through corner to corner and dimmed; wins over chosen
}
export interface TallyProps {
  count: number;       // whole number, 0 or more; one mark per unit
  height: number;      // drawn height in CSS pixels, 40 or more
}

// src/components/rakedStrokes.ts
export interface Stroke { x1: number; y1: number; x2: number; y2: number; index: number }   // unit box per character; index sets arrival order
export const MAX_RAKED_CHARS = 12;
export function seedOf(text: string): number;
export function drawableText(text: string): string | null;   // capitals, accents dropped, unsupported characters removed; null when text is longer than MAX_RAKED_CHARS
export function rakedStrokes(text: string): Stroke[];         // [] when drawableText is null
export function tallyStrokes(count: number): Stroke[];
```

### Sound engine states

```mermaid
stateDiagram-v2
  [*] --> Locked
  Locked --> Ready: first user gesture (unlock)
  Locked --> Unavailable: no Web Audio
  Ready --> Muted: setMuted(true)
  Muted --> Ready: setMuted(false)
  Ready --> Suspended: document hidden
  Suspended --> Ready: document visible, 2 s fade in
  Ready --> Unavailable: resume rejected
  Unavailable --> [*]
```

### Error handling

| Condition | What the guest sees in costume | Plain meaning | Recovery |
|---|---|---|---|
| Web Audio missing or blocked | Sound control shows "Sound unavailable" | Browser cannot play audio | None needed; all cues are silent no-ops |
| localStorage blocked | Nothing | Preferences are not remembered | Defaults apply on each visit |
| A web font fails to load | Nothing | Fallback font shown | Automatic through `font-display: swap` |
| UI SDK part renders with unstyled popup after a beta bump | Gallery e2e check fails | Styling drifted | Fix wrapper against the new `data-slot` names; bump stays unmerged |
| (new) A raked value is longer than 12 characters | The value in type, no drawing | Too long to rake | None needed; the text is complete |
| (new) A raked value has an accent or an unsupported character | The drawing without it; the text unchanged | The drawing is an echo, the text is the value | None needed |

## Non-functional

- (new) A raked mark makes no network request and causes no layout shift. Drawing a 12 character value takes one frame or less on a mid-range laptop.
- Tokens and global CSS under 20 KB gzipped. No animation runs on layout properties; use `transform` and `opacity`.
- Ambient effects pause when the tab is hidden and use no more than one continuously animating full-viewport layer.
- Sound synthesis uses under 5% of one CPU core on a mid-range laptop while the bed plays.
- WCAG 2.2 AA for contrast, focus visibility, target size, and no flashing above 3 per second.

## Correctness properties

- P02.1 (R02.3.2, R02.3.4) For any combination of stored level, reduced-motion setting and dial input, the resolved motion profile is Lights On whenever reduced motion is set, and the resolved level is always one of the three levels.
- P02.2 (R02.3.5, R02.4.6) For any level and mute state, effective cue gain and bed gain are within 0 to 0.5, and both are 0 when muted.
- P02.3 (R02.4.1, R02.4.7) For any sequence of `play`, `setMuted`, `setAmbient` and `setLevel` calls made before `unlock` or after failure, no audio node is created and no call throws.
- P02.4 (R02.5.1) For any generated source line containing a raw color literal outside `src/theme/`, the lint script reports it; for any line using only token references, it reports nothing.
- P02.5 (R02.4.6) For any timed sequence of `play(cue)` calls, the same cue starts at most once per 300 ms.
- P02.6 (new; R02.8.5, R02.8.14) For any text, `rakedStrokes(text)` called twice returns equal results, and so does `tallyStrokes(count)` for any count.
- P02.7 (new; R02.8.8) For any text, including empty text, text over 12 characters and text with unsupported characters, the real text rendered by `RakedText` equals `text` exactly. For any count, the real text rendered by `Tally` equals the count as a decimal number.
- P02.8 (new; R02.8.6) For any text longer than 12 characters, `rakedStrokes(text)` is empty.
- P02.9 (new; R02.8.2, R02.8.7) For any text of 12 characters or fewer, `drawableText(text)` contains only A to Z, 0 to 9, the plus sign and spaces, in the order they appear in `text`, and the strokes drawn are those of `drawableText(text)`.
- P02.10 (new; R02.8.3) For any supported character, the number of strokes is at most seven for a digit and at most fourteen for a letter.
- P02.11 (new; R02.8.16) For any count of 0 or more, `tallyStrokes(count)` has exactly `count` marks.
- P02.12 (new; R02.3.7, R02.3.9) For any dial level and reduced-motion setting, the presentation flag is `plain` if and only if the level is `lights-on`, and the motion flag is `reduced` if and only if the level is `lights-on` or reduced motion is set.
- P02.13 (new; R02.5.5, R02.5.6) For any generated source line outside the supplied token files that refers to `--nd-neon`, and for any line outside the `RakedText` and `Tally` files that refers to `--nd-blood-wet`, the lint script reports it.

## Dependencies

- Brief 01 (shell header slots, test stack, CI).
- The externally supplied token files in `src/theme/` (section 10 of `00-plan.md`). This spec cannot start without them.
- Used by briefs 04, 05 and 06.
- (new) Briefs 04 and 05 draw every raked value with `RakedText` and `Tally` and branch on presentation only through `useFrightView`. Brief 04 plays `door-knock` where it used to play `desk-bell`.
- (new) The supplied token files must carry the roles named under "Palette and type". If one is missing, R02.1.4 applies.

## Decisions already made (do not change)

- UI SDK (`@ui-sdk/react`) for all interactive components; Tailwind v4; one design-tokens file.
- Design tokens and fonts are built outside Kiro and are read-only in this repo for Kiro.
- Tone: eerie and witty. Zero jump scares, zero strobes. The haunting never slows the booking. (Amended 2026-11-19 by the owner: the imagery may now show blood, damage and a presence in the house. The words stay deadpan: copy still bans gore, threats and any claim that a real hotel is haunted. Zero jump scares and zero strobes still hold.)
- Fright dial with three levels: Lights On, Dusk, Witching Hour, driven by `prefers-reduced-motion` and user choice.
- Sound is synthesized with Web Audio or CC0 samples only, silent until the first user gesture, mute always visible.
- Never use: a light/dark reveal as the concept, a flashlight cursor, a skull favicon swap, a red "RUN" flash, or the prior entry's pine, gold and wine-red look. (Amended 2026-11-19 by the owner: the palette now has the blood tokens, for the primary action, chosen marks and stains in the scenery. The rest of this list stands.)
- (Added 2026-11-19 by the owner) Raked marks are drawn by the shared components `RakedText` and `Tally`, never set in a typeface. No novelty horror font anywhere.
- (Added 2026-11-19 by the owner) Blood is allowed in imagery, not in words. It belongs to the house only: nothing is drawn into or over a hotel's photograph, and nothing implies a count the data does not contain.
- (Added 2026-11-19 by the owner) Lights On is a plain presentation as well as a motion level: a flat results list instead of the hall, typeset prices and search values instead of raked marks, whole ungraded photographs, no scenery, no blood.

## Open questions

- None on palette or typefaces: they arrive with the supplied token files. Missing tokens go to `docs/handoff/token-requests.md`.
- Sound defaults to unmuted after the first gesture (R02.4.4). Confirm with the owner, or switch the default to muted.
- (new) The steering file's dial table gives sound defaults of off at Lights On, off until enabled at Dusk and on after the first gesture at Witching Hour, and transition lengths in duration tokens (120, 240 and 480 ms). R02.4.4 and the table above (40% cue volume at Lights On, 150, 250 and 400 ms) predate this revision and were left alone. The owner should pick one.
- (new) The largest count `Tally` must draw. Brief 04's guest limit decides it. Until then `Tally` draws whatever count it is given.
- (new) Whether a space counts towards the 12 character limit. This brief counts every character of `text`, spaces included.
