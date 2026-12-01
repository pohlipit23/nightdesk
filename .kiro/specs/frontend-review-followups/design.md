# Design Document

## Overview

This spec fixes the findings of the 2026-11-28 front-end review (`docs/plans/2026-11-28-frontend-review-followups.md`) at commit `e04e785`, grouped into the plan's three tasks: loading and caching, touch/input/Safari, and phone layout/WebKit coverage. Every change is a targeted fix to existing code and CSS; no new feature surface is added, no new route or data model appears, and the costume mechanics (what is raked, what is scenery) are unchanged. The work touches:

- `public/_headers` (one new rule) and a new Node parser/printer for it.
- `index.html`, `vite.config.ts` (preload/preconnect, `modulePreload.resolveDependencies`, `build.target`).
- `src/features/search/hall.tsx` / `hall-geometry.ts` / `hall.css` (tilt target, cached box size, `touch-action`).
- `src/theme/global.css` and every stylesheet with a bare `:hover` (hover media query wrap).
- `src/features/ledger/ledger.css` (autofill rule).
- `src/sound/engine.ts` (resume/interrupted recovery).
- `src/components/blood/page-turn-stage.tsx` and a new noise tile asset (frost replacement).
- `src/features/property/house.css`, `photos.css`, `room-plates.css` (scrollbar fallback).
- `src/features/search/board/board.css`, `door-scenery.tsx` (phone search door spacing, handprint placement).
- `src/features/property/photos.css` / room-door layout (shorter gashes on phone).
- `src/app/shell.css` (header one row at 320 px).
- `playwright.config.ts`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml` (WebKit smoke project, gated to `main`).
- `.kiro/steering/tech.md`, `status.md`, `docs/asset-licences.md`, `docs/handoff/token-requests.md` as needed.

Two groups of work are explicitly owner-only and are not implemented here (Requirement 17): the fallback font metric overrides (`fonts.css` is read-only) and the manual device pass. `zod/mini`, canvas-pause-on-scroll and Firefox support are out of scope (requirements Introduction).

## Architecture

No architectural layer is added. The changes are distributed across the existing layers, each kept inside its current boundary (`structure.md`):

```mermaid
graph TD
  subgraph Build & deploy
    A[vite.config.ts<br/>build.target, modulePreload] --> B[dist/ assets, hashed]
    C[public/_headers<br/>+ /assets/* immutable rule] --> D[Workers Static Assets]
    E[scripts/headers-rules.mjs<br/>parse/print] --> C
    F[playwright.config.ts<br/>webkit-smoke project] --> G[CI: webkit-smoke job, main only]
    G --> H[deploy.yml: deploy job]
  end
  subgraph Search feature
    I[hall.tsx pointer handler] --> J[hall-tilt.ts pure fn]
    I --> K[hall-box.ts cached size]
    I --> L[touch-action: pan-x pinch-zoom]
  end
  subgraph Cross-cutting styling
    M[global.css nd-hover variant] --> N[@media (hover: hover)]
    O[ledger.css autofill rule]
    P[house.css / photos.css / room-plates.css<br/>::-webkit-scrollbar fallback]
  end
  subgraph Sound
    Q[sound/engine.ts] --> R[resume-on-gesture / interrupted recovery]
  end
  subgraph Blood
    S[page-turn-stage.tsx frost] --> T[noise-tile.png + CSS tiling]
  end
```

Each box is a self-contained fix behind the module's existing public surface (`SoundEngine`, `Hall`, `PaymentGateway`-style seams are untouched). No cross-feature import is introduced; `src/` still never imports `worker/`.

### New modules

| Module | Purpose |
|---|---|
| `scripts/headers-rules.mjs` (+ `.d.mts`) | Parses `public/_headers` text into a list of path rules and prints a list back to text. Used by the new Node test for Requirement 1.6 and Requirement 19. Follows the existing `scripts/*.mjs` + `.d.mts` + `.test.ts` pattern (`lint-tokens-rules.mjs` is the closest precedent). |
| `src/features/search/hall-tilt.ts` | Extracts the pure tilt computation (`(pointer, box) -> {tiltX, tiltY}`, clamped to [-0.5, 0.5], rounded to 3 decimals) out of `hall.tsx`'s pointer handler so it is independently testable and reusable when writing to the Eye element. |
| `src/features/search/hall-swipe.ts` | Extracts the pure swipe-direction decision (`(dx, dy) -> 1 | -1 | null`, using `SWIPE_THRESHOLD_PX`) already inlined in `onTouchEnd`, so it can be property-tested without a real touch sequence. |
| `src/components/blood/noise-tile.png` (or `.svg` generated at build time) + CSS | The static noise tile that replaces the `feTurbulence` frost filter. |

## Components and Interfaces

### Task 1: loading and caching

**`public/_headers`**: add one rule block:

```
/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

placed after the global `/*` block (path-specific blocks override the wildcard one in Workers Static Assets header matching; the existing CSP/HSTS/etc. block is untouched, satisfying AC 1.3). HTML paths (`/`, `/results`, ...) are not matched by `/assets/*` and keep the Workers default revalidating policy (AC 1.2).

**`scripts/headers-rules.mjs`**:

```ts
export interface HeaderLine { name: string; value: string }
export interface PathRule { path: string; headers: HeaderLine[]; comments: string[] }

export function parseHeaders(text: string): PathRule[] // throws HeadersParseError on a bad line
export function printHeaders(rules: PathRule[]): string
export class HeadersParseError extends Error { line: number }
```

Grammar (matches the real file and the Cloudflare Pages/Workers `_headers` format already in use): a path line starts at column 0 and is not blank/comment; an indented `Name: value` line attaches to the most recent path; a `#` line (indented or not) is a comment attached to the current position; a blank line is ignored. A non-blank line that is indented before any path, or that is indented but not `Name: value` shaped, is an error naming its 1-indexed line number.

The new Node test (`scripts/headers-rules.test.ts`) uses `parseHeaders` to assert the live `public/_headers` contains the exact `/assets/*` → `Cache-Control: public, max-age=31536000, immutable` rule (Requirement 1.6), and runs the round-trip and error-condition property tests (Requirement 19, Properties 1 and 2 below).

**`index.html`**: add two `<link rel="preload" as="font" type="font/woff2" crossorigin>` tags for the Newsreader 400 and Bodoni Moda 700 latin files, and `<link rel="preconnect" href="https://challenges.cloudflare.com">`. Because the hashed file names are build output, the preload `href`s cannot be literal in the source `index.html`; a small Vite plugin (in `vite.config.ts`, `transformIndexHtml` hook) injects the two preload links by reading the emitted font asset names from the bundle (`bundle` argument of `generateBundle`/`transformIndexHtml` order, or by resolving the font files through `this.emitFile`/`import.meta.glob` at build time and substituting a placeholder). `npm run dev` (`serve` command) skips injection (fonts are unhashed dev URLs) or injects the literal dev-served path; either way nothing 404s, satisfying AC 2.6.

**Entry/search-door chunk parallelism (AC 2.1)**: Vite's default module graph already emits a `<link rel="modulepreload">` for a route chunk only once a lazy `import()` is reached at runtime, not for the very first paint. To start the Search_Door_Chunk and its CSS loading alongside the Entry_Chunk, `routes.tsx` keeps `SearchPage` as `lazy(() => import("../features/search"))`, and `index.html`'s build output gets an explicit `<link rel="modulepreload" href="...">` (and a CSS `<link rel="stylesheet">` or `rel="preload" as="style">) for that one chunk, injected by the same build-time plugin that emits the font preloads, using Vite's manifest (`build.manifest: true`) to resolve the chunk's real hashed name. This is additive and does not change route lazy-loading semantics elsewhere.

**Entry modulepreload removal (Requirement 3)**: `vite.config.ts` sets

```ts
build: {
  target: ["chrome111", "edge111", "safari16.4", "ios16.4"],
  modulePreload: {
    resolveDependencies: (filename, deps) => deps.filter((d) => d !== entryChunkFileName),
  },
},
```

`entryChunkFileName` is resolved from the manifest written by the same build. A dedicated Node test (`scripts/modulepreload.test.ts`) builds (or reads an existing `dist/`) and asserts no `modulepreload` link whose `href` is the Entry_Chunk appears anywhere in `dist/client/index.html`, while the Search_Door_Chunk's own modulepreload (added above) is still present.

**`build.target`** (Requirement 5): set once, as shown above, to the four Browser_Baseline targets; esbuild/Vite reject or down-level syntax above that target at build time, which is the enforcement mechanism (AC 5.4 is Vite/esbuild's own behaviour, not new code - verified by `npm run build` completing and by the bundle-size check still passing at AC 5.5).

**Hall tilt (Requirement 4)**: `hall-tilt.ts` exports

```ts
export function tiltFor(pointer: { x: number; y: number }, box: { left: number; top: number; width: number; height: number }): { x: string; y: string } | null
```

returning `null` when `box.width === 0 || box.height === 0` (today's early return). `hall.tsx`'s `onPointerMove` calls it with the box read from the existing `hall-box.ts`/ResizeObserver-backed cache (already maintained for `held-hall-preview.tsx`'s use, extended to also store the live box instead of calling `getBoundingClientRect()` in the pointer handler) and writes the two returned strings onto the Eye element (`eyeRef.current.style.setProperty(...)`) instead of `root`. `hall.css`'s `[data-slot="hall"] [data-part="eye"]` rule already reads `--hall-tilt-x`/`-y` through `var(..., 0)`, so moving the write target does not require a selector change; a rule is added so a value written on `root` has no effect (defence in depth for Property 4's "written on Eye, not Root" assertion). At Lights On (`view.scenery !== "changing"` / `motion.travel === 0`), the pointer handler no-ops before computing or writing anything (AC 4.5).

### Task 2: touch, input and Safari fixes

**Hall touch-action (Requirement 6)**: `hall.css`'s `[data-slot="hall"] [data-part="view"]` rule (the element the touch listeners are already attached to - `viewRef`/`data-part="view"` in `hall.tsx`) gets `touch-action: pan-x pinch-zoom;`. No other selector changes. The existing swipe decision in `onTouchEnd` (`Math.abs(dy) < SWIPE_THRESHOLD_PX || Math.abs(dy) <= Math.abs(dx)` then `arrow(dy < 0 ? 1 : -1)`) is extracted verbatim into `hall-swipe.ts`'s `swipeStep(dx, dy): 1 | -1 | null` so Property 5 can exercise it directly; `onTouchEnd` calls it unchanged in behaviour. `HALL_BLOCK_NARROW` stays `560px` (decision 1; no change to `hall-geometry.ts`'s constant). A new e2e test (`hasTouch`) asserts a vertical swipe on the Hall_View changes the walked index and leaves `window.scrollY` unchanged (AC 6.8); a second e2e test at 667 px height scrolls to and activates the Walk_Buttons (AC 6.9), exercising the Small_Phone page-scroll behaviour that `touch-action: pan-x pinch-zoom` deliberately still allows on the rest of the page.

**Hover media query (Requirement 7)**: every bare `:hover` found in the grep above (`checkbox.css`, `payment.css`, `sign.css`, `overview.css`, `house.css`, `room-plates.css` focus rule is untouched - only `:hover` moves, `rates.css`, `photos.css` ×3, `controls.css` ×2, `popups.css`, `offer-terms.css`, `board/board.css`, plus any the broader grep in implementation turns up) moves from `:is(:hover, [data-preview~="hover"])` to `@media (hover: hover) { ...:is(:hover, [data-preview~="hover"]) ... }` - keeping `[data-preview~="hover"]` outside the media query is wrong (it would stop `/gallery`'s forced-hover preview from working on a touch device, breaking AC 7.3), so the correct shape splits the compound selector:

```css
[data-slot="button"]:is([data-preview~="hover"]) { /* gallery preview, unconditional */ ... }
@media (hover: hover) {
  [data-slot="button"]:hover { /* real hover, hover-capable only */ ... }
}
```

`global.css`'s `@custom-variant nd-hover (&:hover, &[data-preview~="hover"]);` becomes two variants or one variant wrapped with Tailwind's media-feature support: `@custom-variant nd-hover (&[data-preview~="hover"]);` plus a second rule set emitted only under `@media (hover: hover)` for the `:hover` half, so any `nd-hover:` utility class a component uses keeps compiling to the same split shape. A new audit test (`scripts/hover-media.test.ts`, same family as `lint-tokens.mjs`) scans every `src/**/*.css` file for a bare `:hover` token not nested inside `@media (hover: hover)` and for any `nd-hover:` class usage, failing on the first violation outside an explicit allowance list that names the Gallery_Preview_Selector's own unconditional half.

**Ledger autofill (Requirement 8)**: `ledger.css`'s existing `[data-slot="stay-scene"][data-presentation="full"] [data-slot="ledger"] [data-part="line"] :is([data-slot="input"], [data-slot="select-trigger"])` block (which sets `color: transparent`) gains sibling rules scoped the same way:

```css
[data-slot="stay-scene"][data-presentation="full"] [data-slot="ledger"] [data-part="line"] [data-slot="input"]:autofill { -webkit-text-fill-color: transparent; box-shadow: inset 0 0 0 999px var(--nd-parchment), inset 0 0 0 1px var(--nd-brass-dim); }
[data-slot="stay-scene"][data-presentation="full"] [data-slot="ledger"] [data-part="line"] [data-slot="input"]:-webkit-autofill { -webkit-text-fill-color: transparent; box-shadow: inset 0 0 0 999px var(--nd-parchment), inset 0 0 0 1px var(--nd-brass-dim); }
```

kept as two separate rules (not a `:is()` combination) so a browser that errors on parsing `:autofill` inside `:is()` still applies the `:-webkit-autofill` rule (AC 8.2 - Safari has historically been stricter about invalid pseudo-classes inside `:is()`/`:matches()` than Chromium). `[data-presentation="full"]` is the existing Witching-Hour-only gate (confirmed by the `color: transparent` rule it already guards), so Lights On and `data-presentation` absent (forced-colors mode, which the app already maps to a non-`full` presentation per the accessibility rules) are untouched and keep system autofill colours (AC 8.3-8.4) with no new code. A CSS test (`ledger-autofill.test.ts`) asserts the rule text exists scoped to `[data-presentation="full"]` and does not appear unscoped.

**Sound engine recovery (Requirement 9)**: `engine.ts` changes:

- `onVisibility`'s `else` branch (resume on becoming visible) already retries via the existing `resume().then(..., () => fail())` - this `fail()` on rejection is the bug (AC 9.3): replace it with a handler that leaves `status` as it was and arms a `pendingResume` flag instead of calling `fail()`.
- A new `tryResume()` helper, called from `unlock()`'s gesture path and from `onVisibility`'s foreground path, and also re-armed on every subsequent call to `unlock()` (the existing public entry point already used as "the next Gesture" - `useSound`'s consumers call `unlock()` on pointerdown/keydown; no new DOM listener is added): if `graph` exists and `ctx.state !== "running"`, call `ctx.resume()`; on success clear `pendingResume` and `emit()`; on rejection keep `pendingResume` true and keep `status` unchanged (never call `fail()` for a resume rejection once the graph exists - `fail()` stays reserved for construction failures and `isSupported() === false`).
- `AudioContextLike`'s `state` is widened (it is a `string` today per `AudioContextLike` in `audio-types.ts`) to accept the literal `"interrupted"` alongside `"running" | "suspended" | "closed"`; `tryResume()` and `onVisibility` treat `"interrupted"` exactly like `"suspended"` (recoverable, retry on next gesture), never `"unavailable"`.
- `status` stays `"ready"` through any number of recoverable rejections; it only ever becomes `"unavailable"` via `fail()` (construction failure) or `isSupported() === false` (AC 9.5, already correct).

New engine unit tests (`sound/engine.test.ts` additions) drive a fake `AudioContextLike` whose `resume()` can be scripted to reject N times then resolve, and whose `state` can be set to `"interrupted"`, asserting Property 3 below.

**Frost replacement (Requirement 10)**: `page-turn-stage.tsx` drops the `frostFilterId` `<filter>` (the `feTurbulence`/`feColorMatrix` block) and the `style={{ filter: ... }}` on `[data-part="frost"]`. `page-turn.css`'s `[data-slot="page-turn"] [data-part="frost"]` rule instead sets a tiled `background-image: var(--nd-frost-tile)` (a CSS custom property pointing at the built asset URL, set once near the component's own CSS import so no raw `url()` literal sits in a `.tsx` file - consistent with the token rule's spirit even though this is a generated asset path, not a design token; the path still comes from Vite's `import tileUrl from "./noise-tile.png"` plumbed through a CSS variable set via inline `style` on the `frost` div, the one acceptable per-instance style already used for `--x`/`--y`/etc. elsewhere in this file) at `256px 256px` tile size, `background-repeat: repeat`, with the existing `mix-blend-mode: overlay` kept. The tile itself is generated by a one-off script (`scripts/generate-noise-tile.mjs`, run once at authoring time, not part of the build) producing a ≤256×256 PNG of uniform random grey noise (CC0 - generated, not sourced, so `docs/asset-licences.md` records it as "generated by `scripts/generate-noise-tile.mjs`, CC0, no external source"). `playing` gating (Lights On / reduced-motion / `late` → render `null`) is untouched, so AC 10.6 holds with no new branch.

**Scrollbar fallback (Requirement 11)**: each of `house.css`, `photos.css`, `room-plates.css` gets a `@supports not (scrollbar-width: thin)` block (so the fallback never fights the standard properties where supported - AC 11.4) containing the equivalent `::-webkit-scrollbar`, `::-webkit-scrollbar-thumb`, `::-webkit-scrollbar-track` rules for that one scroll area, colours and sizes from the same `--nd-` tokens already used by the `scrollbar-color`/`scrollbar-width` declarations beside them. A CSS test (`scrollbar-fallback.test.ts`) asserts each of the three files contains such a block.

### Task 3: phone layout, WebKit coverage, device pass

**Search door spacing (Requirement 12)**: `board/board.css`'s rules for the gap between the destination field and the "Arriving, leaving" group, and between the board and "Where" at/above the breakpoint, are existing `margin`/`gap` declarations tied to `--nd-space-*` tokens; the fix adjusts which token is used below vs at/above the Narrow_Breakpoint (no new token). The Check-in/Check-out/calendar-button row becomes a single grid (`grid-template-columns: 1fr 1fr` for the two date inputs, with the calendar trigger either spanning both columns on its own row below the breakpoint, or sitting in a third column at/above it), replacing whatever sibling-flex layout today lets the calendar button's width come out of one date field's track. `door-scenery.tsx`'s `Handprint place="side"` (and/or `"top"`) position, driven by `search-door.css`'s `[data-part="scenery"]` grid placement, is moved (via existing `--nd-space-*`-based offsets, media-gated below the breakpoint) clear of the board and moon boxes; Requirement 15's e2e layout test asserts the two boxes (board and handprint) do not intersect via `getBoundingClientRect()` comparison. The handprint stays `aria-hidden`, non-interactive and absent at Lights On (already true today - `DoorScenery` only renders content "at Witching Hour" per its own test name) with no new code needed for AC 12.6-12.7 beyond the repositioning.

**Room door gashes (Requirement 13)**: `photos.css`'s `--gash-clip`/gash height is driven by a `--nd-gash-h` custom property (new token request if no existing `--nd-` token fits exactly - recorded in `docs/handoff/token-requests.md` per AC 13.7) set smaller below the Narrow_Breakpoint via a media query, changing only the `clip-path`/container height used by `[data-slot="photo-viewer"][data-frame="gashes"]`; the same `photo-mosaic`/`photo-viewer` photograph list and crop logic (`peek-geometry.ts`) is untouched (AC 13.2, 13.4). This pushes the Rates_Heading above the fold at 375×659 (AC 13.3, asserted by the Requirement 15 e2e test), without touching `Gashes`' existing keyboard/ARIA behaviour (`photo-viewer.tsx`'s carousel parts).

**Header one row (Requirement 14)**: `shell.css`'s `[data-slot="sound-note"] { grid-row: 2; grid-column: 1 / -1; }` (the rule that currently forces a second row below `48rem`) is replaced: the note becomes visually-hidden (reusing the existing `.sr-only`-style utility already used elsewhere in the design system) below the `48rem` breakpoint, while `sound-toggle.tsx`'s `aria-describedby={note ? noteId : undefined}` already attaches the same text to the Sound toggle's accessible description regardless of visibility - so a screen reader still gets the state (AC 14.2) and a sighted narrow-screen guest still sees it, just via the toggle's own `title`/adjacent visible glyph rather than a second header row (an `aria-live="polite"` region, already implied by the description change firing a re-render, satisfies AC 14.3 once the note's container is marked `aria-live="polite"` rather than relying on `aria-describedby` alone, since `aria-describedby` content changes are not reliably announced). The brand lamp's own grid area (`grid-area: brand`) and hit box are unaffected, keeping it reachable at both levels (AC 14.4). Copy (`SOUND_UNAVAILABLE`, `SILENT_AT_LIGHTS_ON`) is reviewed against `copy-voice.md` and left as-is unless that review finds a voice mismatch (AC 14.5).

**Layout e2e suite (Requirement 15)**: one new spec file (e.g. `e2e/phone-layout.spec.ts`) parametrized over `[320, 375, 412]` × `["lights-on", "witching-hour"]`, in fixture mode, with the app's injected/controlled clock (existing e2e date-fixing helper), asserting: no horizontal scroll (`document.documentElement.scrollWidth <= viewportWidth`) on Search_Door/results/Room_Door; `Date_Fields` bounding boxes have equal `width`; Handprint and Search_Door_Board boxes do not intersect; Rates_Heading `boundingClientRect().top < viewportHeight` on the Room_Door at 375×659; header bounding box height equals one row's height (computed from the single-row case, e.g. via a known `--shell-header` value or by asserting all header children share one `top`); `@axe-core/playwright` zero serious/critical at each width/level combination.

**WebKit smoke (Requirement 16)**: `playwright.config.ts` gets a third project:

```ts
{ name: "webkit-smoke", testMatch: /webkit-smoke\.spec\.ts$/, use: { ...devices["Desktop Safari"] } }
```

pointed at a new `e2e/webkit-smoke.spec.ts` that walks session → Deed at both Fright_Levels in fixture mode and takes one Hall screenshot at Witching Hour (a `toHaveScreenshot` baseline captured on the macOS runner, since WebKit rendering of the 3D hall differs by platform - the project only runs on `macos-latest` so the baseline is stable). `ci.yml` gets a new job, gated to run only when `github.ref == 'refs/heads/main'` (the `on: push: branches-ignore: [main]` at the top of `ci.yml` means this job would never fire on that trigger anyway; because `deploy.yml` calls `ci.yml` via `workflow_call` for pushes to `main`, the new job's `if` condition keys off `github.event_name == 'workflow_call' || github.ref == 'refs/heads/main'` so it runs only in that reused context, never on a pull request or a non-`main` push), on `runs-on: macos-latest`, installing only `npx playwright install --with-deps webkit`. `deploy.yml`'s `deploy` job already `needs: checks` (the `ci.yml` call); the new `webkit-smoke` job becomes an additional entry in `needs:` for the existing `deploy` job (or is added to the `checks` job's own `needs` chain inside `ci.yml` via a new gate job mirroring `test`/`e2e`), so a failing WebKit run blocks the deploy (AC 16.7) without adding the job to pull-request runs (AC 16.5) or changing the Chromium `e2e-shard` matrix's worker count (AC 16.12, `playwright.config.ts`'s `workers: process.env.CI ? 1 : ...` for the `chromium`/`stripe-test` projects is untouched; the new project gets its own `workers: 1` is irrelevant since it is its own CI job, not a shard of the existing 8).

**Owner steps (Requirement 17)**: `docs/plans/2026-11-28-frontend-review-followups.md` already lists the font override and manual-pass items under "Owner"; this spec's `status.md` update (after each task) carries the same two items forward as still-open, and explicitly notes the three out-of-scope items from the plan's "Out of scope" section so they are not picked up by a later agent without a fresh decision.

## Data Models

No persisted or wire data model changes. The only new "data shapes" are the two pure in-memory structures introduced for testability:

```ts
// scripts/headers-rules.mjs
interface HeaderLine { name: string; value: string }
interface PathRule { path: string; headers: HeaderLine[]; comments: string[] }

// src/features/search/hall-tilt.ts
interface TiltBox { left: number; top: number; width: number; height: number }
interface TiltValue { x: string; y: string } // e.g. "0.213", clamped to [-0.500, 0.500]

// src/features/search/hall-swipe.ts
type SwipeStep = 1 | -1 | null

// src/sound/audio-types.ts (widened)
type AudioContextStateLike = "running" | "suspended" | "closed" | "interrupted"
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system - essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Most of this spec's acceptance criteria are static configuration, build-output or layout assertions best covered by example-based and audit-style tests (see prework analysis and Testing Strategy), because they describe one fixed codebase's shape rather than a function whose behavior varies meaningfully across a wide input space. Five requirements do expose pure, input-varying logic worth property-based testing:

### Property 1: `_headers` round trip

For any valid list of path rules (each with zero or more header lines and zero or more comments, over the alphabet of path and header-name/value strings the grammar allows), parsing the text produced by printing that list SHALL yield a list equal to the original list.

**Validates: Requirements 19.1, 19.2, 19.3**

### Property 2: a malformed `_headers` line is reported by its line number

For any valid list of path rules with one extra line inserted at any position that is neither a path, a header line, a comment, nor blank, parsing the resulting text SHALL raise an error naming that exact 1-indexed line number, and SHALL NOT raise an error when no such line is present.

**Validates: Requirements 19.4**

### Property 3: sound recovery never strands the engine as unavailable

For any sequence of gestures (`unlock()` calls), `visibilitychange` events, and scripted `resume()` outcomes (success, rejection, or the context reporting `"interrupted"`) occurring after a graph has been constructed, the engine's `status` SHALL never become `"unavailable"`, and if the context is not `"running"` after any such event, a further `resume()` attempt SHALL occur on the next gesture or `visibilitychange` event.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4**

### Property 4: hall tilt is a clamped, deterministic function of pointer and box

For any pointer position and any box with positive width and height, `tiltFor` SHALL return `x` and `y` each within `[-0.500, 0.500]`, computed as `(pointer.x - box.left) / box.width - 0.5` and `(pointer.y - box.top) / box.height - 0.5` before clamping, and SHALL return the same result for the same inputs (determinism); for any box with zero width or zero height, `tiltFor` SHALL return `null`.

**Validates: Requirements 4.4**

### Property 5: a vertical swipe decides a single consistent walk direction

For any `dx` and `dy`, `swipeStep(dx, dy)` SHALL return `null` when `|dy| < SWIPE_THRESHOLD_PX` or `|dy| <= |dx|`, SHALL return `1` when `dy < 0` and the threshold condition is met, and SHALL return `-1` when `dy > 0` and the threshold condition is met - with no input producing any other value.

**Validates: Requirements 6.3**

## Error Handling

- **Headers parser (`scripts/headers-rules.mjs`)**: a structurally invalid line raises `HeadersParseError` carrying the 1-indexed line number; the Node test and any future tooling catch and report it rather than silently skipping. The npm script is test-only; it never runs in the request path, so a parse failure cannot affect a live response.
- **Build-time preload/manifest injection**: if the manifest lookup for a font or chunk file name fails (e.g. the file was renamed and the glob/manifest entry is missing), the Vite plugin throws during `npm run build`, failing the build loudly rather than emitting a dead `<link>` (this is what satisfies AC 2.6's "no dead preload link" as a build-time guarantee rather than a runtime check).
- **Sound engine**: `fail()` stays the terminal path for construction failure and `isSupported() === false`; a `resume()` rejection after the graph exists never calls `fail()` and never throws past the engine's boundary - it is caught, the prior `status` is kept, and `pendingResume` is armed for the next gesture (Property 3). No error reaches the UI beyond the existing `status` value the `SoundToggle` already renders.
- **CSS/audit test failures** (hover media query, scrollbar fallback, autofill rule, modulepreload): each fails the relevant `npm test`/`npm run lint` run with a message naming the offending file and selector, mirroring `lint-tokens.mjs`'s existing error style, so a regression is caught in CI before merge rather than discovered live.
- **WebKit smoke job**: a failure blocks only the `main`-branch gate before deploy (Requirement 16.7); it has no effect on pull-request CI, so a flaky WebKit run cannot block unrelated PRs, but it can block a deploy until investigated or re-run.
- **Layout e2e assertions**: each failure names the viewport, level and element pair that violated the invariant (overflow width, unequal field widths, intersecting boxes, out-of-viewport heading, wrapped header), using Playwright's own expect diff output - no custom error wrapping needed.

## Testing Strategy

**Unit and property tests** (Vitest, Node project):

- `scripts/headers-rules.test.ts`: Property 1 and Property 2 (fast-check, ≥100 runs each, tagged `// Feature: frontend-review-followups, Property 1: ...` / `Property 2: ...`), plus the Requirement 1.6 example test reading the real `public/_headers`. Any fast-check failure is captured and added back as a fixed example case per the workspace testing rule ("seed fast-check failures into a regression case").
- `src/features/search/hall-tilt.test.ts`: Property 4 (fast-check, ≥100 runs, tagged `Property 4`), plus an example test asserting the exact pre-refactor output for a fixed pointer/box pair (regression for AC 4.4's "same tilt as before the change").
- `src/features/search/hall-swipe.test.ts`: Property 5 (fast-check, ≥100 runs, tagged `Property 5`), plus the existing `onTouchEnd` example tests kept pointing at the extracted function.
- `src/sound/engine.test.ts`: Property 3 (fast-check over sequences of `{gesture, visible, hidden, resumeResult}` events, ≥100 runs, tagged `Property 3`), driven by a fake `AudioContextLike`/`doc` per `EngineDeps` - no real audio output, per the workspace rule. Existing unavailable/supported unit tests are kept.
- `scripts/modulepreload.test.ts`, `scripts/hover-media.test.ts`, `scripts/scrollbar-fallback.test.ts`, `ledger-autofill.test.ts`: example/audit tests per Requirements 3, 7, 11, 8 (not property tests - see prework: these audit a fixed, finite codebase rather than a generated input space).
- `scripts/check-bundle-size.test.ts` (new, if not already present): edge-case unit tests with stubbed `dist/` file sizes at just-under, at-exactly, and just-over the 200 KB and 20 KB budgets, verifying the existing pass/fail boundary (Requirement 2.5).

**Worker tests**: none of this spec's changes touch `worker/`; no new Worker test is needed. `npm run test:worker` is run unchanged as a regression gate.

**Component tests (jsdom)**: `sound-toggle.test.tsx` gains a case asserting the note's `aria-live="polite"` region and the toggle's `aria-describedby` both carry the current status text at a narrow viewport width; existing hall tilt/motion component tests (Requirement 4.7) and existing page-turn/frost-gating tests (Requirement 10.8) are kept and must keep passing unmodified.

**End-to-end (Playwright + axe, fixture mode)**:

- New `e2e/phone-layout.spec.ts` (Requirement 15): layout invariants at 320/375/412 px × both Fright_Levels, with axe.
- New `e2e/webkit-smoke.spec.ts` (Requirement 16), run only in the new CI job on `macos-latest`, gated to `main`.
- Existing `e2e/hall-*.spec.ts` gains the `hasTouch` vertical-swipe test (AC 6.8) and a 667 px walk-buttons-by-scroll test (AC 6.9).
- Existing suites are rerun in full as a regression gate; no existing test is deleted or weakened (workspace rule). A console-error assertion at `/`, `/results`, `/hotel/:id`, `/gallery` (AC 18.8) is added to or confirmed already present in the Chromium run.

**Why PBT stops here**: the remaining acceptance criteria (cache header values, preconnect/preload markup, build-target enforcement, CSS rule presence for hover/autofill/scrollbar, phone spacing/handprint placement, gashes height, header row count, CI gating) each describe one fixed, already-finite artifact (one config file, one stylesheet, one breakpoint, one CI workflow) rather than a function whose output should hold "for all" of a meaningfully large input space; per the workspace decision guide, these stay example-based, audit-style, or integration tests, which is cheaper and exactly as effective for a fixed-shape check as a 100-run generator would be.
