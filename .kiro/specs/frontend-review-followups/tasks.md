# Implementation Plan: Frontend Review Follow-ups

## Overview

Three coarse tasks follow the plan in `docs/plans/2026-11-28-frontend-review-followups.md`: loading and caching, touch/input/Safari fixes, and phone layout with WebKit coverage. The implementation language is TypeScript (plus CSS and Node `.mjs` scripts). Tests live inside each task. Every task is done only when its tests pass, `npm run typecheck` is clean, and `npm run lint` (including `lint:tokens`) is clean. All tests run with `FIXTURE_MODE="true"` and never call the live partner API or Stripe.

Owner-only steps are recorded in task 3.4 and are not implemented: the fallback font metric overrides in `src/theme/fonts.css` (read-only) and the manual device pass on a real Mac, iPhone and Android phone. Out of scope: `zod/mini`, canvas pause off screen, Firefox.

Do not edit `src/theme/fonts.css`, `src/theme/fonts/`, `src/theme/tokens.css` or `src/theme/tokens.ts`. Do not delete or weaken an existing test.

## Tasks

- [x] 1. Loading and caching
  - [x] 1.1 Add the immutable assets rule, the headers parser and the deploy check
    - Add `/assets/*` with `Cache-Control: public, max-age=31536000, immutable` to `public/_headers`, keeping every existing rule and the CSP.
    - Create `scripts/headers-rules.mjs` (+ `.d.mts`) with `parseHeaders`, `printHeaders` and `HeadersParseError` (carries the 1-indexed line number), following the `lint-tokens-rules.mjs` pattern.
    - Create `scripts/headers-rules.test.ts` with an example test that reads the real `public/_headers` and fails when the `/assets/*` rule is absent or differs, plus a check that HTML paths have no cache rule.
    - Add a step to `.github/workflows/deploy.yml` that, after deploy, checks a live `/assets/*` response carries the immutable rule (Node script in `scripts/`, no bash).
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 19.1, 19.2, 19.4, 19.5_

  - [x] 1.2 Write property test for the headers round trip
    - **Property 1: `_headers` round trip**
    - Tag `// Feature: frontend-review-followups, Property 1: _headers round trip`, at least 100 runs, in `scripts/headers-rules.test.ts`.
    - **Validates: Requirements 19.1, 19.2, 19.3**

  - [x] 1.3 Write property test for malformed header lines
    - **Property 2: a malformed `_headers` line is reported by its line number**
    - Tag `// Feature: frontend-review-followups, Property 2: ...`, at least 100 runs, in `scripts/headers-rules.test.ts`. Seed any failing case into a fixed regression example.
    - **Validates: Requirements 19.4**

  - [x] 1.4 Preload, preconnect, modulepreload and build target in the Vite config
    - In `vite.config.ts` add a build-time plugin (`transformIndexHtml`, using the manifest) that injects preload links for the Newsreader 400 latin and Bodoni Moda 700 latin woff2 files and a modulepreload plus stylesheet link for the Search_Door_Chunk; fail the build if a file is missing. Skip or dev-path the links under `serve`.
    - Add `<link rel="preconnect" href="https://challenges.cloudflare.com">` to `index.html`.
    - Set `build.target` to `chrome111`, `edge111`, `safari16.4`, `ios16.4` and `build.modulePreload.resolveDependencies` to drop the Entry_Chunk.
    - Add `scripts/modulepreload.test.ts` (built `dist/` HTML has no modulepreload for the Entry_Chunk, and has one for the Search_Door_Chunk, the font preloads and the preconnect) and edge-case tests for `scripts/check-bundle-size.mjs` at just under, at and just over 200 KB gzip.
    - Add the Browser_Baseline to `.kiro/steering/tech.md` with the note "amended 2026-11-28, frontend review follow-ups".
    - Confirm `npm run build` passes and Initial_JS stays at or under 200 KB gzip; if the CSP needs a new origin, stop and record an owner question.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.1, 3.2, 3.3, 3.4, 5.1, 5.2, 5.3, 5.4, 5.5, 18.3, 18.4_

- [x] 2. Touch, input and Safari fixes
  - [x] 2.1 Hall tilt target, cached box and vertical swipe
    - Create `src/features/search/hall-tilt.ts` (`tiltFor(pointer, box)`, clamped, null for a zero box) and `src/features/search/hall-swipe.ts` (`swipeStep(dx, dy)` extracted unchanged from `onTouchEnd`).
    - In `hall.tsx` write the Tilt_Properties on the Eye element only, read the box from the size the ResizeObserver stores (no `getBoundingClientRect()` in the pointer handler), and no-op at Lights On.
    - In `hall.css` set `touch-action: pan-x pinch-zoom` on the Hall_View only; keep `HALL_BLOCK_NARROW` at 560 px.
    - Add a component test that fails when the Tilt_Properties are written on the Hall_Root; keep the existing Hall tilt and motion tests passing.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 6.1, 6.2, 6.4, 6.7_

  - [x] 2.2 Write property test for hall tilt
    - **Property 4: hall tilt is a clamped, deterministic function of pointer and box**
    - Tag `// Feature: frontend-review-followups, Property 4: ...`, at least 100 runs, in `src/features/search/hall-tilt.test.ts`, plus an example for the pre-refactor output.
    - **Validates: Requirements 4.4**

  - [x] 2.3 Write property test for the swipe decision
    - **Property 5: a vertical swipe decides a single consistent walk direction**
    - Tag `// Feature: frontend-review-followups, Property 5: ...`, at least 100 runs, in `src/features/search/hall-swipe.test.ts`.
    - **Validates: Requirements 6.3**

  - [x] 2.4 Sound engine recovery on iOS
    - In `src/sound/engine.ts` add `tryResume()` called from `unlock()` and the foreground `visibilitychange` path; a rejected `resume()` keeps the prior status and retries on the next Gesture; `interrupted` is treated as `suspended`; `fail()` stays for construction failure and no Web Audio only. Widen the context state type in `audio-types.ts`. Never start audio without a Gesture.
    - Add engine unit tests with a fake `AudioContextLike`: retry on the next Gesture, the `interrupted` state, a rejected background resume leaving status unchanged, no Web Audio gives `unavailable`. No real audio output.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_

  - [x] 2.5 Write property test for sound recovery
    - **Property 3: sound recovery never strands the engine as unavailable**
    - Tag `// Feature: frontend-review-followups, Property 3: ...`, at least 100 runs, in `src/sound/engine.test.ts`, with scripted resume outcomes.
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4**

  - [x] 2.6 Replace the frost filter with a noise tile
    - Add `scripts/generate-noise-tile.mjs` (run once, not part of the build) and commit a 256 px or smaller tile in `src/components/blood/`.
    - In `page-turn-stage.tsx` and `page-turn.css` remove `feTurbulence` and `filter: url(#frost)`, and tile the image by CSS; keep the Lights On cut and the existing gating.
    - Record the tile (generated, CC0) in `docs/asset-licences.md`.
    - Keep the motion audits and the `getContext(` / `requestAnimationFrame` guard test passing; Initial_JS stays at or under 200 KB gzip.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9_

  - [x] 2.7 Hover media query, ledger autofill and scrollbar fallback
    - Move every bare `:hover` in `src/**/*.css` into `@media (hover: hover)`, keeping each `[data-preview~="hover"]` selector unconditional so `/gallery` still shows hover states; redefine the `nd-hover` variant in `global.css` the same way.
    - In `ledger.css` add separate `:autofill` and `:-webkit-autofill` rules scoped to Witching Hour (`[data-presentation="full"]`), with `-webkit-text-fill-color: transparent` and an inset parchment `box-shadow` from `--nd-` tokens; leave Lights On and forced colours alone.
    - Add `@supports not (scrollbar-width: thin)` `::-webkit-scrollbar` fallbacks, from tokens, to `house.css`, `photos.css` and `room-plates.css`; keep the existing `scrollbar-width` and `scrollbar-color`.
    - Add audit tests: `scripts/hover-media.test.ts` (bare `:hover` and `nd-hover` classes outside the media query, with an allowance list for the gallery selector), an autofill CSS test, and a scrollbar fallback CSS test.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6_

- [x] 3. Phone layout, WebKit coverage and owner steps
  - [x] 3.1 Phone layout CSS for search door, room door and header
    - Search door (`board.css`, `search-door.css`, `door-scenery.tsx`): remove the roughly 60 px band below 48rem, reduce the band at wider widths, give Check-in and Check-out equal widths with the calendar button on its own row or beside both, and move the Handprint clear of the board and moon. Keep it `aria-hidden`, non-interactive and absent at Lights On, with the raked data and tab order unchanged.
    - Room door (`photos.css`): shorter Gashes below the Narrow_Breakpoint through a `--nd-` token, or record a token request in `docs/handoff/token-requests.md`; same photographs, same crop rule, nothing drawn over a photo.
    - Header (`shell.css`, `sound-toggle.tsx`): keep the header on one row at 320 px by hiding the sound note visually and putting it in an `aria-live="polite"` region; check the copy against `copy-voice.md`.
    - Add a `sound-toggle` component test for the live region and the accessible description.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 13.1, 13.2, 13.4, 13.5, 13.6, 13.7, 14.1, 14.2, 14.3, 14.4, 14.5_

  - [x] 3.2 End-to-end layout and touch tests
    - Add `e2e/phone-layout.spec.ts` at 320, 375 and 412 px, both Fright_Levels, fixture mode, controlled clock: no horizontal overflow on search door, results and room door; equal date field widths; Handprint box clear of the board; Rates_Heading in the first viewport at 375 x 659; header on one row; axe with zero serious or critical violations.
    - Add a `hasTouch` e2e test that a vertical swipe on the Hall_View changes the walked position and leaves `window.scrollY` unchanged, and a 667 px high test that scrolls to the Walk_Buttons and activates them.
    - Assert no console error or warning at `/`, `/results`, `/hotel/:id` and `/gallery` in the Chromium run.
    - _Requirements: 6.3, 6.5, 6.6, 6.8, 6.9, 13.3, 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 18.8_

  - [x] 3.3 WebKit smoke project and CI gate
    - Add the `webkit-smoke` project to `playwright.config.ts` (Desktop Safari) with `e2e/webkit-smoke.spec.ts`: session to Deed at both levels plus a Hall screenshot at Witching Hour, in fixture mode. Leave the `chromium` and `stripe-test` projects, the second preview server and the CI worker count unchanged.
    - Add a macOS job in the CI workflows that runs only on a push to `main`, installs only WebKit, and is in the deploy job's `needs` so a failure blocks the deploy; pull requests and other branches keep the Chromium suite only.
    - Do not use the Windows WebKit run as Safari evidence; the screenshot baseline is captured on the macOS runner.
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9, 16.10, 16.11, 16.12_

  - [x] 3.4 Record owner steps and update status
    - In `docs/plans/2026-11-28-frontend-review-followups.md` and `.kiro/steering/status.md` list as open owner steps: the fallback font metric overrides for the four families (`src/theme/fonts.css` is read-only), and one manual pass on a real Mac in Safari, an iPhone and an Android phone at both levels, recording the Hall, the page turn frame rate, sound after backgrounding and ledger autofill.
    - Record the out-of-scope items (`zod/mini`, canvas pause off screen, Firefox) and the task results.
    - Confirm the diff holds no key-shaped strings, `.dev.vars` content or private hostnames, and that the product and CSP rules are kept.
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 18.1, 18.2, 18.5, 18.7_

- [x] 4. Final checkpoint - Ensure all tests pass
  - Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:worker` and `npm run test:e2e`; ensure all pass, ask the user if questions arise.
  - _Requirements: 18.6_

## Notes

- Property tests are kept, not optional: the testing rules treat Kiro's property tests as hackathon evidence. Each carries its `// Feature: frontend-review-followups, Property N` tag and runs at least 100 times; fast-check failures are seeded into regression cases.
- Unit, audit and e2e tests sit inside the task they cover.
- The WebKit job and the live asset check run only in CI on `main`; they cannot be run locally on Windows.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.4", "2.1", "2.4", "2.6"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.2", "2.3", "2.5", "2.7"] },
    { "id": 2, "tasks": ["3.1"] },
    { "id": 3, "tasks": ["3.2", "3.3"] },
    { "id": 4, "tasks": ["3.4"] },
    { "id": 5, "tasks": ["4"] }
  ]
}
```
