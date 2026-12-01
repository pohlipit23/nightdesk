# Night Desk - follow-up plan from the front-end review (2026-11-28)

The review looked at front-end performance, layout and UX, and support across macOS, Windows, iOS and Android in Chrome, Safari and Edge, at `e04e785` (live at `https://nightdesk.09-09-09.com`). It was read-only. Nothing was fixed.

Evidence: a production build (initial JS 184.1 KB gzip of a 200 KB budget, initial CSS 10.3 KB), the live response headers, and screenshots of `/`, `/results`, `/hotel/:id` and `/gallery` at both levels in Desktop Chrome, Playwright WebKit, iPhone 15 and Pixel 7 emulation (kept in the gitignored `.agents/shots/`). Playwright's WebKit on Windows cannot draw 3D transforms at all (a minimal preserve-3d corridor renders flat) and has no Web Audio, so its broken hall and "Sound unavailable" say nothing about real Safari.

## Findings

### Performance
- P1. Hashed assets are not cached. The live `/assets/*` responses carry `Cache-Control: public, must-revalidate, max-age=0` (the Workers static assets default; `public/_headers` sets no cache rule), so every repeat visit revalidates about 20 initial modules, the fonts and each route chunk.
- P2. The first scene loads in a chain: `index.js`, then the lazy search door chunk and its CSS, then the fonts. No font preload, no preconnect to `https://challenges.cloudflare.com`.
- P3. Font swap shifts the layout: four families use `font-display: swap` with no fallback metric overrides. `fonts.css` is read-only, so the override face is the owner's.
- P4. The page-turn frost (`page-turn-stage.tsx`) is a full-screen `filter: url(#frost)` (3-octave `feTurbulence`) under `mix-blend-mode: overlay`, over a running canvas. Safari draws HTML-referenced SVG filters on the CPU. The noise is static.
- P5. Hall tilt writes `--hall-tilt-x/y` on the hall root every pointer frame (`hall.tsx`), restyling the whole 3D subtree, and calls `getBoundingClientRect()` each frame. Only `[data-part="eye"]` reads the values.

### Cross-browser
- X1. Only Desktop Chrome is tested (`playwright.config.ts`, CI installs Chromium only). The 3D hall has never been checked in Safari or on iOS by any automated run, and Windows WebKit cannot stand in for it.
- X2. The hall walks on a vertical swipe, but nothing in `src/` sets `touch-action`, so the same gesture can scroll the page. The narrow hall's minimum (`HALL_BLOCK_NARROW`, 560 px) is taller than the space under the header on small phones (iPhone SE), so the page does scroll and the walk buttons can fall below the fold.
- X3. 41 `:hover` rules and the `nd-hover` variant in `global.css` have no `@media (hover: hover)`, so a tapped control keeps its hover look on iOS and Android.
- X4. At Witching Hour the ledger inputs are `color: transparent` under the blood echo. There is no `:autofill` rule, so browser autofill paints its own text colour and tinted background on the parchment.
- X5. Sound on iOS: `engine.ts` resumes the context on `visibilitychange` (no user gesture) and treats a rejection as permanent (`status` becomes `unavailable`); the iOS `interrupted` state is not handled. Sound can stay off after the app returns from the background.
- X6. The real browser baseline is Safari and iOS 16.4, Chrome and Edge 111 (31 range media queries, 189 `color-mix()`, Tailwind's `@property`). It is not written down, and `build.target` is the Vite default.
- X7. Safari logs "index-*.js was preloaded using link preload but not used" on every load, most likely Vite's preload helper adding a modulepreload for the entry when a lazy chunk imports it. This breaks the clean-console rule in Safari only.
- X8. `scrollbar-width` and `scrollbar-color` (`house.css`, `photos.css`, `room-plates.css`) have no `::-webkit-scrollbar` fallback for Safari before 18.2.

### Layout and UX
- U1. The search door on a phone: about 60 px of empty space between the destination field and "Arriving, leaving"; Check-out is narrower than Check-in because the calendar button sits beside it alone; a smaller empty band between the board and "Where" on desktop.
- U2. On a phone the handprint scenery overlaps the board's top-right corner and the moon, against "scenery never covers content".
- U3. On a phone the room door's gashes fill the first screen; "Check rates" starts at about 633 of 659 px on an iPhone 15.
- U4. A sound status message on a narrow screen wraps the header onto a second row.

## Plan

### Task 1. Loading and caching - P1, P2, P5, X6, X7
- Add `/assets/*  Cache-Control: public, max-age=31536000, immutable` to `public/_headers` (HTML keeps the default revalidation).
- Preload the search door route on `/` (modulepreload its chunk or load it eagerly), preload the Newsreader 400 and Bodoni Moda 700 latin woff2 files from `index.html`, add the Turnstile preconnect. Keep initial JS under the 200 KB budget.
- Stop the entry modulepreload (`build.modulePreload.resolveDependencies`), then confirm the Safari warning is gone.
- Move the tilt properties onto the eye element and read the hall box from the existing ResizeObserver.
- Set `build.target` to `chrome111, edge111, safari16.4, ios16.4` and record the baseline in `tech.md`.
- Tests: a node test that parses `public/_headers` for the asset rule; `npm run build` and `check-bundle-size.mjs` pass; the existing hall tilt and motion tests pass; a live header check after deploy.

### Task 2. Touch, input and Safari fixes - P4, X2, X3, X4, X5, X8
- Hall: `touch-action: pan-x pinch-zoom` on the hall view only, so a vertical swipe on the corridor walks and never scrolls. The narrow hall keeps its 560 px minimum (decision 1), so on a small phone the page still scrolls from the parts outside the view (the header, the brass plate, the button bar). Check on a 667 px phone that the walk buttons can be reached by scrolling.
- Wrap every `:hover` rule and the `nd-hover` variant in `@media (hover: hover)`; keep the `data-preview~="hover"` selectors working for the gallery.
- Autofill: `:autofill` and `:-webkit-autofill` rules on the ledger inputs (`-webkit-text-fill-color: transparent`, an inset parchment box-shadow), Witching Hour only; Lights On and forced colours keep the system's own text.
- Sound: retry `resume()` on the next gesture while the context is not `running`, handle `interrupted`, and stop a failed background resume from marking sound unavailable for the session.
- Replace the frost `feTurbulence` with a small tiled noise image (CC0 or generated, recorded in `docs/asset-licences.md`), kept inside `src/components/blood/`.
- Add `::-webkit-scrollbar` fallbacks for the three scroll areas, from tokens.
- Tests: engine unit tests for the resume retry and the interrupted state; a CSS audit test that fails on a bare `:hover` outside a hover media query; a CSS test for the autofill rule; an e2e touch test (`hasTouch`) that a vertical swipe walks the hall without scrolling the page; the motion audits and the canvas guard still pass.

### Task 3. Phone layout, WebKit coverage and device pass - U1 to U4, X1, P3
- Search door: close the empty bands, give Check-in and Check-out the same width with the calendar button on its own row or beside both, and keep the handprint clear of the board on narrow screens.
- Room door on a phone: shorter gashes (decision 2), so the start of the rates is on the first screen. Same number of gashes and the same photographs; only their height changes below the narrow breakpoint.
- Header: keep the sound status on one row at 320 px (shorter placement or a visually hidden status with the button carrying it).
- Add a WebKit smoke project (search to Deed at both levels, plus a hall screenshot check) on a macOS runner, run only on pushes to `main` before a deploy (decision 3). Pull requests and other branches keep the Chromium suite only.
- Owner: the fallback font metric overrides (P3, `fonts.css` is read-only), then one manual pass on a real Mac in Safari, an iPhone and an Android phone at both levels, recording the hall, the page turn frame rate, sound after backgrounding and autofill on the ledger.
- Tests: e2e layout checks at 320, 375 and 412 px (no horizontal overflow, Check-in and Check-out widths equal, handprint box does not intersect the board, rates heading within the first viewport, header one row), axe at both levels.

### Decisions (owner, 2026-11-28)
1. Narrow hall height: keep the 560 px minimum; the page scrolls on small phones.
2. Room door on a phone: shorter gashes.
3. WebKit in CI: a macOS runner only on `main`, before a deploy.

### Out of scope unless you say otherwise
- Moving the SPA to `zod/mini` (about 10 to 15 KB of initial JS; the budget still has 16 KB of room).
- Pausing the blood canvas off screen with an IntersectionObserver.
- Firefox support.

## Result (spec `.kiro/specs/frontend-review-followups/`, built 2026-11-30)

- Task 1 built: `/assets/*` immutable rule in `public/_headers` (parsed by `scripts/headers-rules.mjs`, checked live after deploy by `scripts/check-asset-cache.mjs`); font, search door chunk and Turnstile preconnect hints from `vite.config.ts`; the entry chunk is no longer modulepreloaded; `build.target` is the browser baseline in `tech.md`. Initial JS stays 184.2 KB gzip. The search door chunk's preloads are tagged `data-nd-first-scene` and stay outside the 200 KB initial budget, as a lazy route did before.
- Task 2 built: hall tilt written on the eye from a stored box, `touch-action: pan-x pinch-zoom` on the hall view, every `:hover` rule inside `@media (hover: hover)` (gallery previews stay unconditional), ledger autofill rules at Witching Hour, sound resume that keeps trying on the next gesture (a refused first resume no longer ends sound for the session; `engine.test.ts` was amended for that), the frost filter replaced by `noise-tile.png`, `::-webkit-scrollbar` fallbacks.
- Task 3 built: phone search door (equal date fields, calendar button on its own row, small handprint above the board), shorter photo mosaic and viewport on a phone, header note visually hidden under a polite live region below 48rem, `e2e/phone-layout.spec.ts`, `e2e/hall-touch.spec.ts`, `e2e/webkit-smoke.spec.ts`, and a macOS `webkit-smoke` job in `ci.yml` that runs only on `main`.

### Owner steps still open

- Owner question (U1, R12.1 and R12.4): the empty band above "Arriving, leaving" is the reserved space for the raked dates. `e2e/search.spec.ts` ("the echo space is reserved: choosing dates does not move the label") requires it, so it was not removed. Choose: keep the reservation, or let the form move down when dates are picked (and amend that test).

- P3: the fallback font metric overrides for the four families (`fonts.css` is read-only).
- One manual pass on a real Mac in Safari, an iPhone and an Android phone at both fright levels. Record: the hall, the page turn frame rate, sound after backgrounding, and autofill on the ledger.
- After the first green macOS run, commit the Hall screenshot baseline from the `webkit-smoke-results` artifact as `e2e/webkit-smoke.spec.ts-snapshots/hall-witching-hour-webkit-darwin.png`. Until then the hall check asserts the picture is not flat.
- Out of scope, not built: `zod/mini`, pausing the blood canvas off screen, Firefox support.
