# Design Document

## Overview

The design system is five things that every later screen is built from:

1. **Theme layer** in `src/theme/`: the Tailwind v4 mapping of the supplied tokens (`global.css`), keyframes and per-level motion rules (`motion.css`), and the fright store with its `useFrightView` hook (`fright.ts`).
2. **Themed wrappers** in `src/components/`: one file per UI SDK component, styled only through `data-slot` and state attributes.
3. **Raked marks**: `RakedText` and `Tally`, which only render what the pure module `raked-strokes.ts` returns.
4. **Sound engine** in `src/sound/`: Web Audio synthesis behind a small interface, with the level and mute decisions in pure functions.
5. **Token lint** in `scripts/`: a pure rules module and a thin CLI that hooks and CI both run.

A `/gallery` route shows every part in every state, at every level.

### Hard constraint: the token files

`src/theme/tokens.css`, `tokens.ts`, `fonts.css` and `fonts/` are supplied by the owner and read-only. They arrived in commit `28b20ce` (Bodoni Moda 500 and 700, Newsreader 400 and 600, IBM Plex Mono 400 and 600, self-hosted woff2). No task creates, edits, reformats or regenerates them, and none creates a substitute. If a path is missing, stop and ask the owner. The files are the authority for token names and values. Where this document or the steering file differs from them, the files win.

### What the supplied files fix (commit `28b20ce`)

These facts replace assumptions made before the files existed.

| Topic | What the files say | Effect on this design |
|---|---|---|
| Motion per level | `tokens.css` changes `--nd-dur-2`, `--nd-dur-3`, `--nd-dur-walk`, `--nd-ambient-state` and `--nd-motion-travel` by `data-fright="lights-on"`, by `data-motion="reduced"` and by `prefers-reduced-motion: reduce`. Lights On and reduced motion at any level: `--nd-dur-2` and `--nd-dur-3` are 120ms, `--nd-dur-walk` is 0s, `--nd-ambient-state` is `paused`, `--nd-motion-travel` is 0. Dusk and Witching Hour use the same values: 120ms, 240ms, 480ms, 1s, `running`, 1. | `motion.css` sets none of these per level. No component or stylesheet branches on the level for motion. A 0s duration is a cut: nothing waits for `transitionend` or `animationend`. |
| Photo grade | `--nd-photo-grade` is `none` at Lights On and a lamplight `filter` otherwise. Reduced motion does not change it. | Hotel photos use `filter: var(--nd-photo-grade)`. No code branches on the level for grading. |
| Focus | `--nd-ecto` outline plus `--nd-shadow-focus`, a dark halo. Without it the ring is 1.06:1 on parchment. | One base rule in `global.css`. Wrappers that set their own `box-shadow` add the halo to the list. |
| Struck marks | `--nd-opacity-struck` is 0.55 (about 4:1 on wood). | `raked-text.css` uses it. No spec-chosen constant. |
| Mark shadow | `--nd-gouge` is the dark copy under each raked sliver. | Replaces the `--nd-wood-deep` shadow. |
| `--nd-blood-wet` | `#d91822`. 3.23:1 on `--nd-wood`, 3.75:1 on `--nd-wood-deep`. | The 3:1 contrast test is expected to pass. |
| `--nd-neon` | Not defined. | The lint rule stays as a guard. |
| `tokens.ts` | One object per group keyed by `--nd-*` name (`color`, `surface`, `font`, `fontWeight`, `text`, `leading`, `tracking`, `mark`, `space`, `size`, `radius`, `shadow`, `z`, `opacity`, `duration`, `ease`, `motion`, `filter`), plus `tokens`, `TokenName`, `cssVar()`, `FRIGHT_LEVELS`, `FrightLevel`, `DEFAULT_FRIGHT_LEVEL`, `motionByLevel` and `reducedMotion`. | `fright.ts` imports the level type and list. Mapping and contrast tests read these exports. |

### What `global.css` maps

`global.css` maps the groups that have a Tailwind theme namespace, and only those. Everything else is used through `var(--nd-...)` in co-located CSS, so there is one route to each token.

| `tokens.ts` group | Tailwind namespace | Mapped |
|---|---|---|
| `color` | `--color-*` | Yes, except `--nd-blood-wet`. Names drop the `--nd-` prefix (`--color-ground`, `--color-scrim`). |
| `space` | `--spacing-*` | Yes |
| `radius` | `--radius-*` | Yes |
| `font` | `--font-*` | Yes |
| `fontWeight` | `--font-weight-*` | Yes |
| `text` | `--text-*` | Yes |
| `leading` | `--leading-*` | Yes |
| `tracking` | `--tracking-*` | Yes |
| `shadow` | `--shadow-*` | Yes |
| `ease` | `--ease-*` | Yes |
| `surface`, `mark`, `size`, `z`, `opacity`, `duration`, `motion`, `filter` | none | No. Used as `var(--nd-...)`. |

Task 2.1 checks each namespace against the installed Tailwind v4 documentation before writing the block. A group with no namespace stays unmapped.

### UI SDK check (done 2026-11-19, before writing this design)

- Installed `@ui-sdk/react@0.1.0-beta.10` (the `beta` and `latest` dist-tag at the time) in its own commit, after committing the partner-proxy work in progress. `@ui-sdk/core@0.1.0-beta.10` arrives as a dependency and carries the skill at `node_modules/@ui-sdk/core/skills/ui-sdk/`.
- Read `node_modules/@ui-sdk/react/docs/llms.txt`, the skill (`SKILL.md`, `build-interface.md`, `testing.md`) and the component pages named below. Each wrapper task re-reads its component page before writing code.
- **All 14 components in R02.2.1 exist** with their own entry (`@ui-sdk/react/button`, `field`, `input`, `combobox`, `date-picker`, `number-input`, `select`, `listbox`, `carousel`, `dialog`, `alert-dialog`, `tabs`, `toast`, `progress`). There is no difference from the brief to report. Two more entries are used for the header controls: `segmented-control` (fright dial) and `toggle` (sound control).
- Facts that shape the design:
  - Every part has `data-slot`. State is `data-open`, `data-pressed`, `data-pending`, `data-disabled`, `data-selected`, `data-highlighted`, `data-invalid` and so on. Popups also get `data-starting-style` and `data-ending-style` and stay mounted for the exit transition.
  - `Button` already supports a pending state: an `onClick` that returns a Promise sets `data-pending` and ignores further presses. R02.2.5 is met by the SDK; the wrapper styles `data-pending` and adds a test.
  - Select, Combobox and Date Picker content keep the browser's popover border, padding and background, so the wrapper must set its own (R02.2.3). Dialog, Alert Dialog, Popover, Tooltip, Drawer and Hover Card content lose them to the `ui-sdk` layer.
  - `@layer ui-sdk;` must be declared first in the global stylesheet, above `@import "tailwindcss"`.
  - The SDK injects a little CSS when a component mounts. Without a nonce, a `<meta property="csp-nonce" />` tag makes it use constructed style sheets, which a CSP without `'unsafe-inline'` does not block. Task 2.2 adds that tag to `index.html`.
  - A `Preferences` component exists. It is not used: R02.2.4 forbids SDK imports in `src/theme/`, and R02.3.3 fixes the storage key and the attribute timing.
  - The skill says our components are tested already: do not run `checkPattern` on them. Wrapper tests check wiring (names, values, callbacks) and that the wrapper adds or removes no ARIA (R02.2.2).
  - jsdom needs the popover, animation and `ResizeObserver` stubs from the skill's `testing.md`, and `globalThis.__UI_SDK_STRICT__ = true`, in `src/test-setup.ts`.

### Key design decisions

| Decision | Rationale |
|---|---|
| The fright store, flags and root attributes live in one file, `src/theme/fright.ts`. Every other file calls `useFrightView`. | R02.3.7 and R02.3.8. One place to test and to lint for. |
| `viewOf`, `resolveLevel`, `profileOf` and the sound functions are pure and take the level and reduced-motion setting as arguments. | P02.1, P02.2 and P02.12 test them over every combination without a DOM. |
| `FrightLevel` and `FRIGHT_LEVELS` come from `tokens.ts`. `fright.ts` does not define them again. | One list of levels, owned by the supplied file. |
| `useFrightView` is built on `useSyncExternalStore` over six frozen snapshots (3 levels by 2 motion settings), built from `FRIGHT_LEVELS`. | A stable snapshot object avoids render loops. A store update is flushed synchronously, so R02.3.10 holds. |
| Per-level motion comes from `tokens.css` alone. `motion.css` uses `--nd-dur-*`, `--nd-ambient-state` and `--nd-motion-travel` and never sets them. No new `--nd-` names are created. | The supplied tokens already change per level and under reduced motion. Setting them again would create two sources. R02.1.3 forbids aliases. |
| Hover and focus preview use two Tailwind custom variants, `nd-hover` and `nd-focus`, that match the real pseudo-class or `data-preview` on the element. | The gallery must show hover and focus states (R02.7.1) and a pseudo-class cannot be forced from the DOM. |
| `raked-strokes.ts` returns final coordinates (lean, wobble and overshoot already applied), and the components only map them to SVG. | R02.8.14 and the correctness properties are checked without a browser. The drawing is SVG in the DOM (R02.8.17). |
| One sound engine instance wrapped behind `SoundEngine`, with the AudioContext factory, clock and document injected. | P02.3 and P02.5 need a fake context and a controlled clock (testing steering: no test depends on the clock). |
| The lint is a pure rules module (`scripts/lint-tokens-rules.mjs`) plus a CLI (`scripts/lint-tokens.mjs`). | P02.4 and P02.13 test lines in, violations out, with no file system. |
| File names are kebab-case (`raked-text.tsx`, `raked-strokes.ts`, `fright-dial.tsx`). | The workspace `structure` rule, and the same choice the partner-proxy spec made. See the open question on file names. |

## Architecture

```mermaid
graph TD
  subgraph supplied [Supplied, read-only]
    TK[tokens.css, tokens.ts, fonts.css, fonts/]
  end
  subgraph theme [src/theme]
    G[global.css: layer, Tailwind mapping, base]
    M[motion.css: keyframes, per-level rules]
    F[fright.ts: store, root attributes, useFrightView]
  end
  subgraph components [src/components]
    W[14 wrappers over UI SDK]
    D[fright-dial.tsx, sound-toggle.tsx, costume-heading.tsx]
    R[raked-text.tsx, tally.tsx, raked-text.css]
    S[raked-strokes.ts: pure drawing]
  end
  subgraph sound [src/sound]
    E[engine.ts]
    C[cues.ts]
    U[use-sound.ts]
    P[sound-state.ts: pure]
  end
  L[scripts/lint-tokens.mjs and rules]
  GL[src/features/gallery]
  TK --> G
  G --> W
  M --> W
  F -->|flags| R
  F -->|flags| W
  F -->|level| D
  F -->|level| P
  P --> E
  C --> E
  E --> U
  U --> D
  S --> R
  W --> GL
  D --> GL
  R --> GL
  L -. checks .-> components
```

The dial writes through `fright.ts`. `use-sound.ts` subscribes to the same store, so a level change reaches the engine in the same task as the root attributes.

### Files

```
src/theme/tokens.css, tokens.ts, fonts.css, fonts/   supplied externally, read-only
src/theme/global.css            @layer ui-sdk; Tailwind theme mapping; base styles; focus ring; custom variants
src/theme/motion.css            keyframes; per-level duration rules; ambient class; paused-when-hidden rule
src/theme/fright.ts             pure resolvers; store; root attributes; useFrightView; level API for the dial and sound
src/components/button.tsx, field.tsx, input.tsx, combobox.tsx, date-picker.tsx, number-input.tsx,
  select.tsx, listbox.tsx, carousel.tsx, dialog.tsx, alert-dialog.tsx, tabs.tsx, toast.tsx, progress.tsx
src/components/fright-dial.tsx, sound-toggle.tsx, costume-heading.tsx
src/components/raked-text.tsx, tally.tsx, raked-text.css     the only files that may refer to --nd-blood-wet
src/components/raked-strokes.ts                              pure drawing module
src/sound/sound-state.ts, engine.ts, cues.ts, use-sound.ts
src/features/gallery/gallery.tsx
scripts/lint-tokens.mjs, lint-tokens-rules.mjs, lint-tokens-rules.d.mts
public/_headers                 X-Robots-Tag: noindex for /gallery
```

Tests are colocated (`fright.test.ts`, `raked-strokes.test.ts`, and so on), with property tests in a `describe("properties")` block. `scripts/**/*.test.ts` runs in the existing Vitest `node` project and `src/**/*.test.{ts,tsx}` in the `spa` (jsdom) project.

### Palette and type

Not defined here. The supplied token files are the authority. The steering file describes the intended direction ("The Residential Floor, raked": a dark corridor of a grand old hotel, wood, brass and damask, with values raked into the wood). Wherever this document says `ectoplasm`, `brass`, `wood`, `wood-deep`, `raw`, `damask`, `damask-figure`, `blood`, `blood-wet`, `blood-dry` or `ember`, read the matching `--nd-` token (`--nd-ecto` for ectoplasm). Roles used by this spec:

| Role | Token | Used by |
|---|---|---|
| Focus ring | `--nd-ecto` outline, `--nd-shadow-focus` halo | `global.css` only, and nothing else (R02.6.7) |
| Raked mark at rest | `--nd-raw` | `raked-text.css` |
| Chosen mark, trails | `--nd-blood-wet` | `raked-text.css` only (R02.5.6, R02.6.8). Marks only, never running text. |
| Mark shadow | `--nd-gouge` | `raked-text.css` |
| Struck mark | `--nd-opacity-struck` | `raked-text.css` |
| Brass plates, keys | `--nd-brass-plate` with `--nd-ink` text, `--nd-shadow-bevel` | Button and wrappers that need a plate |
| Primary action button | `--nd-blood` | `button.tsx` |
| Errors | `--nd-ember` | `field.tsx`, `toast.tsx` |
| Popups | `--nd-ground-raised`, `--nd-bone`, `--nd-brass-dim`, `--nd-shadow-4`, `--nd-z-popover` | Select, Combobox, Date Picker, Dialog |
| Dialog backdrop | `--nd-scrim`, `--nd-z-dialog` | Dialog, Alert Dialog |
| Wells on wood | `--nd-veil`, `--nd-ground-sunken` | Input, Number Input |
| Layers | `--nd-z-*` | Wrappers use the named layer. Scenery sits at `--nd-z-scenery`, under content. |
| Retired | `--nd-neon` | Not defined. Never referenced (R02.5.5). |

Typography follows the supplied scales: `--nd-text-1` to `--nd-text-8` (14 to 48 px, in rem), `--nd-leading-*`, `--nd-tracking-*`, `--nd-weight-*` and `--nd-measure`. Body is `--nd-text-2`, and nothing goes under `--nd-text-1`. Fonts are `--nd-font-display` (Bodoni Moda), `--nd-font-ui` (Newsreader) and `--nd-font-mono` (IBM Plex Mono), as declared in the supplied `fonts.css` (R02.1.5). Only the shipped weights are used and there are no italics.

## Components and Interfaces

### Component 1: Tailwind mapping and base styles (`src/theme/global.css`)

Order of the file:

1. `@layer ui-sdk;`
2. `@import "tailwindcss";`
3. Imports of `tokens.css`, `fonts.css` and `motion.css`.
4. `@theme` block that clears the default palette and scales (`--color-*: initial;` and the same for each mapped namespace) and maps the groups in the table "What `global.css` maps" with `var(--nd-...)`, for example `--color-ground: var(--nd-ground)`, `--spacing-3: var(--nd-space-3)`, `--radius-1: var(--nd-radius-1)`, `--font-display: var(--nd-font-display)`, `--text-2: var(--nd-text-2)`, `--shadow-2: var(--nd-shadow-2)`.
5. `@custom-variant nd-hover (&:hover, &[data-preview~="hover"]);` and `@custom-variant nd-focus (&:focus-visible, &[data-preview~="focus"]);`
6. Base styles: body in `--nd-font-ui` at `--nd-text-2` and `--nd-leading-body`, `--nd-bone` on `--nd-ground`; one `:focus-visible` rule, `outline: var(--nd-focus-width) solid var(--nd-ecto); outline-offset: var(--nd-focus-offset); box-shadow: var(--nd-shadow-focus)`; a minimum target size utility from `--nd-target-min`.

Rules:

- The Tailwind theme variables are the R02.1.2 mapping. They reference tokens with `var()`. They are not new tokens, and no new `--nd-` name is created (R02.1.3).
- `--nd-blood-wet` is never mapped and `--nd-neon` does not exist. No utility can reach them, so R02.5.5 and R02.5.6 hold for this file. Marks reference `--nd-blood-wet` directly in `raked-text.css`.
- A wrapper with its own `box-shadow` (a bevel, a keyline) writes the focus state as `box-shadow: var(--nd-shadow-focus), <its own shadows>`, so the halo is never lost. Without the halo the ring is 1.06:1 on parchment.
- The token files hold all raw colour. Surface recipes (`--nd-brass-plate`, `--nd-wood-grain`, `--nd-raw-edge`, `--nd-damask-pattern` with `--nd-damask-tile`) are built into whole `background` values from these tokens. A lamplight layer is added with `color-mix(in srgb, var(--nd-lamp) 16%, transparent)`. No component writes a raw colour.
- A missing token goes to `docs/handoff/token-requests.md`, the nearest existing token is used, and the spot gets a `TODO(token)` comment (R02.1.4).
- Size target: `global.css` plus `motion.css`, with the supplied tokens, under 20 KB gzipped. A test measures the built CSS.

### Component 2: Motion rules (`src/theme/motion.css`)

`motion.css` holds shared motion building blocks. It contains no `data-fright`, `data-motion` or `prefers-reduced-motion` selector for motion, and it never assigns `--nd-dur-*`, `--nd-ambient-state`, `--nd-motion-travel` or `--nd-photo-grade`. `tokens.css` changes those per level and under reduced motion (see "What the supplied files fix"). The only attribute it reads is `data-doc`, which is not a level.

- `.nd-transition`: `transition-property: opacity; transition-duration: var(--nd-dur-2); transition-timing-function: var(--nd-ease-out)`. Lights On and reduced motion resolve `--nd-dur-2` to 120 ms through the tokens, so the class has no level branch. Wrappers use it on controls and popups. Popup enter and exit use `data-starting-style` and `data-ending-style` with it.
- `.nd-ambient`: the slow lamp light, an opacity-only keyframe with `animation-duration: var(--nd-dur-ambient)` (6 s, so at least 4 s as required), `animation-timing-function: var(--nd-ease-in-out)` and `animation-play-state: var(--nd-ambient-state)`. It is paused at Lights On and under reduced motion by the token. Scenes opt in by adding the class; this spec only provides it. Every ambient animation anywhere sets `animation-play-state: var(--nd-ambient-state)`.
- `html[data-doc="hidden"] .nd-ambient { animation-play-state: paused; }`. `fright.ts` sets the attribute from `visibilitychange`.
- Keyframes for raked marks: `nd-rake-in` (opacity and a short `transform`, one stroke) and `nd-rake-run` (a trail growing down, `transform: scaleY` and opacity). Both are used by `raked-text.css` through the `data-` attributes that `RakedText` sets. Any movement distance in a keyframe is `calc(<space token> * var(--nd-motion-travel))`, so at travel 0 only opacity changes.
- Durations in keyframes and transitions are `--nd-dur-*` tokens. A duration of `0s` is a cut. No CSS or script waits for `transitionend` or `animationend` on `--nd-dur-walk`, and timers in TypeScript read `motionByLevel` and `reducedMotion` from `tokens.ts` and act at once when the value is 0.

Rules that follow from R02.3.6 (interpretation: it limits changes the page starts by itself; a guest's own hover and focus are excluded):

- Ambient cycles are at least 6 s, so a region changes luminance well under once per second.
- A change that touches the whole viewport, such as a scene fade, uses `--nd-dur-walk` (1 s at Dusk and Witching Hour) and never `--nd-dur-1` to `--nd-dur-3`, since `--nd-dur-3` is 480 ms, under half a second. At Lights On and under reduced motion that duration is 0s: one cut on a guest's own action, with no repeat.
- No animation runs on layout properties. Only `transform` and `opacity`.
- At most one continuously animating full-viewport layer exists at a time.
- Hotel photographs use `filter: var(--nd-photo-grade)`. It is `none` at Lights On, so no component checks the level for grading.

### Component 3: Fright store and hook (`src/theme/fright.ts`)

```ts
import { FRIGHT_LEVELS, DEFAULT_FRIGHT_LEVEL, motionByLevel, reducedMotion } from "./tokens";
import type { FrightLevel, MotionProfile } from "./tokens";   // not defined again here

export type Presentation = "plain" | "full";
export interface FrightView {
  presentation: Presentation;                  // plain at Lights On; from the dial level alone
  scenery: "none" | "still" | "changing";      // from the dial level alone
  motion: "reduced" | "full";                  // reduced at Lights On or under prefers-reduced-motion
}
export interface FrightProfile {
  durMs: MotionProfile["durMs"];                // effective durations for timers, from tokens.ts; 0 is a cut
  ambientState: MotionProfile["ambientState"];  // the value --nd-ambient-state resolves to
  travel: MotionProfile["travel"];              // the value --nd-motion-travel resolves to
  cueGain: number;                              // fraction of master, 0 at Lights On
  bedGain: number;                              // fraction of master, 0 at Lights On
}

export function isFrightLevel(value: unknown): value is FrightLevel;   // uses FRIGHT_LEVELS
export function resolveLevel(stored: string | null, reducedMotion: boolean): FrightLevel;
export function viewOf(level: FrightLevel, reducedMotion: boolean): FrightView;
export function profileOf(level: FrightLevel, reducedMotion: boolean): FrightProfile;

export function useFrightView(): FrightView;            // the only place features learn the level (R02.3.7)

// Level API (owner decision D7): for fright-dial.tsx and the sound engine's store bridge, src/sound/use-sound.ts, only.
// The boundary test fails any other importer. getReducedMotion is not exported: reduced motion reaches features as the motion flag.
export function useFrightLevel(): FrightLevel;
export function setFrightLevel(level: FrightLevel): void;
export function subscribeFright(listener: () => void): () => void;
export function getFrightLevel(): FrightLevel;
```

Behaviour:

- `resolveLevel(stored, reduced)`: a valid stored level wins. Otherwise `lights-on` when `reduced`, else `dusk` (R02.3.2). The result is always one of the three levels. (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded; the media query is not read, see ui-redesign design W1 and R07.1.3.)
- `viewOf` follows the Design table. Presentation is `plain` if and only if the level is `lights-on`. Scenery is `none`, `still` or `changing` by level. Motion is `reduced` if and only if the level is `lights-on` or `reduced` is true (R02.3.9). Reduced motion never touches the other two.
- `profileOf` fills the Design table. The motion fields come from `tokens.ts`: `motionByLevel[level]`, overlaid with `reducedMotion` when `reduced` is true. Nothing is copied by hand, so TypeScript and CSS cannot drift. Gains are the only values defined here, and they depend on the level only, because sound still follows the dial under reduced motion (R02.3.4). `profileOf` is for timers and the sound engine. Styles never call it; CSS gets the same values from the tokens.
- Module initialisation (import side effect, run before React renders): read `nd-fright` in try/catch, read the `(prefers-reduced-motion: reduce)` media query, resolve the level, write `data-fright` and `data-motion` on `document.documentElement`, and register the media query and `visibilitychange` listeners. (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded; the media query is not read, see ui-redesign design W1 and R07.1.3.)
- `setFrightLevel(level)`, in one synchronous task: set the in-memory level, write `data-fright`, write `nd-fright` in try/catch, notify subscribers. React flushes `useSyncExternalStore` updates synchronously, so the flags and the attribute change before the next paint (R02.3.3, R02.3.10). The default level is never written to storage; only an explicit choice is.
- When the media query changes: update `data-motion` and the motion flag. If no level is stored, re-resolve the level too, so a guest who turns on reduced motion mid-visit and never chose a level moves to `lights-on`.
- `data-motion` is `"reduced"` while the media query matches and absent otherwise (R02.3.4).
- Blocked storage (private mode, quota, policy): reads return `null`, writes are skipped. The level lives in memory for the visit.

### Component 4: Sound (`src/sound/`)

```ts
export type SoundCue = "door-knock" | "key-jingle" | "pen-scratch";   // phase 2 adds "coin-drop"
export type SoundChoice = "on" | "off";                               // the value stored under nd-sound
export type EngineStatus = "locked" | "ready" | "unavailable";

export interface SoundEngine {
  unlock(): void;                     // called from the first gesture
  play(cue: SoundCue): void;          // no-op if locked, muted or unavailable
  setAmbient(on: boolean): void;      // the "ambient-hall" bed
  setMuted(muted: boolean): void;
  setLevel(level: FrightLevel): void;
  // additions
  getStatus(): EngineStatus;
  subscribe(listener: () => void): () => void;
}

export interface EngineDeps {
  createContext: () => AudioContextLike | null;   // null when Web Audio is missing
  now: () => number;                              // injected clock, milliseconds
  doc: Pick<Document, "hidden" | "addEventListener">;
}
export function createSoundEngine(deps: EngineDeps): SoundEngine;
```

**Pure module `sound-state.ts`** (no audio, no DOM):

```ts
export const MASTER_CAP = 0.5;
export const CUE_MIN_GAP_MS = 300;
export const BED_FADE_IN_S = 2;
export const MUTE_RAMP_S = 0.05;                // master reaches zero in 0.05 s, inside the 100 ms limit
export function soundStateOf(level: FrightLevel, choice: SoundChoice | null): { on: boolean; audible: boolean; silentHere: boolean };
export function effectiveGains(level: FrightLevel, audible: boolean): { master: number; cue: number; bed: number };
export function createCueGate(minGapMs: number): { allow(cue: SoundCue, nowMs: number): boolean };
```

- `soundStateOf`: `on = choice ?? (level === "witching-hour")`. `silentHere = level === "lights-on"`. `audible = on && !silentHere`. With no stored choice this gives: silent at Lights On, muted at Dusk, on at Witching Hour (R02.4.4). Lights On is silent whatever the stored choice is (D6), and nothing here writes the choice, so leaving Lights On restores it.
- `effectiveGains`: `master = audible ? MASTER_CAP : 0`. `cue` and `bed` are `master` times the profile fraction, so they lie in 0 to 0.5 and are 0 when not audible (P02.2).
- `createCueGate` holds the last start time per cue and refuses a start within 300 ms of the last accepted one for the same cue (P02.5). Different cues do not block each other.

**Engine** (`engine.ts`):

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

- Before `unlock`, the engine holds state only (muted flag, level, ambient request) and creates no node (R02.4.1, P02.3). `createContext` is not called until `unlock`, except that a missing `AudioContext` constructor is detected up front so the control can show "Sound unavailable".
- On `unlock`: create the context, build `master` (gain, capped at 0.5), `cueBus` and `bedBus` gain nodes feeding it, call `resume()`. A rejected `resume()` or a thrown constructor moves the engine to `Unavailable`. In `Unavailable` every method is a no-op that neither throws nor logs (R02.4.7).
- `setMuted(true)` ramps `master` to 0 over `MUTE_RAMP_S` (R02.4.3). `setMuted(false)` ramps to the level's value. `setLevel` re-applies `effectiveGains`.
- `play(cue)`: returns at once when locked, muted, unavailable or refused by the cue gate. Otherwise builds the cue's nodes (below), connects them to `cueBus`, and stops and disconnects them when done, so nothing stays alive.
- `setAmbient(true)` starts the bed (two detuned sine oscillators, a looped filtered-noise buffer made once, one slow LFO) if audible, and `setAmbient(false)` fades and stops it. Node count stays small to keep CPU under 5% of one core.
- Hidden document: ramp the bed to 0, call `ctx.suspend()`. Visible again, and audible: `ctx.resume()`, then ramp the bed from 0 to its level over `BED_FADE_IN_S` (R02.4.5).

**Cues** (`cues.ts`), each a function from `(ctx, destination, startTime)` to a stop time, with a declared `durationSec` of 1.5 or less:

| Cue | Function | Synthesis |
|---|---|---|
| `door-knock` | Search complete | Three short low thuds: a sine with a fast pitch drop and an exponential decay, plus a lowpassed noise click. |
| `key-jingle` | Room selected | A few high partials, slightly detuned, each with an exponential decay and a small stagger. |
| `pen-scratch` | Ledger field valid | Bandpassed noise with a jittery amplitude envelope. |
| `ambient-hall` | Bed for the hall | Looping bed, see the engine. |

Cue names are for function, not mood (`copy-voice.md`). Captions use the plain meaning.

**Hook** (`use-sound.ts`) and install:

- `installSound()` is called once from `src/main.tsx`. It adds one-shot capture listeners for `pointerdown` and `keydown` that call `engine.unlock()`, then subscribes to the fright store and the stored choice and calls `engine.setLevel` and `engine.setMuted(!audible)`.
- `useSound()` returns `{ play, setAmbient, status, pressed, silentHere, toggle }`. `pressed` is `audible`. `toggle` writes `nd-sound` (`"on"` or `"off"`, in try/catch) and re-resolves. At Lights On `toggle` does nothing and writes nothing, so the stored choice is untouched and leaving Lights On restores it (D6).

### Component 5: Header controls

- **`fright-dial.tsx`**: a `SegmentedControl` from `@ui-sdk/react/segmented-control` with `aria-label="Fright level"` and three items with visible labels "Lights On", "Dusk" and "Witching Hour". Value comes from `useFrightLevel`, change calls `setFrightLevel`. Each item has a 44 by 44 px hit area. It mounts in the shell's `data-slot="fright-dial"` placeholder.
- **`sound-toggle.tsx`**: a `Toggle` from `@ui-sdk/react/toggle` with `aria-label="Sound"`; the SDK reports `aria-pressed`, and the wrapper styles `data-pressed`. When the engine is `unavailable` the control stays focusable with `aria-disabled` and a visible description "Sound unavailable". At Lights On it also stays focusable with `aria-disabled`, is not pressed, and carries the description "Silent at Lights On. Choose Dusk or Witching Hour for sound." (D6). Copy check against `copy-voice.md`: two short plain sentences, the fact and then the next step, no exclamation mark, no themed wording and no banned phrase. "Sound unavailable" is the brief's wording and stays as it is. It mounts in the `data-slot="sound-control"` placeholder.
- **`costume-heading.tsx`**: a heading with the costume wording and, next to it, the plain meaning ("Skeletons in the closet" with "Taxes and fees"). The plain meaning is visible text, not only an attribute (R02.6.5). It takes both strings as props and adds no copy.

### Component 6: Themed wrappers (`src/components/*.tsx`)

Pattern for every wrapper file:

- Re-export the SDK component's parts (for example `Select`, `SelectTrigger`, `SelectContent`) with a themed `className` on each part. A file holds the parts of one SDK component. Parts have no use apart from their root, so this is a deliberate exception to "one component per file" (see the open question).
- Style with Tailwind utilities on `data-*` variants (`data-open:`, `data-selected:`, `data-invalid:`, `data-disabled:`, `data-pending:`, `nd-hover:`, `nd-focus:`) or with a small co-located stylesheet keyed on `[data-slot="..."]`. Do not rely on generated class names. Never remove a part's ARIA attributes or keyboard handling.
- Transitions use `.nd-transition` and the popup `data-starting-style` and `data-ending-style` attributes.
- Colours, spacing, radius, fonts, type sizes and shadows come from tokens through the `global.css` mapping. Surfaces, layers, durations, easing and the rest come through `var(--nd-...)`. No raw values. Ambient animations set `animation-play-state: var(--nd-ambient-state)` and multiply any movement by `var(--nd-motion-travel)`. Focus follows the base rule, with the halo kept when a part sets its own `box-shadow`. No wrapper checks the level.

| Wrapper | SDK entry | Slots to style (from the installed docs) | Notes |
|---|---|---|---|
| Button | `button` | `button`; `data-pending`, `data-disabled` | Primary variant uses `--nd-blood`. Pending state shows a typeset marker, announced by the SDK's `pendingAnnouncement`. R02.2.5 is the SDK's behaviour. |
| Field | `field` | `field`, `field-label`, `field-description`, `field-error`, `field-set`, `field-legend` | Errors use `--nd-ember` and state the fact and the fix (`copy-voice.md`). |
| Input | `input` | `input`, `input-group`, `input-clear` | Wells use `--nd-ground-sunken`. A typed field always shows plain type; a raked echo is a separate display (steering). |
| Combobox | `combobox` | `combobox-input`, `combobox-content`, `combobox-item`, `combobox-empty`, `combobox-status`, and the rest listed in the docs | Popup fully styled (R02.2.3). |
| Date Picker | `date-picker` | `date-picker-input`, `-trigger`, `-content`, `-clear` | Calendar parts are exported from the same entry and styled too. Popup fully styled. |
| Number Input | `number-input` | `number-input-group`, `-control`, `-increment`, `-decrement` | For money use `step={0.01}` (skill note). |
| Select | `select` | `select-trigger`, `select-value`, `select-content`, `select-item`, `select-item-indicator` | Popup fully styled. |
| Listbox | `listbox` | `listbox`, `listbox-item`, `listbox-item-indicator` | Selected state is shown in type and by its own styling, never in `--nd-ecto` (R02.6.7). |
| Carousel | `carousel` | `carousel-viewport`, `-content`, `-item`, `-previous`, `-indicator`, `-play-toggle` | The SDK part names the controls; the wrapper keeps their text. |
| Dialog | `dialog` | `dialog-trigger`, `-backdrop`, `-content`, `-close` | Content, backdrop and exit styled. A dialog never resists closing (steering). |
| Alert Dialog | `alert-dialog` | `alert-dialog-trigger`, `-backdrop`, `-content`, `-close` | `value="confirm"` is the agreeing answer. |
| Tabs | `tabs` | `tabs`, `tabs-list`, `tabs-tab`, `tabs-indicator`, `tabs-panel` | Selected tab is shown in type and by its own styling. |
| Toast | `toast` | `toast-region`, `toast`, `toast-action` | One region component for the shell; callers use `toast()`. |
| Progress | `progress` | `progress`, `-label`, `-value`, `-track`, `-indicator` | The root keeps `role="progressbar"` from the SDK; brief 04 names the search progress. |

Each wrapper gets: a wiring test (names, values, callbacks, keyboard where the SDK exposes it), an ARIA parity test (the wrapper's rendered ARIA attributes and roles equal the bare SDK component's, R02.2.2), and one check that no raw colour literal is present (the lint). Popups and focus are also checked in the gallery e2e in a real browser, since jsdom cannot see top layer placement.

### Component 7: Raked strokes (`src/components/raked-strokes.ts`)

Pure module. All geometry, the seed and the character table live here.

```ts
export interface Stroke { x1: number; y1: number; x2: number; y2: number; index: number }
export const MAX_RAKED_CHARS = 12;
export const MAX_TALLY_MARKS = 20;          // owner decision 2026-11-19
export const LEAN_DEG = 11;

export function seedOf(text: string): number;
export function drawableText(text: string): string | null;   // null when text is longer than MAX_RAKED_CHARS
export function rakedStrokes(text: string): Stroke[];         // [] when drawableText is null
export function tallyStrokes(count: number): Stroke[];        // [] when count is 0 or above MAX_TALLY_MARKS

// additions, also pure
export interface Sliver { d: string; shadowD: string; role: "middle" | "outer" }
export function sliversOf(stroke: Stroke): Sliver[];          // three per stroke
export function rakedBox(text: string): { width: number; height: number };      // unit space, from drawableText
export function tallyBox(count: number): { width: number; height: number };
export function strikeStroke(text: string): Stroke;           // corner to corner of rakedBox(text)
export function runnelsOf(text: string): Runnel[];            // trails for R02.8.18, seeded
```

How the drawing is built (a reimplementation of the idea in the `sliver`, `rakeText` and `tally` functions of `docs/design/residential-floor-mockup.html`, not a copy of the file):

- **Character table.** Each supported character maps to a list of segment names on a segment-display skeleton: seven main segments (top, upper right, lower right, bottom, lower left, upper left, middle) plus split middle halves and diagonals and a centre bar for letters. A digit uses at most seven segments and a letter at most fourteen (R02.8.3). Each segment has fixed end points in a per-character box.
- **Text normalisation** (`drawableText`): count characters by Unicode code point. Spaces count towards the 12 (owner decision). If the count is above 12, return `null`. Otherwise, for each character: decompose with NFD and drop combining marks (so "ã" becomes "a"), upper-case `a` to `z`, keep `A` to `Z`, `0` to `9`, `+` and the space, and skip anything else (R02.8.2, R02.8.7). Characters that do not decompose to ASCII, such as "ß" or "Ł", are skipped in the drawing and kept in the real text. A space advances the position and draws nothing, so it is a gap.
- **Seed** (`seedOf`): a 32-bit FNV-1a hash of `drawableText`. The generator is a small 32-bit integer PRNG (mulberry32 style) seeded from it. No `Math.random`, no clock (R02.8.14). Equal text gives equal strokes, and texts that differ only in dropped characters draw alike.
- **Stroke geometry.** For each segment: start from the skeleton end points, rotate by a seeded wobble of a few degrees, extend the back end and the front end by seeded overshoots, then apply the lean (`LEAN_DEG`, a shear of the whole word) and the character's x offset (R02.8.5). Coordinates are final. `index` counts strokes from 0 in drawing order and sets the arrival order.
- **Slivers** (`sliversOf`): three parallel offsets of the stroke. The middle one is the longest. The outer two start and end inward by a seeded amount. Each sliver is a closed path that tapers to a point at both ends (two quadratic curves). `shadowD` is the same path shifted down and right (R02.8.4).
- **Tally.** One `Stroke` per unit, drawn as near-vertical marks with seeded jitter. Every fifth mark runs across the previous four. Counts above 20 return no strokes (owner decision). `Tally` marks and `RakedText` strokes use the same `sliversOf`.
- **Box.** `rakedBox` and `tallyBox` return the viewBox size in unit space from the text length or count alone, so the component can reserve its box before drawing (R02.8.13). The lean padding is part of the box.

### Component 8: `RakedText` and `Tally` (`src/components/`)

```ts
export interface RakedTextProps {
  text: string;        // the value; also rendered unchanged as real text
  height: number;      // drawn height in CSS pixels, 40 or more
  chosen?: boolean;    // drawn in --nd-blood-wet
  struck?: boolean;    // raked through corner to corner and dimmed; wins over chosen
}
export interface TallyProps {
  count: number;       // whole number, 0 or more; one mark per unit, drawn up to 20
  height: number;      // drawn height in CSS pixels, 40 or more
}
```

Render rules (`RakedText`; `Tally` is the same with the count):

1. `const { presentation, scenery, motion } = useFrightView()`. The component reads no other source of level or motion.
2. `const h = Math.max(MIN_MARK_HEIGHT, height)` (R02.8.15), where `MIN_MARK_HEIGHT` is the number in `mark['--nd-mark-1']` from `tokens.ts` (40). Callers pick a height from `--nd-mark-1` to `--nd-mark-4` (40, 56, 80, 112), read from the same group.
3. **Type mode** when `presentation === "plain"`, when `drawableText(text)` is `null` (more than 12 characters), or when `drawableText(text)` is empty although `text` is not (nothing in it can be drawn, D10). Render one element with the value as visible text and `data-slot="raked"`, `data-mode="type"`. Chosen and struck are styled as type: chosen with heavier weight and an underline, struck with a line-through in `--nd-bone-dim`. `--nd-blood-wet` is never used here (R02.8.12).
4. **Drawn mode** otherwise. Render a wrapper `<span data-slot="raked" data-mode="drawn">` whose `width` and `height` come from `rakedBox` and `h` (so the box exists before any stroke is painted, R02.8.13), containing:
   - the real text in a visually hidden element, equal to `text` exactly (R02.8.8). For `Tally` it is `String(count)`.
   - an `<svg aria-hidden="true" focusable="false" viewBox=...>`, keyed on `text` so a change replays the arrival, holding one `<g>` per stroke with `--i` set to its index. Each stroke has its three slivers and their shadows as `<path>` elements.
5. State: `data-state` is `struck`, `chosen` or `rest`, with struck first (R02.8.10). Rest colour is `--nd-raw`, chosen is `--nd-blood-wet`, struck keeps the rest colour at `opacity: var(--nd-opacity-struck)` and adds `strikeStroke(text)` as one more stroke that arrives last. Shadows use `--nd-gouge` (R02.8.9).
6. Arrival: `data-arrive` is set only when `motion === "full"`. `raked-text.css` then runs `nd-rake-in` on each stroke with `animation-delay: calc(var(--i) * var(--nd-dur-1) / 4)`, built from a token, with `transform` and `opacity` only, and any movement multiplied by `var(--nd-motion-travel)` (R02.8.11). When motion is `reduced` there is no animation and every stroke is simply present. The flag decides whether the attribute exists. It never supplies a duration, a distance or a play state: those come from the tokens.
7. Running: `data-run` is set when `chosen && !struck && scenery === "changing" && motion === "full"`. The CSS then grows the trails from `runnelsOf(text)` with `nd-rake-run`. The trails live inside the svg's viewBox, so they stay in the reserved box and never cover other content. In every other setting there are no trails and a chosen mark is still (R02.8.18).
8. The components add no label, unit, caption or `aria-label` (R02.8.8). A caption such as a currency belongs to the feature.

`raked-text.css` is the stylesheet that belongs to `RakedText` and `Tally`; both import it. It is the only stylesheet allowed to name `--nd-blood-wet`, and it uses `var()` only. Dimming uses `var(--nd-opacity-struck)` (0.55, about 4:1 on wood). The spec chooses no value of its own, and no `STRUCK_OPACITY` constant exists. The contrast test reads the opacity from `tokens.ts`.

### Component 9: Token lint (`scripts/`)

```ts
// scripts/lint-tokens-rules.mjs (typed by lint-tokens-rules.d.mts)
export interface Violation { line: number; message: string }
export function checkLine(line: string, ctx: { path: string; lineNo: number }): Violation[];
export function scopeOf(path: string): { colours: boolean; sdkImport: boolean; retired: boolean; bloodWet: boolean };
```

- **Scope.** `src/**` with extensions `.ts`, `.tsx`, `.css`, `.html`. Colour rules apply outside `src/theme/` (R02.5.1). The retired-token rule applies to every file under `src/` except exactly `src/theme/tokens.css` and `src/theme/tokens.ts` (R02.5.5, D9). The `--nd-blood-wet` rule applies to every file under `src/` except those two files, `src/components/raked-text.tsx`, `src/components/tally.tsx` and `src/components/raked-text.css` (R02.5.6, D8, D9). The rest of `src/theme/`, including `global.css`, `motion.css` and `fright.ts`, is not exempt and fails the lint if it refers to either token. The SDK import rule applies to every file under `src/` outside `src/components/` (R02.5.2).
- **Colour literals.** A hex colour of 3, 4, 6 or 8 digits that is not part of a longer word, a URL fragment or an entity; `rgb(`, `rgba(`, `hsl(`, `hsla(`, `oklch(`; and a CSS named colour used as the value of a colour property (`color`, `background`, `background-color`, `border`, `border-color`, `outline`, `outline-color`, `fill`, `stroke`, `box-shadow`, `caret-color`, `accent-color`, `text-decoration-color`), in a stylesheet, in a React `style` object or in a Tailwind arbitrary value such as `bg-[red]`. `transparent`, `currentColor`, `inherit`, `initial`, `unset` and `none` are allowed.
- **Token references that must pass.** `var(--nd-...)`, Tailwind utilities that resolve through the mapping (`bg-ground`), and `currentColor`.
- **Retired and restricted tokens.** The text `--nd-neon` or `--nd-blood-wet`, and utilities of the form `(bg|text|border|fill|stroke|ring|outline|shadow|from|via|to|decoration|caret|accent|divide|placeholder)-(neon|blood-wet)`.
- **Output.** One line per violation on stderr as `path:line: message`. Exit code 1 if any, otherwise 0 (R02.5.3). The CLI walks the file tree and calls `checkLine`; it keeps no state between lines, so the property tests need no file system.
- **Wiring.** `package.json` gets `"lint:tokens": "node scripts/lint-tokens.mjs"` and `"lint": "eslint . && npm run lint:tokens"`. The CI workflow already runs `npm run lint`, so R02.5.4 holds once that script chains; task 7.3 confirms this in the workflow file.
- The script uses only Node APIs and runs on Windows and Linux (tech steering).

### Component 10: Gallery (`src/features/gallery/gallery.tsx`)

- Route `/gallery`, added to `src/app/routes.tsx` inside the shell. The component renders `<meta name="robots" content="noindex">` (React 19 hoists it to `<head>`), and `public/_headers` adds `X-Robots-Tag: noindex` for `/gallery`. Cloudflare's static assets docs (checked 2026-11-19) support `_headers` rules for assets, and `/gallery` is served from `index.html` by the SPA fallback.
- One section per wrapper with its states: default, hover and focus (`data-preview="hover"` and `data-preview="focus"`, matched by the `nd-hover` and `nd-focus` variants), pending (a button whose promise settles after a few seconds, started by a press), invalid (`invalid` on the Field with its error), disabled, and open (`defaultOpen`; Dialog uses `inline` with `modal="trap-focus"` so the page stays usable, per the SDK docs).
- The fright dial, the sound control and one button per cue (R02.7.2).
- A raked section with the values in R02.7.4: a word, a date, a total, a chosen mark, a struck mark, an accent ("São"), an unsupported character, a value with nothing drawable, a partly drawable value ("€412"), a value over 12 characters, and tallies of 1, 2, 5, 20 and 21.
- A readout of the three flags (R02.7.5).
- The gallery uses only wrappers and the shared components. It contains no raw values and no SDK import.

## Data Models

### Storage

| Key | Values | Written when | Read when |
|---|---|---|---|
| `nd-fright` | `"lights-on"`, `"dusk"`, `"witching-hour"` | The guest changes the level | Module start |
| `nd-sound` | `"on"`, `"off"` | The guest presses the sound control | Module start, and on change |

All access is in try/catch. Any other stored value is ignored. No guest data is stored.

### Per-level behaviour (the Design table)

| | Lights On | Dusk | Witching Hour |
|---|---|---|---|
| Presentation flag | `plain` | `full` | `full` |
| What `plain` and `full` mean | Flat results list, typeset prices and search values, whole ungraded photographs | The hall, raked marks, photographs through the gashes | As Dusk |
| Scenery flag (blood, damage, the figure) | `none` | `still` | `changing` |
| Ambient motion (lamp light) | off | subtle, cycle of 4 s or longer | as Dusk, plus the scenery changes |
| Transitions (changed again) | opacity only, `--nd-dur-2` resolves to 120 ms | `--nd-dur-2`, 240 ms | `--nd-dur-2`, 240 ms (the supplied tokens give Witching Hour the Dusk motion values) |
| Control and popup duration tokens | `--nd-dur-2` and `--nd-dur-3` are 120 ms | 240 ms and 480 ms | 240 ms and 480 ms |
| Scene moves, walking and walking in (briefs 04 and 05) | cut (`--nd-dur-walk` is 0s) | animated, `--nd-dur-walk` (1 s) | animated, `--nd-dur-walk` (1 s) |
| Ambient play state (`--nd-ambient-state`) | `paused` | `running` | `running` |
| Movement multiplier (`--nd-motion-travel`) | 0 | 1 | 1 |
| Photo grade (`--nd-photo-grade`) | `none` | lamplight grade | lamplight grade; on the room door's photographs deepened to `var(--nd-photo-grade) saturate(0.7) brightness(0.82)` over a slow filter transition (amended 2026-11-21, D11). The full-size dialog stays ungraded |
| Raked strokes | none, the value is typeset | arrive one after another | arrive one after another; a chosen mark runs |
| Hall scenery (amended 2026-11-21, D11) | none (the list) | still: the figure far down the hall, no eyes | the figure starts `CREEP_HEAD_START` steps nearer, with its eyes lit (`EYE_MIN` 0.55 to `EYE_MAX` 0.9, with a soft glint); it creeps one step nearer every `durMs.ambient * 0.75` (4.5 s) of idleness, also at the first door, never nearer than `FIGURE_NEAREST`; doors beyond the figure are not drawn and the fog stands just behind it; a bare lamp hung just before the figure (not a door's Lamp, never counted) fades from `--nd-lamp-dying` to dark once, over `--nd-dur-ambient`, after a `--nd-dur-ambient / 2` wait |
| Page touches (amended 2026-11-21, D11) | none | none | room door, ledger and payment scene: a `--nd-lamp-dying` glow with a darker edge, behind the content, both fading in and out over `--nd-dur-ambient / 4` scaled by `--nd-motion-travel`; the glow gutters slowly by swelling and shrinking (`transform: scale`, `--nd-dur-ambient` alternate, `--nd-ambient-state`), so its fade and its guttering never fight; stay plate hung more crooked; ledger and payment sheet aged at the edge (inset shade under the text) with three scratches in the right margin; parchment notices (search, room door, house panel, stay and shell notices) scorched at the edge; the hall's vignette deepened. All in `src/app/witching-hour.css`, under `[data-shell="main"][data-scenery="changing"]` |
| Sound default (changed) | silent | muted until the guest enables sound | on after the first gesture |
| Cue volume, of master, when sound is on (changed) | 0 (silent) | 70% | 100% |
| Ambient bed volume, of master, when sound is on (changed) | 0 (silent) | 20% | 40% |

While `prefers-reduced-motion: reduce` matches (or `data-motion="reduced"` is set), the motion rows use the Lights On column at every level: ambient animation paused, durations 120 ms, travel 0, walking and walking in are cuts, raked strokes are simply present. `tokens.css` does this. The presentation, scenery, sound and photo grade rows do not change (R02.3.4, R02.3.9). (Amended 2026-11-21, D11.) The Witching Hour scenery rows keep their static parts under reduced motion (the nearer figure and its eyes, the lamp, the glow, the aged paper) and lose every movement: the creep does not run, the lamp stays lit because its fade is paused by `--nd-ambient-state`, and the glow does not gutter. Master gain is capped at 0.5 (R02.4.6), so the largest effective cue gain is 0.5 at Witching Hour.

### Sound resolution

| Level | Stored choice | `on` | `audible` | Control |
|---|---|---|---|---|
| lights-on | any | per choice, else false | false | not pressed, `aria-disabled`, silent |
| dusk | none | false | false | not pressed |
| dusk | `on` | true | true | pressed |
| witching-hour | none | true | true | pressed (audio starts after the first gesture) |
| witching-hour | `off` | false | false | not pressed |

## Algorithmic Pseudocode

### Resolve and apply the level

```
function resolveLevel(stored, reduced):
  if isFrightLevel(stored): return stored
  return reduced ? "lights-on" : "dusk"

function viewOf(level, reduced):
  presentation = level == "lights-on" ? "plain" : "full"
  scenery      = level == "lights-on" ? "none" : level == "dusk" ? "still" : "changing"
  motion       = (level == "lights-on" || reduced) ? "reduced" : "full"

function setFrightLevel(level):          // one synchronous task
  state.level = level
  root.setAttribute("data-fright", level)
  try storage.setItem("nd-fright", level) catch {}
  notify()                               // useSyncExternalStore flushes before paint
```

### Sound decision

```
function soundStateOf(level, choice):
  on = choice ?? (level == "witching-hour")
  silentHere = level == "lights-on"
  audible = on && !silentHere

function effectiveGains(level, audible):
  master = audible ? 0.5 : 0
  p = profileOf(level, false)            // gains do not depend on reduced motion
  return { master, cue: master * p.cueGain, bed: master * p.bedGain }

function play(cue):
  if status != "ready" or muted or !gate.allow(cue, now()): return
  build cue nodes into cueBus; stop and disconnect at the cue's end
```

### Raked drawing

```
function drawableText(text):
  chars = codePoints(text)
  if chars.length > 12: return null
  out = ""
  for ch in chars:
    base = stripCombining(NFD(ch))
    if base in a-z: base = upper(base)
    if base matches [A-Z0-9+ ] (single char): out += base
  return out

function rakedStrokes(text):
  d = drawableText(text)
  if d == null: return []
  rng = prng(fnv1a(d)); strokes = []; i = 0
  for (k, ch) in d:
    for seg in GLYPHS[ch]:                // empty for a space
      strokes.push(wobbleOvershootLean(seg, k, rng, index = i++))
  return strokes
```

## Error Handling

| Condition | What the guest sees in costume | Plain meaning | Recovery |
|---|---|---|---|
| Web Audio missing or blocked | Sound control shows "Sound unavailable" | Browser cannot play audio | None needed; all cues are silent no-ops |
| localStorage blocked | Nothing | Preferences are not remembered | Defaults apply on each visit |
| A web font fails to load | Nothing | Fallback font shown | Automatic through `font-display: swap` |
| UI SDK part renders with unstyled popup after a beta bump | Gallery e2e check fails | Styling drifted | Fix wrapper against the new `data-slot` names; bump stays unmerged |
| (new) A raked value is longer than 12 characters | The value in type, no drawing | Too long to rake | None needed; the text is complete |
| (new) A raked value has an accent or an unsupported character | The drawing without it; the text unchanged | The drawing is an echo, the text is the value | None needed |
| (changed) A tally count is above 20 | The number in type, no drawing | Too many marks to read | None needed; the number is complete |
| (changed, D10) A raked value has no drawable character although it is not empty | The value in type, no drawing | Nothing in it can be raked | None needed |
| (changed, D10) A raked value is only partly drawable ("€412") | The drawable part ("412"); the currency stays in the feature's typeset caption | The drawing is an echo, the text is the value | None needed |
| (design) `count` is not a whole number, or is negative | The number as given in type, no drawing | Not a count | The type system prevents it; the guard avoids drawing garbage |
| A required token is missing | Nearest existing token; `TODO(token)` in code | None | Request appended to `docs/handoff/token-requests.md` |

## Testing Strategy

Property tests use fast-check with at least 100 runs, carry the tag comment `// Feature: design-system, Property N: <title>`, and have the identifier (for example `P02.4`) in the test title. Failing seeds are saved as regression `examples`. Property tests are kept as hackathon evidence and are not optional. No test depends on the network, the clock or random values without control; the clock is injected.

### Unit and property tests

- `src/theme/fright.test.ts`: P02.1 and P02.12 over every level, stored value (valid, invalid, null) and reduced-motion setting; the store in jsdom with a stubbed `matchMedia` and `localStorage` (blocked, throwing, empty): attributes are set synchronously, only explicit choices are stored, the media query changing re-resolves only when nothing is stored.
- `src/theme/fright-boundary.test.ts` (R02.3.8): no file under `src/` outside `src/theme/` contains `data-fright`, `data-motion`, `nd-fright` or `prefers-reduced-motion`, in TS or CSS. The tests of `src/theme/` are excluded. A second check (D7) fails any file other than `src/components/fright-dial.tsx`, `src/sound/use-sound.ts` and the tests of `src/theme/` that imports or names `useFrightLevel`, `setFrightLevel`, `getFrightLevel` or `subscribeFright`.
- `src/sound/sound-state.test.ts`: P02.2 (gains in 0 to 0.5 and zero when not audible, for every level and choice); P02.5 (timed `play` sequences with an injected clock); the resolution table.
- `src/sound/engine.test.ts`: P02.3 with a fake `AudioContextLike` that records node creation: no node before `unlock` or after failure, no throw for any call sequence; hidden and visible handling with a 2 s ramp; `resume()` rejection leads to `Unavailable`; every cue's declared duration is 1.5 s or less.
- `src/components/raked-strokes.test.ts`: P02.6, P02.8, P02.9, P02.10 and P02.11 (changed), plus examples: "São" is drawn as SAO, a space is a gap, 12 characters draw and 13 do not, tallies of 20 draw 20 marks and 21 draw none, and `rakedBox` and `tallyBox` are stable.
- `src/components/raked-text.test.tsx` and `tally.test.tsx`: P02.7 over any text and any count (real text equals the value; the drawing is `aria-hidden`); plain presentation renders type only and uses no `--nd-blood-wet`; reduced motion renders no animation attribute; the box size is identical before and after drawing; chosen runs only at `changing` with motion `full`; struck beats chosen; a height below 40 is raised to 40.
- A contrast test reads `tokens.ts` and checks `--nd-raw` and `--nd-blood-wet` against `--nd-wood` and `--nd-wood-deep`, and `--nd-raw` blended at `--nd-opacity-struck` over each wood, for at least 3:1 (R02.8.15). Expected from the supplied values: `--nd-blood-wet` 3.23:1 on wood and 3.75:1 on wood-deep; `--nd-raw` 10.32:1 and 11.99:1; the struck mark 4.06:1 and 4.28:1. The same test checks `--nd-ecto` against `--nd-ground` at 3:1 (the halo behind the focus ring; 15.61:1).
- `scripts/lint-tokens-rules.test.ts`: P02.4 (generated lines with a colour literal in every form are reported, lines with token references only are not) and P02.13 (every generated line naming `--nd-neon`, or naming `--nd-blood-wet` outside the allowed files, is reported); the CLI output format `path:line: message`; exit codes.
- Wrapper tests in `src/components/`: wiring, ARIA parity with the bare SDK part, and the Button pending behaviour (a second press while pending does nothing). `__UI_SDK_STRICT__` is on so SDK development warnings fail the test.
- A build-time check that `global.css` plus `motion.css` stay under 20 KB gzipped.
- A mapping test over the `tokens.ts` exports: every token in the mapped groups (`color` except `--nd-blood-wet`, `space`, `radius`, `font`, `fontWeight`, `text`, `leading`, `tracking`, `shadow`, `ease`) appears as `var(--nd-...)` in `global.css`; `--nd-blood-wet` and `--nd-neon` do not appear in it; every `--nd-` name referenced in `global.css`, `motion.css` and component CSS is a key of `tokens` (`TokenName`).
- A guard that `tokens.css` and `tokens.ts` agree: every `:root` custom property in `tokens.css` is a key of `tokens` with the same value, and the reverse. It reports a mismatch to the owner and edits neither file.
- A motion audit test over `motion.css` and component CSS: nothing assigns `--nd-dur-*`, `--nd-ambient-state`, `--nd-motion-travel` or `--nd-photo-grade`; no `data-fright`, `data-motion` or `prefers-reduced-motion` appears; every ambient animation sets `animation-play-state: var(--nd-ambient-state)`; every `transform` movement in a keyframe contains `var(--nd-motion-travel)`; only `transform` and `opacity` are animated.

### Property-based testing approach

| Property | Generator | Oracle |
|---|---|---|
| P02.1 | level from the three, stored from valid, invalid and null, reduced from booleans | A reference table of the resolved level and motion profile |
| P02.2 | level, choice, so `audible` | Bounds 0 to 0.5, zero when not audible |
| P02.3 | A random sequence of `play`, `setMuted`, `setAmbient`, `setLevel`, with and without `unlock`, with a context factory that may throw or reject | Zero node creations before unlock or after failure, no exception |
| P02.4 | Prefix, a colour literal in each supported form, suffix; and token-only lines | Reported, and not reported |
| P02.5 | Sorted timestamps and cue names | For each cue, accepted starts are at least 300 ms apart |
| P02.6 | Any string; any integer | Two calls are deep equal |
| P02.7 | Any string, including empty, long and unsupported; any integer | The DOM real text equals the value |
| P02.8 | Strings of 13 or more code points | `rakedStrokes` is empty |
| P02.9 | Strings of 12 or fewer code points | The output alphabet, order and stroke source |
| P02.10 | Every supported character | Stroke count at most 7 for a digit, 14 for a letter |
| P02.11 | Integers from 0 to 20, and above 20 | `count` marks, and none |
| P02.12 | Level and reduced-motion boolean | The two iff conditions |
| P02.13 | Lines naming the two tokens, with allowed and disallowed paths | Reported unless the path is allowed |

### End-to-end tests

- Open `/gallery` at each level, assert zero serious or critical axe violations (R02.7.3), assert the three flag readouts match the level, and assert every raked value on the page has an equal text twin.
- Run the gallery once with `prefers-reduced-motion: reduce` and assert no ambient animation is running and no stroke animation runs.
- Keyboard-only pass through the gallery: every control reachable, the dial and the sound control operable, a focus ring visible.
- Check at each level that a popup of each wrapper has no default popover border or background visible (R02.2.3).
- Read the computed values of `--nd-dur-2`, `--nd-dur-3`, `--nd-dur-walk`, `--nd-ambient-state`, `--nd-motion-travel` and `--nd-photo-grade` on the root at each level, with and without reduced motion, and compare them with `motionByLevel` and `reducedMotion`. This shows that the tokens, not components, change per level.

## Correctness Properties

The thirteen properties P02.1 to P02.13 are listed in `requirements.md` with their requirement links. P02.11 is changed to cover the 20 mark limit. No new property IDs are added. The contrast check, the cue durations, the boundary scan and the CSS size are example-based tests, not properties.

## Non-functional

- A raked mark makes no network request and causes no layout shift. Drawing a 12 character value takes one frame or less on a mid-range laptop. The drawing is a few hundred SVG paths at most and is computed once per text change.
- Tokens and global CSS under 20 KB gzipped. No animation runs on layout properties; only `transform` and `opacity`.
- Ambient effects pause when the tab is hidden (`data-doc="hidden"` and the engine suspend) and use no more than one continuously animating full-viewport layer.
- Sound synthesis uses under 5% of one CPU core on a mid-range laptop while the bed plays.
- WCAG 2.2 AA for contrast, focus visibility and target size. R02.3.6 is stricter than the WCAG flash limit.

## Security Considerations

- No network calls and no secrets in this spec. The sound engine and the marks use no remote assets.
- Text from the partner API is untrusted. `RakedText` renders `text` as a text node, never as HTML, and the SVG is built from numbers returned by the pure module, not from the text.
- Only the two preference keys are stored. No guest details, session id or stay id reach storage, logs or analytics.
- CSP: the SDK's injected CSS uses constructed style sheets, so the policy needs no `'unsafe-inline'` for styles. React sets inline style values through the CSSOM, which the policy allows. Fonts are self-hosted.
- Sounds are synthesized, so there is no third-party audio asset to record in `docs/asset-licences.md`.
- Before finishing any task, check that the diff contains no key-shaped strings, no `.dev.vars` content, no private hostnames and no real personal data.

## Dependencies

- Brief 01: the shell with the `fright-dial` and `sound-control` slots, the Vitest `spa` and `node` projects, CI.
- The supplied token files in `src/theme/` (a gate for implementation).
- `@ui-sdk/react@0.1.0-beta.10` (installed 2026-11-19), React 19, Tailwind v4, fast-check, Testing Library, Playwright with axe.
- No new runtime dependency is planned. A class-name helper is not needed.
- Used by briefs 04, 05 and 06.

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

### Owner decisions on the open questions (2026-11-19)

These resolve the questions the brief left open. They are recorded here and in `docs/kiro-log.md`.

- **D1. Sound defaults.** The steering file wins. Lights On is silent. Dusk is muted until the guest enables sound. Witching Hour is on after the first gesture. When sound is on, the brief's volumes hold: cues 70% and bed 20% at Dusk, cues 100% and bed 40% at Witching Hour. R02.4.4 therefore defaults to muted, not unmuted, and the brief's "unmuted default" question is superseded. Affects R02.3.5 (changed) and R02.4.4 (changed). The brief's 40% cue volume at Lights On is replaced by silence.
- **D2. Transition lengths.** Use the duration tokens, never raw milliseconds. Scene moves use `--nd-dur-walk`. Replaces the brief's 150, 250 and 400 ms. Affects R02.3.5 (changed) and `FrightProfile`. **Superseded in part by the supplied tokens (commit `28b20ce`):** the original reading gave Lights On `--nd-dur-1`, Dusk `--nd-dur-2` and Witching Hour `--nd-dur-3`. `tokens.css` gives Witching Hour the Dusk values and resolves `--nd-dur-2` and `--nd-dur-3` to 120 ms at Lights On, so a control transition is `--nd-dur-2` at every level and the tokens set its length. The files win.
- **D3. Flash limit.** The steering file wins. No region changes luminance more than once per second, and no full-screen brightness change is faster than half a second. Replaces "3 times in one second" in R02.3.6 (changed).
- **D4. Spaces count towards the 12 character limit.** A value longer than 12 characters is not drawn and is shown in type only (R02.8.6).
- **D5. `Tally` draws up to 20 marks.** Above 20 it draws nothing and shows the number in type. Brief 04 allows up to 40 guests, which is too many marks to read. Affects R02.8.16 (changed), R02.7.4 (changed) and P02.11 (changed).

- **D6. Sound at Lights On.** Lights On is silent whatever `nd-sound` holds. The sound control stays visible and focusable with `aria-disabled` and a short description ("Silent at Lights On. Choose Dusk or Witching Hour for sound."), checked against `copy-voice.md`. The stored choice is never changed at Lights On, so leaving Lights On restores it. Affects R02.4.3 (changed) and R02.4.4 (changed).
- **D7. Level API.** Confirmed. `fright.ts` exports `useFrightLevel`, `setFrightLevel`, `getFrightLevel` and `subscribeFright` for `fright-dial.tsx` and the sound engine only. Features read `useFrightView`. The fright-boundary test fails any other file that imports or names them. Reading of "the sound engine": the importer is `src/sound/use-sound.ts`, the bridge that connects the pure `engine.ts` to the store; `engine.ts` receives the level through `setLevel` and imports nothing from `fright.ts`. `getReducedMotion` is not exported, because it is not in the confirmed list. Affects R02.3.7 (changed) and R02.3.8 (changed).
- **D8. File names.** Confirmed. Files are kebab-case (`raked-text.tsx`, `tally.tsx`, `raked-strokes.ts`, `use-sound.ts`), and one wrapper file holds all the parts of one SDK component. The R02.5.6 allowlist is `src/components/raked-text.tsx`, `src/components/tally.tsx` and `src/components/raked-text.css`. Affects R02.2.1 (changed) and R02.5.6 (changed).
- **D9. Lint exemption.** Confirmed for exactly `src/theme/tokens.css` and `src/theme/tokens.ts`, the same for R02.5.5 and R02.5.6. The rest of `src/theme/` is not exempt: `global.css`, `motion.css` and `fright.ts` fail the lint if they refer to `--nd-blood-wet` or `--nd-neon`. Affects R02.5.5 (changed), R02.5.6 (changed) and P02.13 (changed).
- **D10. Nothing drawable.** Confirmed. When `drawableText(text)` is empty but `text` is not, the value is shown in type, like the over-12 case. A value that is only partly drawable (for example "€412") draws the drawable part, and the currency stays in the typeset caption beside it, as the steering file requires. Affects R02.8.6 (changed), R02.7.4 (changed) and P02.8 (changed).
- **D11. Witching Hour: hall plus every page (2026-11-21, owner UAT).** At UAT Witching Hour looked the same as Dusk: the tokens give it the Dusk motion values, the figure's eyes sat at 0.15 opacity on a figure about 60 px tall, the creep could never bring the figure nearer than the clearance behind the eighth drawn door, the dying lamp was not built and the stay pages ignored the level. The owner chose "hall plus every page". Adds R02.3.11 and R02.3.12 and the two amended rows of the Design table. The Shell mirrors the scenery flag as `data-scenery` on its `<main>`; the page touches live in one stylesheet, `src/app/witching-hour.css`, and the hall's changes in the hall (spec 04, amended the same day: P04.18 now counts only the drawn doors, which stop short of the figure). The dying lamp is a bare bulb near the figure, not a door's Lamp, so it never misstates progress. No raked mark is added to the ledger or payment page (they stay typeset), and the search door is left for a follow-up.


## Open questions

- **Contrast of blood-wet on wood (resolved).** The supplied `--nd-blood-wet` is `#d91822`. It reaches 3.23:1 on `--nd-wood` and 3.75:1 on `--nd-wood-deep`, so R02.8.15 holds. The earlier value `#cf1420` gave 2.97:1. If a later token change drops the pair under 3:1, the contrast test fails, the request goes to `docs/handoff/token-requests.md`, and the component does not change a mark's colour to compensate.
- **Motion flag in `RakedText`.** The `motion` flag decides only whether `data-arrive` and `data-run` exist. Durations, distances and play state come from tokens, so no component branches on the level for motion values. This reading keeps R02.8.11 (no animation attribute under reduced motion) testable. Confirm.
- **Mark shadow colour: `--nd-gouge` or the wood tokens.** R02.8.9 says shadows come from `--nd-wood` and `--nd-wood-deep`, with no other colour in a mark. The supplied tokens define `--nd-gouge` as "the dark copy under each raked sliver", and this design and task 5.3 use it. D6 to D10 did not cover this, so R02.8.9 is unchanged and the two disagree. Either R02.8.9 becomes (changed) and names `--nd-gouge`, or the design goes back to the wood tokens.
- Open from the brief: none remain on palette or typefaces. Missing tokens go to `docs/handoff/token-requests.md`. No gap is known after reading the supplied files, and `docs/handoff/token-requests.md` does not exist yet.
