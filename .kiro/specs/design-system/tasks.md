# Implementation Plan: Design System

## Overview

The implementation is TypeScript in strict mode in `src/`, `scripts/` and `public/`. It builds from the bottom: the token gate and the theme layer, then the pure modules with their property tests (fright, sound state, raked strokes, lint rules), then the parts that wrap them (store, engine, `RakedText`, `Tally`), then the UI SDK wrappers, the header controls, the lint CLI, and last the gallery and its end-to-end tests. Each pure module is followed by its property test sub-task.

**Gate.** `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css` and `src/theme/fonts/` exist (commit `28b20ce`). They are supplied by the owner from outside Kiro and are read-only. Never create, edit, reformat or regenerate them, and never create substitutes. Task 1.1 re-checks that all four paths exist. If any is missing, stop and ask the owner (R02.1.1, R02.1.4). The files win wherever `design.md` or the steering file differs from them.

**Motion and grading come from the tokens.** `tokens.css` already changes `--nd-dur-2`, `--nd-dur-3`, `--nd-dur-walk`, `--nd-ambient-state`, `--nd-motion-travel` and `--nd-photo-grade` by level and under reduced motion. `motion.css` and components never set these, and never branch on the level for them. Ambient animations use `animation-play-state: var(--nd-ambient-state)`, movement distances are multiplied by `var(--nd-motion-travel)`, hotel photos use `filter: var(--nd-photo-grade)`. A `0s` duration is a cut, so nothing waits for `transitionend` or `animationend`.

Conventions that apply to every task:

- Files use kebab-case names. Tests are colocated, and property tests sit in a `describe("properties")` block in the same file.
- Every property test uses fast-check with at least 100 runs, carries the tag comment `// Feature: design-system, Property N: <title>`, and has its identifier (for example `P02.4`) in the test title. Failing seeds are saved as regression `examples`. Property tests are not optional: they are hackathon evidence.
- Tests run with `FIXTURE_MODE="true"`. The clock is injected. No test calls the network.
- A task is done only when its tests pass and `npm run typecheck` is clean. Failing tests are never deleted, skipped or weakened.
- Use tokens only. No raw colour, spacing, radius, font or duration values outside `src/theme/` (the token files themselves are not edited). All raw colour lives in the token files; build recipes from the tokens (surfaces, and `color-mix()` over `--nd-lamp` for lamplight). A missing token goes to `docs/handoff/token-requests.md`, the nearest token is used, and the spot gets a `TODO(token)` comment.
- Focus is the `--nd-ecto` outline plus `box-shadow: var(--nd-shadow-focus)`. A part that sets its own `box-shadow` lists the halo first.
- Import `FrightLevel`, `FRIGHT_LEVELS`, `motionByLevel` and `reducedMotion` from `src/theme/tokens.ts`. Do not define them again.
- UI SDK code is never written from memory. Before each wrapper task, re-read the component page under `node_modules/@ui-sdk/react/docs/components/` and the skill under `node_modules/@ui-sdk/core/skills/ui-sdk/`. Import each component from its own path. Import `@ui-sdk/*` only inside `src/components/`.
- Do not use `any`. Comment only the reason for something non-obvious.
- Before finishing any task, check that the diff has no key-shaped strings, no `.dev.vars` content, no private hostnames and no real personal data.
- Owner decisions D1 to D10 of 2026-11-19 (see `design.md`) apply: sound defaults follow the steering file, durations use `--nd-dur-*` tokens, the flash limit is once per second and half a second, spaces count towards 12, `Tally` draws up to 20 marks, Lights On is silent whatever `nd-sound` holds and never changes it, the level API is for the dial and the sound bridge only, files are kebab-case with one wrapper file per SDK component, the lint exempts exactly `tokens.css` and `tokens.ts`, and a value with nothing drawable is shown in type.
- Out of scope: feature screens, the hall and its scenery (briefs 04 and 05), the coin cue (phase 2), stretch visuals.

## Tasks

- [x] 1. Gate and token inventory
  - [x] 1.1 Confirm the supplied files exist and take stock of the tokens
    - Check that all four paths exist: `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css`, `src/theme/fonts/`. If any is missing, stop and ask the owner. Do not continue.
    - Read `src/theme/tokens.css`, `src/theme/tokens.ts` and the steering file `night-desk-design.md` in full. Confirm that every role in `design.md` "Palette and type" has a token (`--nd-ecto`, `--nd-shadow-focus`, `--nd-raw`, `--nd-gouge`, `--nd-opacity-struck`, `--nd-blood`, `--nd-blood-wet`, `--nd-blood-dry`, `--nd-wood`, `--nd-wood-deep`, `--nd-brass-plate`, `--nd-scrim`, `--nd-veil`, the `--nd-z-*` layers, and the space, radius, font, text and duration scales), and that `--nd-neon` is not defined.
    - If a role has no token, create `docs/handoff/token-requests.md` if it does not exist and append a request. Do not add or edit tokens. None is expected.
    - Compute the contrast from the real values, and record it in the `docs/kiro-log.md` row for this task. Expected: `--nd-blood-wet` 3.23:1 on `--nd-wood` and 3.75:1 on `--nd-wood-deep`; `--nd-raw` 10.32:1 and 11.99:1; `--nd-raw` blended at `--nd-opacity-struck` about 4.06:1 and 4.28:1; `--nd-ecto` on `--nd-ground` 15.61:1. Report any pair under 3:1 to the owner.
    - Confirm that `tokens.css` varies `--nd-dur-2`, `--nd-dur-3`, `--nd-dur-walk`, `--nd-ambient-state`, `--nd-motion-travel` and `--nd-photo-grade` by `data-fright` and reduced motion, and that `tokens.ts` `motionByLevel` and `reducedMotion` match. Write the answer in a comment at the top of `motion.css` when that file is written (task 2.1).
    - _Requirements: 2.1.1, 2.1.3, 2.1.4, 2.8.9, 2.8.15_

- [x] 2. Theme layer
  - [x] 2.1 Write `src/theme/global.css` and `src/theme/motion.css`
    - `global.css`: `@layer ui-sdk;` first, then `@import "tailwindcss";`, then imports of `tokens.css`, `fonts.css` and `motion.css`. Check the Tailwind v4 theme namespaces in the installed docs. A `@theme` block that clears the default palette and scales and maps the groups of `tokens.ts` listed in `design.md` "What `global.css` maps" (`color` except `--nd-blood-wet`, `space`, `radius`, `font`, `fontWeight`, `text`, `leading`, `tracking`, `shadow`, `ease`) with `var(--nd-...)`. Leave `surface`, `mark`, `size`, `z`, `opacity`, `duration`, `motion` and `filter` unmapped. Add the `nd-hover` and `nd-focus` custom variants and the base styles: body in `--nd-font-ui` at `--nd-text-2` and `--nd-leading-body`; one `:focus-visible` rule `outline: var(--nd-focus-width) solid var(--nd-ecto); outline-offset: var(--nd-focus-offset); box-shadow: var(--nd-shadow-focus)`; a minimum target utility from `--nd-target-min`.
    - `motion.css`: no per-level selector and no assignment of `--nd-dur-*`, `--nd-ambient-state`, `--nd-motion-travel` or `--nd-photo-grade`. `.nd-transition` (opacity only, `var(--nd-dur-2)`, `var(--nd-ease-out)`), `.nd-ambient` (opacity-only keyframe, `var(--nd-dur-ambient)`, `var(--nd-ease-in-out)`, `animation-play-state: var(--nd-ambient-state)`), the paused-when-hidden rule on `html[data-doc="hidden"]`, and the keyframes `nd-rake-in` and `nd-rake-run`. Animate only `transform` and `opacity`, and write every movement as `calc(<space token> * var(--nd-motion-travel))`. A full-viewport brightness change uses `--nd-dur-walk`, never `--nd-dur-1` to `--nd-dur-3`.
    - Import `global.css` from `src/main.tsx`.
    - _Requirements: 2.1.2, 2.1.3, 2.1.5, 2.3.4, 2.3.5, 2.3.6, 2.6.1, 2.6.3, 2.6.7_
  - [x] 2.2 Add the CSP nonce meta tag
    - Add `<meta property="csp-nonce" />` without a nonce attribute to `index.html`, so the SDK uses constructed style sheets.
    - _Requirements: 2.2.2_
  - [x] 2.3 Add theme tests
    - A mapping test over the `tokens.ts` exports: every token in the mapped groups appears as `var(--nd-...)` in `global.css`; `--nd-blood-wet` and `--nd-neon` do not appear in it; every `--nd-` name used in `global.css`, `motion.css` and component CSS is a `TokenName`.
    - A guard that `tokens.css` and `tokens.ts` agree name for name and value for value. On a mismatch it fails with the names and edits neither file.
    - A motion audit test: `motion.css` and component CSS assign none of `--nd-dur-*`, `--nd-ambient-state`, `--nd-motion-travel` or `--nd-photo-grade`; no `data-fright`, `data-motion` or `prefers-reduced-motion` appears in them; every ambient animation sets `animation-play-state: var(--nd-ambient-state)`; every keyframe movement contains `var(--nd-motion-travel)`; only `transform` and `opacity` are animated; each duration is a token.
    - A size check: the built CSS is under 20 KB gzipped (add to `scripts/check-bundle-size.mjs` or a new script, matching how that script works).
    - _Requirements: 2.1.2, 2.1.3, 2.3.6_

- [x] 3. Fright dial store
  - [x] 3.1 Write the pure resolvers in `src/theme/fright.ts`
    - Import `FrightLevel`, `FRIGHT_LEVELS`, `DEFAULT_FRIGHT_LEVEL`, `motionByLevel` and `reducedMotion` from `./tokens`. Do not define the level type or list again. Export `FrightView`, `FrightProfile`, `isFrightLevel`, `resolveLevel`, `viewOf` and `profileOf` as in `design.md`. `profileOf` takes its motion fields (`durMs`, `ambientState`, `travel`) from `motionByLevel`, overlaid with `reducedMotion` when reduced motion is set. Only the gains are defined here: 0 and 0 at Lights On, 0.7 and 0.2 at Dusk, 1 and 0.4 at Witching Hour, independent of reduced motion. Build the six snapshots from `FRIGHT_LEVELS`.
    - _Requirements: 2.3.1, 2.3.2, 2.3.5, 2.3.7, 2.3.9_
  - [x] 3.2 Write property tests for the resolvers
    - **Property 1: Resolved level and motion profile (P02.1)**
    - **Property 12: Presentation and motion flags (P02.12)**
    - In `src/theme/fright.test.ts`. Generate levels, stored values (valid, invalid, null) and reduced-motion booleans, and compare with a reference table. Check the motion fields of `profileOf` against the literal values in the steering file's "Motion per level" table (120, 240, 480 and 1000 ms, running and 1 at Dusk and Witching Hour; 120, 120, 120 and 0 ms, paused and 0 at Lights On and under reduced motion).
    - **Validates: Requirements 2.3.2, 2.3.4, 2.3.7, 2.3.9**
  - [x] 3.3 Write the store, root attributes and hooks
    - In the same file: module-start initialisation (storage read in try/catch, media query, root attributes `data-fright` and `data-motion`, `data-doc` from `visibilitychange`), `setFrightLevel`, `getFrightLevel`, `subscribeFright`, `useFrightLevel` and `useFrightView` (no `getReducedMotion` export; D7) on `useSyncExternalStore` over six frozen snapshots.
    - A level change writes the attribute, storage and subscribers in one synchronous task. The default is never written. A media query change re-resolves the level only when nothing is stored.
    - Import it for its side effect from `src/main.tsx` before `createRoot`.
    - _Requirements: 2.3.2, 2.3.3, 2.3.4, 2.3.7, 2.3.10_
  - [x] 3.4 Write store tests and the boundary scan
    - jsdom tests with a stubbed `matchMedia` and `localStorage` (empty, blocked, throwing): attributes are set before the call returns, flags update with them, a stored invalid value is ignored, `data-motion` is set only while the query matches.
    - `src/theme/fright-boundary.test.ts`: no file under `src/` outside `src/theme/` contains `data-fright`, `data-motion`, `nd-fright` or `prefers-reduced-motion`. A second check (D7): no file other than `src/components/fright-dial.tsx`, `src/sound/use-sound.ts` and the tests of `src/theme/` imports or names `useFrightLevel`, `setFrightLevel`, `getFrightLevel` or `subscribeFright`. Add a fixture file that does, and assert the test fails on it.
    - _Requirements: 2.3.3, 2.3.4, 2.3.8, 2.3.10_
  - [x] 3.5 Checkpoint
    - Run the theme tests and `npm run typecheck`. Ask the owner if anything is unclear.

- [x] 4. Sound
  - [x] 4.1 Write the pure module `src/sound/sound-state.ts`
    - `MASTER_CAP`, `CUE_MIN_GAP_MS`, `BED_FADE_IN_S`, `MUTE_RAMP_S`, `soundStateOf`, `effectiveGains`, `createCueGate`. Defaults follow D1.
    - _Requirements: 2.3.5, 2.4.3, 2.4.4, 2.4.6_
  - [x] 4.2 Write property tests for gains and the cue gate
    - **Property 2: Effective gains stay in range and are zero when muted (P02.2)**
    - **Property 5: A cue starts at most once per 300 ms (P02.5)**
    - In `src/sound/sound-state.test.ts`. Include the resolution table (level and stored choice to `audible`) as examples, and check that Lights On is never audible.
    - **Validates: Requirements 2.3.5, 2.4.4, 2.4.6**
  - [x] 4.3 Write the cues in `src/sound/cues.ts`
    - `door-knock`, `key-jingle` and `pen-scratch` synthesized with oscillators, filtered noise and gain envelopes. Each declares `durationSec` of 1.5 or less. No audio files.
    - _Requirements: 2.4.2_
  - [x] 4.4 Write the engine in `src/sound/engine.ts`
    - `createSoundEngine(deps)` with injected `createContext`, `now` and `doc`. States: Locked, Ready, Muted, Suspended, Unavailable. No node before `unlock`. Master gain capped at 0.5, ramped to 0 within `MUTE_RAMP_S` on mute. The ambient bed from a small node graph, suspended when the document is hidden and faded in over 2 s when it is visible, audible and unmuted. A rejected `resume()` or a missing constructor moves to Unavailable, where every call is a silent no-op.
    - _Requirements: 2.4.1, 2.4.2, 2.4.3, 2.4.5, 2.4.6, 2.4.7_
  - [x] 4.5 Write property tests and unit tests for the engine
    - **Property 3: No audio node and no throw before unlock or after failure (P02.3)**
    - In `src/sound/engine.test.ts` with a fake `AudioContextLike` that records node creation. Also: hidden and visible handling with the 2 s ramp, `resume()` rejection, mute ramp inside 100 ms, each cue's `durationSec` of 1.5 or less.
    - **Validates: Requirements 2.4.1, 2.4.3, 2.4.5, 2.4.7**
  - [x] 4.6 Write `src/sound/use-sound.ts` and `installSound`
    - `installSound()` adds one-shot capture listeners for `pointerdown` and `keydown` that call `unlock`, subscribes to the fright store and the stored choice, and calls `setLevel` and `setMuted(!audible)`. `useSound()` returns `{ play, setAmbient, status, pressed, silentHere, toggle }`. `toggle` writes `nd-sound` in try/catch; at Lights On it does nothing and writes nothing, so the stored choice is untouched (D6). Test that a stored `on` or `off` is the same after a visit to Lights On and back. `use-sound.ts` is the only sound file that imports the level API (D7). Call `installSound()` from `src/main.tsx`.
    - Test the hook in jsdom: first gesture unlocks once, a level change updates audibility, storage failures are swallowed.
    - _Requirements: 2.4.1, 2.4.3, 2.4.4_
  - [x] 4.7 Checkpoint
    - Run the sound tests and `npm run typecheck`. Ask the owner if anything is unclear.

- [x] 5. Raked marks
  - [x] 5.1 Write the pure module `src/components/raked-strokes.ts`
    - Export `MAX_RAKED_CHARS`, `MAX_TALLY_MARKS` (20), `LEAN_DEG`, `Stroke`, `seedOf`, `drawableText`, `rakedStrokes`, `tallyStrokes`, `Sliver`, `sliversOf`, `rakedBox`, `tallyBox`, `strikeStroke` and `runnelsOf`. Character table of segment-display skeletons (digits up to 7 strokes, letters up to 14). Count code points; spaces count. Drop accents by NFD and combining-mark removal, upper-case a to z, skip other characters. FNV-1a seed and a small seeded PRNG, with no `Math.random` and no clock. Wobble, overshoot and an 11 degree lean applied to final coordinates. Three slivers per stroke, tapered, with a shadow offset down and right. Tally marks in fives, up to 20.
    - Reimplement from the description in `design.md`. Do not copy `docs/design/residential-floor-mockup.html`.
    - _Requirements: 2.8.2, 2.8.3, 2.8.4, 2.8.5, 2.8.6, 2.8.7, 2.8.14, 2.8.16, 2.8.17_
  - [x] 5.2 Write property tests for the drawing
    - **Property 6: Strokes are deterministic (P02.6)**
    - **Property 8: Over 12 characters draws nothing (P02.8)**
    - **Property 9: The drawn alphabet and order (P02.9)**
    - **Property 10: Stroke count limits per character (P02.10)**
    - **Property 11: Tally marks equal the count, up to 20, and none above (P02.11, changed)**
    - In `src/components/raked-strokes.test.ts`. Add examples: "São" draws as SAO, a space is a gap, 12 characters draw and 13 do not, 20 marks draw and 21 do not, `rakedBox` is stable for equal input.
    - **Validates: Requirements 2.8.2, 2.8.3, 2.8.5, 2.8.6, 2.8.7, 2.8.14, 2.8.16**
  - [x] 5.3 Write `RakedText`, `Tally` and `raked-text.css`
    - `src/components/raked-text.tsx`, `src/components/tally.tsx`, `src/components/raked-text.css`. Render rules as in `design.md`: flags from `useFrightView` only; height raised to 40; type mode for plain presentation, over 12 characters, nothing drawable while the text is not empty (D10), and a tally above 20; a partly drawable value such as "€412" draws "412" and leaves the currency to the feature's caption; drawn mode with the reserved box, a visually hidden real text equal to the value, and an `aria-hidden` SVG keyed on the text; rest, chosen and struck states with `struck` first; arrival animation only when motion is `full`; trails only at `changing` and `full` for a chosen, not struck mark. No label, unit or caption added.
    - Colours: `--nd-raw` at rest, `--nd-blood-wet` chosen (only in `raked-text.css`), `--nd-gouge` for the dark copy under each sliver. A struck mark uses `opacity: var(--nd-opacity-struck)`. Do not choose an opacity of your own and do not define `STRUCK_OPACITY`. The minimum height is the number in `mark['--nd-mark-1']` from `tokens.ts`. Arrival and trail animations take their durations from tokens, multiply movement by `var(--nd-motion-travel)`, and set `animation-play-state: var(--nd-ambient-state)` on the trail. The `motion` flag only decides whether `data-arrive` and `data-run` exist.
    - _Requirements: 2.3.8, 2.8.1, 2.8.6, 2.8.8, 2.8.9, 2.8.10, 2.8.11, 2.8.12, 2.8.13, 2.8.15, 2.8.16, 2.8.17, 2.8.18_
  - [x] 5.4 Write property tests and component tests for the marks
    - **Property 7: The real text equals the value (P02.7)**
    - In `src/components/raked-text.test.tsx` and `tally.test.tsx`. Generate any string (including empty, over 12 characters and unsupported) and any integer. Also: the drawing is `aria-hidden`; the plain presentation renders type only with no `--nd-blood-wet`; reduced motion renders no animation attribute; the box size is the same before and after drawing; chosen runs only at `changing` and `full`; struck beats chosen; a height below 40 becomes 40; a value with nothing drawable shows in type, and "€412" draws as 412 with the real text "€412" unchanged (D10).
    - A contrast test from `tokens.ts` for `--nd-raw`, `--nd-blood-wet` and `--nd-raw` blended at `--nd-opacity-struck`, each against `--nd-wood` and `--nd-wood-deep`, at 3:1, and for `--nd-ecto` against `--nd-ground` at 3:1. The supplied values are expected to pass (3.23:1 and 3.75:1 for `--nd-blood-wet`; about 4:1 for a struck mark). If a later token change fails, do not change the marks; report it to the owner and append to `docs/handoff/token-requests.md`.
    - **Validates: Requirements 2.8.8, 2.8.11, 2.8.12, 2.8.13, 2.8.15, 2.8.16**
  - [x] 5.5 Checkpoint
    - Run the marks tests and `npm run typecheck`. Ask the owner if anything is unclear.

- [x] 6. UI SDK wrappers
  - [x] 6.1 Set up the SDK test environment
    - In `src/test-setup.ts` add the jsdom stubs from the skill's `testing.md` (popover, animations, `scrollIntoView`, `checkVisibility`, `ResizeObserver`, the popover display rule) and `globalThis.__UI_SDK_STRICT__ = true`. Do not weaken existing setup.
    - _Requirements: 2.2.2_
  - [x] 6.2 Button and Field with Input
    - `src/components/button.tsx`, `field.tsx`, `input.tsx`. Primary variant in `--nd-blood`. Style `data-pending` and `data-disabled`. Field errors in `--nd-ember`. Tests: names and callbacks, ARIA parity with the bare SDK part, a second press while pending does nothing (R02.2.5 is the SDK's behaviour, so test it).
    - _Requirements: 2.2.1, 2.2.2, 2.2.4, 2.2.5, 2.6.1, 2.6.3, 2.6.4_
  - [x] 6.3 Number Input, Select and Listbox
    - `src/components/number-input.tsx`, `select.tsx`, `listbox.tsx`. Fully style the Select popup. Selected state shown in type and by its own styling, never in `--nd-ecto`. Tests as in 6.2.
    - _Requirements: 2.2.1, 2.2.2, 2.2.3, 2.6.7_
  - [x] 6.4 Combobox and Date Picker
    - `src/components/combobox.tsx`, `date-picker.tsx`. Fully style both popups, including the calendar parts exported from the Date Picker entry. Tests as in 6.2, plus keyboard open and close and focus return.
    - _Requirements: 2.2.1, 2.2.2, 2.2.3_
  - [x] 6.5 Dialog and Alert Dialog
    - `src/components/dialog.tsx`, `alert-dialog.tsx`. Style content, backdrop and exit with `data-starting-style` and `data-ending-style`. A dialog always has a close control. Tests: Cancel and confirm each do what they say, and focus returns to the trigger.
    - _Requirements: 2.2.1, 2.2.2, 2.2.3_
  - [x] 6.6 Tabs, Carousel, Toast and Progress
    - `src/components/tabs.tsx`, `carousel.tsx`, `toast.tsx`, `progress.tsx`. Toast exports the region component for the shell. Progress keeps the SDK's `role="progressbar"`. Tests as in 6.2.
    - _Requirements: 2.2.1, 2.2.2, 2.6.4_
  - [x] 6.7 Header controls and costume heading
    - `src/components/fright-dial.tsx` (Segmented Control, `aria-label="Fright level"`, labels "Lights On", "Dusk", "Witching Hour"), `sound-toggle.tsx` (Toggle, `aria-label="Sound"`, pressed state, "Sound unavailable" description, and at Lights On `aria-disabled`, not pressed, with the description "Silent at Lights On. Choose Dusk or Witching Hour for sound.", D6), `costume-heading.tsx` (costume wording with the plain meaning beside it). Replace the two placeholder `div`s in `src/app/Shell.tsx` with the dial and the sound control. Check any new user-facing string against `copy-voice.md`.
    - Tests: the dial shows the stored level and writes `data-fright` and `nd-fright` on change; the sound control reports pressed and aria-disabled correctly for each row of the sound resolution table.
    - _Requirements: 2.3.1, 2.3.3, 2.4.3, 2.6.4, 2.6.5, 2.6.6_
  - [x] 6.8 Checkpoint
    - Run the component tests and `npm run typecheck`. Ask the owner if anything is unclear.

- [x] 7. Token lint
  - [x] 7.1 Write `scripts/lint-tokens-rules.mjs` and its declaration file
    - `checkLine` and `scopeOf` as in `design.md`: colour literals (hex, `rgb(`, `hsl(`, `oklch(`, named colours in colour properties, React style objects and Tailwind arbitrary values), the SDK import rule outside `src/components/`, `--nd-neon` anywhere under `src/` except exactly `src/theme/tokens.css` and `src/theme/tokens.ts`, and `--nd-blood-wet` except in those two files, `src/components/raked-text.tsx`, `src/components/tally.tsx` and `src/components/raked-text.css` (D8, D9). The rest of `src/theme/` is not exempt. Token references and `currentColor` pass.
    - _Requirements: 2.5.1, 2.5.2, 2.5.5, 2.5.6_
  - [x] 7.2 Write property tests for the lint rules
    - **Property 4: Colour literals are reported and token-only lines are not (P02.4)**
    - **Property 13: Retired and restricted tokens are reported (P02.13)**
    - In `scripts/lint-tokens-rules.test.ts`. Generate lines with each colour form and each of the two tokens, with allowed and disallowed paths, including `src/theme/global.css`, `src/theme/motion.css` and `src/theme/fright.ts`, which must be reported (D9). Add examples for the false positives to avoid: `href="#main"`, `#root` selectors and ids.
    - **Validates: Requirements 2.5.1, 2.5.5, 2.5.6**
  - [x] 7.3 Write the CLI and wire it into `npm run lint`
    - `scripts/lint-tokens.mjs` walks `src/`, applies the rules, prints one `path:line: message` per violation to stderr, and exits 1 when there is any. Node APIs only, so it runs on Windows and Linux.
    - In `package.json`: `"lint:tokens": "node scripts/lint-tokens.mjs"` and `"lint": "eslint . && npm run lint:tokens"`. Confirm `.github/workflows/ci.yml` runs `npm run lint` (it does at the time of writing).
    - CLI tests: output format, exit codes, a fixture tree with a violation in each rule.
    - _Requirements: 2.5.1, 2.5.2, 2.5.3, 2.5.4, 2.5.5, 2.5.6_
  - [x] 7.4 Run the lint over the repo
    - Run `npm run lint:tokens` and fix every violation in code written by this spec. Do not edit the supplied token files.
    - _Requirements: 2.5.1, 2.5.5, 2.5.6_

- [x] 8. Gallery and end-to-end tests
  - [x] 8.1 Write the gallery
    - `src/features/gallery/gallery.tsx` and the `/gallery` route in `src/app/routes.tsx`. One section per wrapper with default, hover and focus (`data-preview`), pending, invalid, disabled and open states (Dialog `inline` with `modal="trap-focus"`). The dial, the sound control and one button per cue. The raked section with the values of R02.7.4 (a word, a date, a total, a chosen mark, a struck mark, an accent, an unsupported character, a value with nothing drawable, a partly drawable value such as "€412", a value over 12 characters, and tallies of 1, 2, 5, 20 and 21). A readout of the three flags. `<meta name="robots" content="noindex">`. Wrappers and shared components only; no SDK import and no raw values.
    - Add `public/_headers` with `X-Robots-Tag: noindex` for `/gallery`.
    - _Requirements: 2.7.1, 2.7.2, 2.7.4, 2.7.5, 2.2.4_
  - [x] 8.2 Write the gallery e2e tests
    - In `e2e/`. At each level: zero serious or critical axe violations; the flag readouts match; every raked value has an equal text twin; popups have no default popover styling. Once with `prefers-reduced-motion: reduce`: no ambient or stroke animation is running. One keyboard-only pass: every control reachable and operable, focus ring visible with the `--nd-shadow-focus` halo. At each level, with and without reduced motion, read the computed `--nd-dur-2`, `--nd-dur-3`, `--nd-dur-walk`, `--nd-ambient-state`, `--nd-motion-travel` and `--nd-photo-grade` on the root and compare them with `motionByLevel` and `reducedMotion` from `tokens.ts`.
    - _Requirements: 2.2.3, 2.3.4, 2.6.1, 2.6.2, 2.7.3, 2.8.8_
  - [x] 8.3 Checkpoint
    - Run `npm run typecheck`, `npm test`, `npm run lint`, `npm run build` and `npm run test:e2e`. Ask the owner if anything is unclear.

- [x] 9. Close out
  - [x] 9.1 Final checks and evidence
    - Confirm `git status` shows no change under the four supplied token paths from this spec's work.
    - Scan the diff for key-shaped strings, private hostnames and real personal data.
    - Check the non-functional targets that can be measured: CSS size, the single full-viewport animated layer, the CPU use of the bed (a manual check, recorded in the log).
    - Append the closing row to `docs/kiro-log.md`, including anything Kiro got wrong and how it was corrected.
    - _Requirements: 2.1.1, 2.3.6, 2.8.14_


## Follow-ups from 2026-11-20 audit

- [x] F1. Gallery: show hover, focus, invalid and disabled states for every wrapper, and show Combobox, Date Picker and Alert Dialog open. _Requirements: R02.7.1_
- [x] F2. Make marks at height 40 draw a glyph near 40 px by excluding padding and trail room from the height. _Requirements: R02.8.15_
- [x] F3. Use `--nd-dur-walk` for the dialog backdrop fade, since it changes the whole viewport. _Requirements: R02.3.6_
- [x] F4. Unlock audio on `click`, `keydown` or `touchend` as well as `pointerdown`. _Requirements: R02.4.4_
- [x] F5. Give the carousel indicator a target size and tabs and toast actions a minimum width. _Requirements: R02.6.3_
- [x] F6. Scope the global `header` and `main` selectors in `global.css` to the shell. _Requirements: R02.1.2_
- [x] F7. Fix the double-prefixed Tailwind utility names (`--radius-radius-1`, `--font-font-ui`). Do this before features 04 to 06. _Requirements: R02.1.2_
- [x] F8. Token lint gaps: scan test files and fixtures where possible, catch multi-line declarations, scan `.jsx`, and stop flagging HTML entities as hex. _Requirements: R02.9_
- [x] F9. Let `DialogContent` omit its built-in Close button when the caller supplies one. _Requirements: R02.7_
- [x] F10. Add a currency to the gallery toast "The total is now 412." _Requirements: R02.7.1_


## Follow-ups from 2026-11-20 audit

- [x] F1. Gallery: show hover, focus, invalid and disabled states for every wrapper, and show Combobox, Date Picker and Alert Dialog open. _Requirements: R02.7.1_
- [x] F2. Make marks at height 40 draw a glyph near 40 px by excluding padding and trail room from the height. _Requirements: R02.8.15_
- [x] F3. Use `--nd-dur-walk` for the dialog backdrop fade, since it changes the whole viewport. _Requirements: R02.3.6_
- [x] F4. Unlock audio on `click`, `keydown` or `touchend` as well as `pointerdown`. _Requirements: R02.4.4_
- [x] F5. Give the carousel indicator a target size and tabs and toast actions a minimum width. _Requirements: R02.6.3_
- [x] F6. Scope the global `header` and `main` selectors in `global.css` to the shell. _Requirements: R02.1.2_
- [x] F7. Fix the double-prefixed Tailwind utility names (`--radius-radius-1`, `--font-font-ui`). Do this before features 04 to 06. _Requirements: R02.1.2_
- [x] F8. Token lint gaps: scan test files and fixtures where possible, catch multi-line declarations, scan `.jsx`, and stop flagging HTML entities as hex. _Requirements: R02.9_
- [x] F9. Let `DialogContent` omit its built-in Close button when the caller supplies one. _Requirements: R02.7_
- [x] F10. Add a currency to the gallery toast "The total is now 412." _Requirements: R02.7.1_


## Amendment 2026-11-21 (owner UAT, D11): Witching Hour differs from Dusk on the hall and every page

- [x] A1. Amend the steering levels table, R02.3.11, R02.3.12 and the Design table before building. _Requirements: R02.3.5, R02.3.11, R02.3.12_
- [x] A2. Mirror the scenery flag as `data-scenery` on the Shell's `<main>`; put the page touches in `src/app/witching-hour.css` (stay scene and room door glow, stay plate, aged and scratched sheets, scorched notices, the hall's deeper vignette) and the deeper photo grade beside the photographs. _Requirements: R02.3.8, R02.3.11, R02.3.12_
- [x] A3. Hall (spec 04, amended the same day): the figure's head start, the creep reachable from the first door, the fog and the drawn doors stopping at the figure, the lit eyes and the dying lamp. _Requirements: R02.3.11, R02.3.6_
- [x] A4. Unit tests (figure depth at door 0, drawn doors and fog, the Shell's flag) and an e2e spec (`e2e/witching-hour.spec.ts`) for each page at Dusk, Witching Hour and Witching Hour with reduced motion, and for a dial change without a reload. _Requirements: R02.3.11, R02.3.12_