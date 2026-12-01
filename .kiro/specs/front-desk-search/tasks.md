# Implementation Plan: Front Desk Search

## Overview

The implementation is TypeScript in strict mode, in `src/` with one constant in `shared/`. It builds in four lanes. Lane 0 lands first: the shared contracts (handoff modules, types, copy, text formatters, the Knock outcome bus, the Checkbox wrapper and the `ClawMarks` scenery primitive). Lanes A (search door), B (search engine and results page) and C (hall) then run in parallel in separate git worktrees, each owning its own files. A short integration phase, owned by lane B, wires the search door and the hall into `results-page.tsx` and adds the end-to-end suite. Every pure module is followed by its property test sub-task.

Conventions that apply to every task:

- Files use kebab-case names. Tests are colocated, and property tests sit in a `describe("properties")` block in the same file.
- Every property test uses fast-check with at least 100 runs, carries the tag comment `// Feature: front-desk-search, Property P04.N: <title>`, and has its identifier in the test title. Failing seeds are saved as regression `examples`.
- Tests run with `FIXTURE_MODE="true"`. The clock, timers, `matchMedia` and API functions are injected. No test calls the network or depends on real time.
- A task is done only when its tests pass, `npm run typecheck` is clean and `npm run lint` (including `lint:tokens`) is clean. Failing tests are never deleted, skipped or weakened.
- Read the bundled UI SDK docs (`node_modules/@ui-sdk/react/docs/components/`) for Combobox, Date Picker, Number Input, Select, Listbox, Progress, Checkbox and Button before coding a component that uses them. Import UI SDK parts only through `src/components/`.
- Colours, spacing, radii, fonts and durations come from tokens. The 3D numbers live only in `hall-geometry.ts`. Raked marks come only from `RakedText` and `Tally`, and claw marks on hall doors only from `ClawMarks` (built on `RakedDrawing`). No `--nd-blood-wet` outside those components.
- Copy comes from `copy.ts` and follows `copy-voice.md`. No em or en dashes anywhere; plain hyphens only.
- Requirement references use the requirement numbers of `requirements.md` (for example 4.6) with the brief ID where useful (R04.4.6).

## Tasks

- [x] 0. Lane 0: shared contracts (lands first, before lanes A, B and C start)
  - [x] 0.1 Add the search lifetime constant
    - Create `shared/search-lifetime.ts` exporting `SEARCH_LIFETIME_MS = 15 * 60 * 1000` with a comment that the value is to be verified on the developer portal and is shared with brief 05 (R05.7.1).
    - _Requirements: 12.7, Search_Lifetime (glossary)_

  - [x] 0.2 Implement the URL codec
    - Create `src/lib/handoff/search-url.ts` with `SearchState`, `SEARCH_PARAMS`, `normalizeSearchState`, `encodeSearch`, `decodeSearch(params, todayIso)` and `searchKey`, as in design Component 1.
    - Use `validateSearchRequest`, `MAX_*` limits, `SORT_VALUES`, `LocationTypeSchema` and `SUPPORTED_CURRENCIES` from `shared/`. Encode rooms as `2_2:5,9`. Canonical parameter order; `sort` omitted for Recommended; stars sorted and unique; name trimmed, 1 to 60 characters; `pmax` whole 1 to 999999.
    - `decodeSearch` never throws, returns every invalid or missing required parameter in `invalid`, and every valid value in `partial`.
    - _Requirements: 4.2, 4.3, 4.5, 8.1, 8.2_

  - [x]* 0.3 Write property test for the URL codec
    - **Property 1: URL state round-trips and decoding never throws (P04.1)**
    - In `src/lib/handoff/search-url.test.ts`. Generate valid normalized states from the shared limits and arbitrary query strings (garbage, duplicates, unicode, empty values).
    - **Validates: Requirements 4.2, 4.3, 4.5**

  - [x] 0.4 Implement the door signal and the navigation state
    - Create `src/lib/handoff/door-signal.ts` with `DoorOpened` (`propertyId`, `searchId`, `hotelName`, `doorIndex`, `currency`), `emitDoorOpened` (synchronous, listeners in subscription order, a throwing listener does not stop the others), `onDoorOpened` (returns unsubscribe) and `doorSideOf(index)` (even is left).
    - Create `src/lib/handoff/hotel-nav-state.ts` with `HotelNavState` (`v: 1`, `searchId`, `searchStartedAt`, `hotelName`, `doorIndex`), the guard `readHotelNavState(value)`, `hotelHref(propertyId, state)` (property id URL-encoded; a partial state writes only the parameters it has, for 06's links back) and `resultsHref(state)`. No `searchId` or start time ever goes into a URL.
    - Unit tests: subscribe and unsubscribe, listener order, guard rejects every malformed shape, `hotelHref` cannot change the path for ids containing `/`, `?` or `#`, a partial state decodes back as `{ ok: false, partial }` with the same values.
    - _Requirements: 7.6, 11.12, 12.2_

  - [x] 0.5 Add the shared types, copy and the Knock outcome bus
    - Create `src/features/search/types.ts` with `SearchStatus`, `SearchRun`, `Door`, `HeldRun`, `SearchOutcome`, `SearchDoorProps`, `HallProps`, `HotelListProps` and `HotelSearch` exactly as in the design, so lanes A, B and C compile against them.
    - Create `src/features/search/copy.ts` with every guest-facing string of the design (labels, costume and plain pairs, Button texts and accessible names, notices, disabled reasons, error table) and `countText(received, complete, filtered)` ("N hotels so far", "N hotels found", "... with your filters", singular for 1).
    - Create `src/features/search/search-outcome.ts` with `expectOutcome(key, { now, setTimer, clearTimer }, timeoutMs = 30000): Promise<SearchOutcome>` (as built 2026-11-21 the clock is optional and taken whole or not at all; always resolves; `{ kind: "error" }` after the timeout) and `reportOutcome(key, outcome)` (resolves every waiter for the key once). Unit tests with an injected clock.
    - _Requirements: 4.6, 4.10, 8.8, 8.9_

  - [x] 0.6 Implement the hotel text formatters
    - Create `src/features/search/hotel-text.ts` with `formatTotal(money)` (`Intl.NumberFormat("en-GB", { style: "currency", currency, currencyDisplay: "code" })`, minor units divided by the currency's digits, fraction shown only when not whole (amended 2026-11-22, whole-number prices): now `formatMoney(money, { whole: true })` from `shared/money.ts`, the nearest whole unit with halves up and never a fraction, so a door, a list row and the status line show "USD 313" for 312.50), `optionLabel(hotel, now)`, `signLines(hotel)`, `statusLine(index, count, hotel)`, `cancellationLine(hotel, now)` ("Free cancellation until 29 Oct" when the deadline is in the future, else "See cancellation terms") and `echoDate(iso)` ("12 DEC").
    - Each part appears only when the result has the field; nothing says "left", "sold out" or "unavailable".
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 11.2, 11.9_

  - [x]* 0.7 Write property test for the hotel text formatters
    - **Property 14: Labels and signs show only present fields (P04.14)**
    - In `src/features/search/hotel-text.test.ts`. Generate `HotelSummary` values with nullable fields set and unset, amounts in minor units and currencies from `SUPPORTED_CURRENCIES`, and an injected `now`.
    - **Validates: Requirements 7.2, 11.2**

  - [x] 0.8 Add the Checkbox wrapper
    - Create `src/components/checkbox.tsx` re-exporting `Checkbox`, `CheckboxIndicator` and `CheckboxGroup` from `@ui-sdk/react/checkbox` (check the entry name in the installed docs), importing `./controls.css` and a new `./checkbox.css` that styles `[data-slot="checkbox"]` with tokens (`--nd-veil`, `--nd-shadow-keyline`, `--nd-bone`, the house focus ring, `[data-checked]` with `--nd-blood` and a visible indicator).
    - Add the Checkbox to the gallery only if the design-system gallery test requires every wrapper to appear; otherwise leave the gallery alone.
    - _Requirements: 8.2_

  - [x] 0.9 Add the ClawMarks scenery primitive
    - Create `src/components/claw-marks.tsx` exporting `ClawMarks({ height })`: `RakedDrawing` with `value=""`, `strokes = tallyStrokes(4)` (four parallel gouges, no gate stroke), `runnels=[]`, `strike=null`, `box = tallyBox(4)`, `state="rest"`, `arrive={false}`, `run={false}`, inside an `aria-hidden` wrapper; `null` when `useFrightView().presentation === "plain"`. It imports only `raked-drawing.tsx`, `raked-strokes.ts` and `raked-text.css`; it draws no strokes of its own.
    - Unit tests: `null` at Lights On, `aria-hidden`, empty value, no focusable element.
    - _Requirements: 11.15, 13.1_

  - [x] 0.10 Checkpoint - Ensure all tests pass
    - Run `npm run typecheck`, `npm test` and `npm run lint`. Ask the owner if questions arise. Merge lane 0 before lanes A, B and C branch.

- [x] 1. Lane B: data layer and search engine
  - [x] 1.1 Add the raw response helper and the SSE parser
    - Extend `src/lib/api/client.ts` with `apiFetchResponse(path, init)`: the same session retry as `apiFetch`, returns the `Response` when ok, throws `ApiClientError` for a non-ok response with an `ApiError` body, and throws `StreamUnavailableError` (exported from `src/lib/api/search.ts`, or a shared errors file in `src/lib/api/`) for a non-ok response without one. Keep `apiFetch` behaviour unchanged; extend `client.test.ts`.
    - Create `src/lib/api/sse.ts` with `createSseParser()` (one `TextDecoder` in stream mode, `\r\n\r\n`, `\n\n` and `\r\r` boundaries across chunks, comment lines ignored, `data` lines joined, JSON parsed and checked with `StreamFrameSchema`, bad frames skipped).
    - _Requirements: 6.1, 6.10, 6.11_

  - [x]* 1.2 Write property test for the SSE parser
    - **Property 13: SSE parsing is independent of chunking (P04.13)**
    - In `src/lib/api/sse.test.ts`. Serialize generated valid frames with `encodeFrame`-equivalent text, interleave comments and invalid frames, split the bytes at arbitrary positions including inside multi-byte characters and between `\r` and `\n`.
    - **Validates: Requirements 6.1, 6.10, 6.11**

  - [x] 1.3 Implement the search API functions
    - Create `src/lib/api/search.ts` with `streamSearch(req, { onFrame }, signal)` and `fetchSearchPage(req, signal)` (unwraps `{ data }` and parses with `SearchPageSchema`).
    - `streamSearch` throws `StreamUnavailableError` for a network error, a missing body, or a non-ok response without an `ApiError` body, before the first frame; throws `ApiClientError` for an `ApiError` response; resolves `"done"` after a `done` frame and `"ended"` when the body ends without one; stops reading on abort.
    - Unit tests with a fake `fetchImpl` and `ReadableStream`.
    - _Requirements: 6.1, 6.2, 6.7, 6.9_

  - [x] 1.4 Implement the request builder
    - Create `src/features/search/search-request.ts` with `PAGE_SIZE = 20` and `toSearchRequest(state, page?, perPage?)`. `filter` only when a filter is set, with exactly those keys; `priceMax` in major units of the search currency; `currency` only when `cur` is set.
    - _Requirements: 8.5_

  - [x]* 1.5 Write property test for the request builder
    - **Property 10: The request carries exactly the state's filters (P04.10)**
    - In `src/features/search/search-request.test.ts`. Generate states with every subset of filters; also assert every built request passes `createSearchRequestSchema` for an injected today.
    - **Validates: Requirement 8.5**

  - [x] 1.6 Implement lamps and the run reducer
    - Create `src/features/search/lamps.ts` with `litLamps(received, previous)`.
    - Create `src/features/search/search-run.ts` with `initialRun`, `reduceRun` over the `RunEvent` union of the design, and `completionEffects(prev, next)` returning `{ cue: "door-knock" | null, announcement: string | null, notice: "nobody-answers" | null }`.
    - De-duplicate by id, keep arrival order, running-maximum progress, `hasMore` from pages or `totalCount > hotels.length` after `done`, ignore events after a terminal state except `page`.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.9, 5.10, 5.11, 6.1, 6.3_

  - [x]* 1.7 Write property tests for lamps
    - **Property 2: Lit lamps never fall within a search (P04.2)**
    - **Property 7: Lit lamps never exceed results and equal them at completion (P04.7)**
    - In `src/features/search/search-run.test.ts`. Generate event sequences with overlapping and duplicate hotels.
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.9, 5.10**

  - [x]* 1.8 Write property test for de-duplication and order
    - **Property 4: Hotels are unique and keep first-arrival order (P04.4)**
    - In `src/features/search/search-run.test.ts`.
    - **Validates: Requirements 6.1, 7.1**

  - [x]* 1.9 Write property test for completion effects
    - **Property 3: Completion effects (P04.3)**
    - In `src/features/search/search-run.test.ts`. Generate runs ending complete, empty, error and timed out.
    - **Validates: Requirements 5.3, 5.4, 5.11**

  - [x] 1.10 Implement held runs
    - Create `src/features/search/held-run.ts` with `createHeldStore(limit = 3)`, `holdRun` and `takeHeldRun(store, key, now)` returning `fresh`, `expired` or `none`, measuring age from `run.startedAt` against `SEARCH_LIFETIME_MS`. Export the app singleton store.
    - _Requirements: 12.4, 12.5, 12.7, 12.10_

  - [x]* 1.11 Write property test for held runs
    - **Property 12: Hold and restore is lossless (P04.12)**
    - In `src/features/search/held-run.test.ts`. Generate runs, current doors and clock values around the lifetime.
    - **Validates: Requirements 12.4, 12.5, 12.7, 12.10**

  - [x] 1.12 Implement the engine hook
    - Create `src/features/search/use-hotel-search.ts` as in design Component 6: restore or start per `searchKey`, stream with the fallback rule (fallback only on `StreamUnavailableError`), 2000 ms start-to-start polling (`POLL_INTERVAL_MS`, amended 2026-11-21 from 1500 ms) while `progress < 1`, the 45 s timer, abort and ignore-after-abort on unmount, key change and `hold`, `reportOutcome` on the first results, empty or error, rate-limit state for the notice with `autoRetried`, synthesized `partner_unavailable` when the stream ends without `done`, `showMore` (local reveal, then a page request, `moreError` on failure), `restart()` returning the outcome Promise.
    - Tests with a fake stream, fake page fetch and an injected clock and timers: every bullet of "Example and component tests" for `use-hotel-search` in the design.
    - _Requirements: 4.4, 4.6, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.12, 7.8, 7.9, 9.2, 9.3, 12.4, 12.5, 12.7, 12.10, Non-functional 2_

  - [x] 1.13 Checkpoint - Ensure all tests pass
    - Ask the owner if questions arise.

- [x] 2. Lane B: results page and flat list
  - [x] 2.1 Implement the progress element and the live region
    - Create `src/features/search/search-progress.tsx`: one `Progress` with `aria-label="Search progress"` and `value={Math.round(progress * 100)}`; `visual="bar"` shows label, track and indicator; `visual="lamps"` wraps the same element in `sr-only`.
    - Create `src/features/search/use-live-region.ts`: one polite region, `announce(text)` that clears and resets for repeated text.
    - _Requirements: 5.5, 5.6, 13.1_

  - [x] 2.2 Implement the list
    - Create `src/features/search/hotel-row.tsx` and `src/features/search/hotel-list.tsx` per design Component 9: `Listbox` named "Hotels" with `activation="manual"`, controlled `value={null}`, `onValueChange` with `reason === "item-press"` to activate, `onHighlight` to sync, a `controller` prop, `aria-label={optionLabel(hotel)}` per option, `visible` rows with lazy thumbnail and placeholder, `assistive` rows text-only inside `sr-only`, up to 4 `aria-hidden` skeletons while arriving, "Show more hotels" Button returning its Promise and the next-page error line.
    - Component tests: arrows never navigate, Enter, Space and click activate, image failure keeps the row usable, label text equals `optionLabel`.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12, 7.16_

  - [x] 2.3 Implement the brass plate and the notices
    - Create `src/features/search/brass-plate.tsx`: `Button` with `aria-label="Change search and filters"`, `aria-describedby` to the summary and count lines, the summary built from the state, the count from `countText`.
    - Create `src/features/search/search-notices.tsx`: every row of the design's Error Handling table, using `CostumeHeading` for costume and plain lines, `useCountdown` from `src/app/use-countdown.ts` with the injected clock for `rate_limited` (countdown only for a whole `retryAfter` of 1 or more; one automatic retry at zero), "Knock again" Buttons with `aria-label="Knock again, search again"` (amended 2026-11-21), "Change dates" and "Clear filters" actions, the ignored-filters notice naming each filter in plain words.
    - _Requirements: 4.7, 4.9, 5.4, 6.5, 8.4, 8.8, 8.9, 9.1, 9.2, 9.3, 9.4, 9.5, 9.7, 12.6, 12.7_

  - [x] 2.4 Implement the one open function
    - Create `src/features/search/use-open-door.ts` per design Component 7.
    - Tests: for each entry point, `emitDoorOpened` runs before `navigate`, navigation carries `hotelHref` and a valid `HotelNavState`, nothing is awaited, a second call is ignored, a running search ends `stopped` and is held.
    - _Requirements: 7.6, 12.1, 12.2, 12.3, 12.4_

  - [x] 2.5 Implement the results page
    - Replace `src/features/search/results-page.tsx` with `ResultsPage` per design Component 8, and add `src/features/search/results.css` (Lights On layout of the plate, Progress bar, notices and visible rows; the in-place door overlay container; the `sr-only` list wrapper).
    - Decode the URL, redirect invalid parameters to `/` with `state.invalid`, run the engine, choose `presentation` from `useFrightView().presentation` in this file only, own `current`, `listFocused`, `doorShown` and `opened`, sync current and highlight both ways, announce through the live region, move focus as specified, play `door-knock` from `completionEffects`, push for Knock again and replace for sort and filter changes. (amended 2026-11-22, owner ruling 2026-11-22: one button in place, same as the search door: the push is for Knock in place with a changed search.)
    - Until integration (task 5.1), render a placeholder `<div data-slot="hall-placeholder" aria-hidden="true" />` where the hall goes and a minimal in-place form slot where `SearchDoor` goes, both typed against `HallProps` and `SearchDoorProps` from `types.ts`. Remove both in task 5.1.
    - _Requirements: 4.4, 4.5, 4.7, 4.8, 5.5, 5.6, 7.12, 7.14, 7.15, 8.3, 8.6, 8.7, 9.6, 10.3, 10.5, 10.7, 11.3, 11.10, 11.14, 11.18, 11.20, 12.5, 12.8, 12.9, 13.1, 13.3, 13.4, 13.5_

  - [x] 2.6 Write component tests for the results page
    - In `src/features/search/results-page.test.tsx` with a fake engine and fake router: exactly one progressbar with the right value; live region sequence (start, door change, completion; nothing on arrival); focus on the `h1` once per search; restore focuses the held option and sends no request; expired restore shows the notice and searches; dial change keeps run, current door and highlight and sends no request; Lights On renders no hall and a visible Progress; invalid URL redirect names the fields.
    - _Requirements: 5.5, 5.6, 7.12, 11.10, 11.18, 12.5, 12.7, 13.1, 13.3, 13.4_

  - [x] 2.7 Checkpoint - Ensure all tests pass
    - Ask the owner if questions arise.

- [x] 3. Lane A: the search door
  - [x] 3.1 Implement the places lookup
    - Create `src/lib/api/places.ts` with `fetchPlaces(q, signal)` (`GET /api/places?q=` through `apiFetch`, unwrap `{ data: { places } }`, parse with `PlacesResponseSchema`).
    - Create `src/features/search/use-places.ts`: 250 ms quiet period after a change with 3 or more characters, abort the earlier request, drop responses of aborted requests, no request and closed list under 3 characters, `status` (`idle`, `loading`, `error`), `retry()` with the current text.
    - Tests with injected timers and a fake `fetchPlaces`.
    - _Requirements: 1.2, 1.5, 1.6, 1.10, Non-functional 1, Non-functional 2_

  - [x] 3.2 Implement the form draft
    - Create `src/features/search/form-draft.ts` per the design's Data Models: `draftFrom`, `setRoomCount`, `setAdults`, `setChildren`, `setAge`, `partySummary`, `guestCount`, `nightsBetween`, `toState(draft, todayIso)` with the disabled reasons from `copy.ts`.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 2.4, 2.5, 4.1_

  - [x]* 3.3 Write property test for room edits
    - **Property 5: Room edits keep the limits and the remaining rooms (P04.5)**
    - In `src/features/search/form-draft.test.ts`.
    - **Validates: Requirements 3.1, 3.2, 3.6, 3.7, 3.8**

  - [x]* 3.4 Write property test for nights
    - **Property 16: Nights are calendar days (P04.16)**
    - In `src/features/search/form-draft.test.ts`. Generate date pairs and time zone offsets for the injected clock.
    - **Validates: Requirement 2.4**

  - [x]* 3.5 Write property test for the Knock rule
    - **Property 17: Knock is enabled exactly for valid searches (P04.17)**
    - In `src/features/search/form-draft.test.ts`. Compare `toState` with a reference built on `validateSearchRequest`.
    - **Validates: Requirements 4.1, 2.5, 3.3**

  - [x] 3.6 Implement the echo slot and the door scenery
    - Create `src/features/search/search-echo.tsx` per the design (null at Lights On, null when not drawable or empty, `aria-hidden` wrapper, reserved box).
    - Create `src/features/search/door-scenery.tsx`: the two handprints as inline SVG with `fill: currentColor`, placed and rotated as in the mock, and the raked "COME IN" in the bottom right through `RakedText` (`--nd-mark-1`, reserved box, hidden below `48rem`), all inside an `aria-hidden` root, null when `useFrightView().scenery === "none"` so `RakedText`'s typeset fallback never appears at Lights On.
    - _Requirements: 1.7, 1.8, 1.9, 2.6, 2.7, 3.9, 3.10, 8.11, 10.2, 13.1, Non-functional 6_

  - [x]* 3.7 Write property test for raked echoes
    - **Property 15: Raked echoes equal their controls (P04.15)**
    - In `src/features/search/search-echo.test.tsx`, rendering the fields with generated values at Dusk and at Lights On.
    - **Validates: Requirements 1.7, 1.8, 2.6, 3.9, 8.11, 10.2**

  - [x] 3.8 Implement the fields
    - Create `src/features/search/destination-field.tsx`, `stay-dates-field.tsx`, `guests-field.tsx` and `sort-and-filters.tsx`, plus `use-today.ts` (local today, rechecked every 60 s with the injected clock) and `use-wide.ts` (`matchMedia("(min-width: 48rem)")`), per design Component 11 and the costume label table.
    - Date Picker: `minDays={2}`, `maxDays={31}` (1 to 30 nights, both endpoints counted), `min`, `max`, `months`, `startName`, `endName`, night count in type, `FieldError` text.
    - Filters: price Number Input with the chosen echo and "<currency>, whole stay" caption; Stars `CheckboxGroup`; name `Input` with `maxLength={60}`; Sort `Select` with five options; "Clear filters" while any filter is set; 400 ms quiet period or Enter for price and name; invalid values not applied.
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.6, 1.11, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5, 3.9, 8.1, 8.2, 8.3, 8.6, 8.7, 8.10, 8.11, 8.12_

  - [x] 3.9 Implement the door scene and the form
    - Create `src/features/search/search-form.tsx`, `src/features/search/search-door.tsx` and `src/features/search/search-door.css` per the design's DOM and the "Visual design: the search door" table, in both modes. Knock, Knock again and Walk the hall with their small plain lines and accessible names (amended 2026-11-22, owner ruling 2026-11-22: one button in place, same as the search door: Knock alone in both modes; in place it walks back when the search is unchanged and searches when it changed); disabled reasons with `aria-describedby`; Escape handling in place; focus to the heading or to Stay dates on open.
    - _Requirements: 4.1, 4.6, 4.8, 4.10, 8.8, 8.10, 10.1, 10.2, 10.4, 10.5, 10.6, 10.7_

  - [x] 3.10 Implement the search page at `/`
    - Replace `src/features/search/index.tsx` with `SearchPage`: prefill from its own query through `decodeSearch(...).partial`, show the inline message for `location.state.invalid`, `useRouteAnnouncer("Search hotels")`, Knock returns `expectOutcome(key)` and navigates to `resultsHref(state)`.
    - _Requirements: 4.2, 4.5, 4.6, 10.1_

  - [x] 3.11 Write component tests for the search door
    - In `src/features/search/search-door.test.tsx`: keyboard path from Destination to Knock; disabled reasons; Knock Promise settles on a reported outcome and after 30 s; in place, Escape with an open popup closes only the popup, Escape otherwise and Walk the hall restore destination, dates and party and keep sort and filters (amended 2026-11-22, owner ruling 2026-11-22: one button in place, same as the search door: Escape restores them; one Knock, unchanged walks back with no search, changed searches); no `[data-slot="raked"]` at Lights On; group labels "Places" only when rows exist and the empty text.
    - _Requirements: 1.3, 1.5, 4.1, 4.6, 10.4, 10.5, 10.6, 13.1_

  - [x] 3.12 Checkpoint - Ensure all tests pass
    - Ask the owner if questions arise.

- [x] 4. Lane C: the hall
  - [x] 4.1 Implement the geometry and the door maths
    - Create `src/features/search/hall-geometry.ts` with every constant of the design's geometry table and `hallStyle()` returning the `--hall-*` custom properties.
    - Create `src/features/search/doors.ts` with `toDoors`, `nextDoor`, `previousDoor`, `visibleDoors` and `segmentDarkness`; sides come from `doorSideOf` in `src/lib/handoff/door-signal.ts`.
    - _Requirements: 11.1, 11.4, 11.5, 11.16, 11.17_

  - [x]* 4.2 Write property test for walking
    - **Property 8: Walking stays inside the hall (P04.8)**
    - In `src/features/search/doors.test.ts`.
    - **Validates: Requirements 11.4, 11.5, 11.8**

  - [x]* 4.3 Write property test for list and doors
    - **Property 9: The list and the doors are the same hotels (P04.9)**
    - In `src/features/search/doors.test.ts`.
    - **Validates: Requirements 7.12, 7.13, 11.1, 11.11**

  - [x]* 4.4 Write property test for drawn doors
    - **Property 11: Only nearby doors are drawn (P04.11)**
    - In `src/features/search/doors.test.ts`.
    - **Validates: Requirement 11.17**

  - [x] 4.5 Implement the scenery plan
    - Create `src/features/search/scenery-plan.ts` with `sceneryFor(segment, doorCount, nights)`, `figureDepth({ doorCount, current, creep })` and `eyeOpacity({ figure, current })` per the design's "Scenery plan": wall pieces (including the `"tally"` slots, empty when `nights > MAX_TALLY_MARKS`) only on the wall opposite a door, claw placements on the leaves of doors 1 and 6, footprints then trail on the carpet, the slump in segment 5 when there are 6 or more doors (else the first tail segment), the pool in the first tail segment, the sconce only in the mouth segment.
    - Unit tests: no wall piece on a door's own wall; claws only at segments 0 and 5 and only when that door exists; slump placement for 1 to 10 doors; `sconce` only at segment -1; `eyeOpacity` within 0.15 to 0.4.
    - _Requirements: 11.15, 11.21, 11.22_

  - [x]* 4.6 Write property test for the figure
    - **Property 18: The figure never stands in front of a door (P04.18)**
    - In `src/features/search/scenery-plan.test.ts`.
    - **Validates: Requirement 11.15**

  - [x] 4.7 Implement the door segment and the blade sign
    - Create `src/features/search/blade-sign.tsx` (name, "from <total>", "rated <overall>" when present, from `signLines`) and `src/features/search/hall-door.tsx` (walls with the hole and frame, floor, ceiling, lamp with `data-lit`, leaf with `data-door-index`, number plate, knob, sign, `data-current`, `data-opening`), with `ClawMarks` on the leaf when `sceneryFor` gives a claw placement, stacked under the plate, knob and sign.
    - _Requirements: 5.1, 11.1, 11.2, 11.11, 11.12, 11.15_

  - [x] 4.8 Implement the hall scenery
    - Create `src/features/search/hall-scenery.tsx`: the mouth segment with its sconce (not a Lamp, never counted) and the tail segments, wall pieces with the wall tallies drawn by `Tally count={nights}`, floor marks, fog, the figure with its two faint eye points only at `scenery === "changing"` (opacity from `eyeOpacity`), the slump by door 6 as a plain silhouette (fading once passed at Witching Hour, reset per `searchKey`), the pool, `data-scenery` from `useFrightView().scenery`, the Witching Hour creep (interval from `profileOf(...).durMs.ambient * 1.5`, only while the hall is visible, the run is complete and the guest is idle; the dip fades over `--nd-dur-walk`; skipped when `profileOf(...).travel` is 0), creep reset per `searchKey`. No dying or flickering lamp.
    - _Requirements: 11.15, 11.21, 11.22, 13.2, Non-functional 5_

  - [x] 4.9 Implement the controls bar
    - Create `src/features/search/hall-controls.tsx`: status line in plain type, "Step back", "Open the door" (primary), "Walk on" with accessible names, `focusableWhenDisabled` with plain reasons, "Show more hotels" at the last shown door while more can be shown, `plainLines` prop, and the narrow tap target (`tabIndex={-1}`, `aria-hidden`, "Open door N", side from `doorSideOf`).
    - _Requirements: 4.9, 11.4, 11.5, 11.7, 11.9, 11.13_

  - [x] 4.10 Implement the hall scene
    - Create `src/features/search/hall.tsx` and `src/features/search/hall.css` per the design's DOM and the "Visual design: the hall" table: view, eye with parallax through `--hall-tilt-*` times `--nd-motion-travel`, track walking on `--nd-dur-walk` and `--nd-ease-walk`, `data-cut` for restore, click routing, Arrow Up and Arrow Down on the hall root, `opened` freeze, `data-list-focus` ring on the current door, only `transform` and `opacity` animated.
    - _Requirements: 5.7, 5.8, 7.15, 11.1, 11.6, 11.8, 11.14, 11.19, 12.3, 12.8, 13.2, Non-functional 5_

  - [x] 4.11 Write component tests for the hall
    - In `src/features/search/hall.test.tsx` with fixture hotels: no door, sign or lamp before the first hotel; lamps lit equal `lit`; Buttons, names, disabled reasons; Arrow keys; click routing; no input after `opened`; no text "left", "sold out" or "unavailable"; scene `aria-hidden` with no focusable descendant; at most `DOORS_BEHIND + 1 + DOORS_AHEAD` door segments; with reduced motion mocked, no running animations; lit `[data-part="lamp"]` count equals `lit` with the sconce present; claw marks only on doors 1 and 6, outside the plate, knob and sign; wall tallies equal `nights`; eye points only at Witching Hour.
    - _Requirements: 5.1, 5.5, 5.7, 11.2, 11.4, 11.5, 11.6, 11.8, 11.11, 11.15, 11.17, 11.21, 11.22, 12.3, 13.2_

  - [x] 4.12 Checkpoint - Ensure all tests pass
    - Ask the owner if questions arise.

- [x] 5. Integration (after lanes A, B and C have merged; lane B owns the files)
  - [x] 5.1 Wire the door and the hall into the results page
    - In `src/features/search/results-page.tsx`, replace the placeholders with `SearchDoor mode="in-place"` and `Hall`, passing the props of `types.ts` (including `nights = nightsBetween(state.checkIn, state.checkOut)`). Make the rest of the section `inert` while the door is shown.
    - Re-run all component tests of lanes A, B and C.
    - _Requirements: 4.8, 7.14, 7.15, 10.3, 10.4, 10.5, 11.1, 13.5_

  - [x] 5.2 Add the end-to-end suite
    - Create `e2e/search.spec.ts` per the design's end-to-end section: main flow at each fright level, keyboard only at Dusk and at Lights On, axe on every state including the fixture destinations `nd-fixture-empty`, `nd-fixture-429` and `nd-fixture-500`, reduced motion with no running animations, raked twins on `/`, back from `/hotel/:id` restoring the door with no new search request.
    - Status 2026-11-21: the full journey runs at Dusk and at Lights On (Witching Hour only in the reduced-motion check), and the raked twins on `/` are covered by the P04.15 component test, not by Playwright.
    - _Requirements: 4.4, 9.1, 9.2, 12.5, 12.9, 13.1, 13.2, Non-functional 4_

  - [x] 5.3 Check the performance budgets
    - Component test appending 200 fixture hotels (one frame per hotel) with a timing assertion; Playwright performance marks for first hotel visible within 500 ms of its frame, walking start within 100 ms, restore within 300 ms. Record numbers in the test output.
    - Status 2026-11-21: done. The 200-hotel component test is in `results-page.test.tsx` (logs `[perf]`), and the Playwright performance marks are in `e2e/performance.spec.ts` (commit 1701522, merged in bd0b225).
    - _Requirements: Non-functional 1, Non-functional 3, 11.19, 12.9_

  - [x] 5.4 Final checkpoint - Ensure all tests pass
    - Run `npm run typecheck`, `npm test`, `npm run lint` and `npm run e2e`. Ask the owner if questions arise.

- [x] 7. Owner UAT fixes (amended 2026-11-21, owner UAT)
  - [x] 7.1 Remove the price ceiling and hotel name filters from the door
    - Remove the "Maximum total price" and "Hotel name contains" cells from `sort-and-filters.tsx`, their draft fields, validation, Knock reasons and Clear filters handling from `form-draft.ts`, their copy (`doorCopy.priceMax`, `doorCopy.name`, `priceMaxError`, `nameFilterError`, `priceCaption`, `PARAM_NAMES.pmax`, `PARAM_NAMES.name`) from `copy.ts`, and their styles from `search-door.css`.
    - Drop `priceMax` and `name` from `SearchState.filter` and drop `pmax` and `name` from `SEARCH_PARAMS` in `src/lib/handoff/search-url.ts`: an older link with them still decodes, with them ignored as unknown parameters. Keep `filter.priceMax` and `filter.name` in `shared/schemas/search.ts` and `worker/routes/search-request.ts`; `filter.name` stays in use by `src/features/property/property-search.ts` (05 OQ1).
    - Update the affected tests (search door, form draft, echo, copy, search request, results page, notices, URL codec).
    - _Requirements: 4.2, 8.2, 8.3, 8.5, 8.6, 8.7, 8.11, 8.12; P04.10, P04.15_
  - [x] 7.2 Open the calendar on focus or click of a date input
    - In `stay-dates-field.tsx` with a `createDatePickerController()` controller and `openDatePickerKeepingFocus` from `src/components/date-picker.tsx`: open on focus and click with focus left in the input; cancel an outside-press close from a date input; a one-shot flag stops a close from reopening; close when focus leaves the field; Alt+Down moves focus into the open calendar.
    - Component tests for open on focus and click, typing still committing, Escape, Tab out, Alt+Down and closing after the end date; an e2e assertion in `e2e/search.spec.ts`.
    - _Requirements: 2.8_
  - [x] 7.3 Clearer field boxes on the door
    - In `search-door.css`, scoped to the door: brass-edged boxes on a sunken well with a 52 px hit area for the Destination combobox, the date inputs, the Guests number inputs and the Sort by trigger. Shared `controls.css` and the ledger are not changed.
    - _Requirements: 10.8_
  - [x] 7.4 Back navigation test
    - In `e2e/search.spec.ts`: at Dusk, search, open the trials hotel, take a key to the ledger, Back until `/results`, assert the hall is visible and the list is `sr-only`; at Lights On assert the list is the visible presentation.
    - _Requirements: 12.11, 13.1_
  - [x] 7.5 Checkpoint - Ensure all tests pass
    - Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run e2e`.

- [x] 8. Loading-state fixes (amended 2026-12-01)
  - [x] 8.1 Measure the live destination lookup
    - Time `GET /api/places` on `https://nightdesk.09-09-09.com` in a real browser, for a cache miss and a cache hit, and time the partner's `hotels/places` alone with the local staging key, to say where the time goes. Record the numbers in requirement R04.1.13.
    - Only if every common query misses the cache: propose (do not apply) a TTL or prefix-warming change for `worker/routes/places.ts`, checked against the Cloudflare Cache API docs, and ask the owner.
    - _Requirements: 1.13_
  - [x] 8.2 Slow line and ceiling for the places lookup
    - In `use-places.ts`: `PLACES_SLOW_MS = 2000` and `PLACES_CEILING_MS = 12000`, both timed from the request's start through the injected `setTimer`; `PlacesLookup.slow` is true while the current request is past the slow mark; at the ceiling the request is aborted and the lookup reports `error`; an answer, a newer text, a retry or unmount clears both timers.
    - In `copy.ts`: `doorCopy.destination.slow` = "Still looking. The directory is slow tonight." In `destination-field.tsx`: the list status reads the slow line while `slow` is true (the SDK's `ComboboxStatus` is `role="status"`, `aria-live="polite"`, `aria-atomic`, so the change is announced once).
    - Tests: `use-places.test.ts` (the harness records each timer's delay; slow line, ceiling, retry after the ceiling, a late answer after the ceiling dropped, an answer before 2 s never slow) and `destination-field.test.tsx` (the status text changes once, the ceiling shows the error and Try again). `e2e/search.spec.ts`: a held `/api/places` shows the slow line, then the error with Try again, and Try again lists the places.
    - _Requirements: 1.6, 1.12, 1.13, 1.14_
  - [x]* 8.3 Write property test for the places lookup timing
    - **Property 19: The slow line and the ceiling follow the request's wait (P04.19)**
    - In `src/features/search/use-places.test.ts`, `describe("properties")`.
    - **Validates: Requirements 1.12, 1.13**
  - [x] 8.4 No dead hall controls while the hotels answer
    - In `hall-controls.tsx`: the three Buttons stay rendered, disabled and focusable with no Door; their reason comes from the search status (`hallControlReason` in `hall-control-state.ts`): "The hotels are still answering." while searching, the no-results plain line once the search is over with no hotels, "The search ended before any hotel answered." after a stopped, timed-out or failed search with none. `hall.tsx` passes `status` and `filtered`; `results-page.tsx` passes `filtered`; `HallProps` gains an optional `filtered`. Remove `hallCopy.reasons.noDoors`. Accessible names keep the costume word first (WCAG 2.5.3) and the status line of R07.4.4 is unchanged.
    - Tests: amend the zero-door case in `hall.test.tsx` (it asserted "No doors yet." for an empty hall whose status was `complete`, which this task replaces), add the searching, empty, filtered and stopped cases; `results-hall.test.tsx` for the page; `e2e/waiting-hall.spec.ts` for the waiting hall's bar.
    - _Requirements: 11.3, 11.5_
  - [x]* 8.5 Write property test for the hall controls
    - **Property 20: An enabled Open the door exists if and only if a real door is current (P04.20)**
    - In `src/features/search/hall-control-state.test.ts` (pure rules) and over the rendered `HallControls` in `hall.test.tsx`.
    - **Validates: Requirements 11.3, 11.5**
  - [x] 8.6 Checkpoint - Ensure all tests pass
    - Run `npm run typecheck`, `npm test` and the e2e files `e2e/search.spec.ts` and `e2e/waiting-hall.spec.ts`. Do not deploy.
- [ ] 6. Stretch (only after briefs 05 and 06 are done, in this order)
  - [ ]* 6.1 Guest ghosts next to the guests control
    - _Requirements: 14.1, 14.2, 14.3, 14.9_
  - [ ]* 6.2 Moon almanac in the Date Picker calendar (`moon-phase.ts`, custom `CalendarDay` content, text legend)
    - _Requirements: 14.4, 14.5_
  - [ ]* 6.3 Write property test for the moon phase
    - **Property 6: Moon phase is in range and periodic (P04.6)**
    - In `src/features/search/moon-phase.test.ts`.
    - **Validates: Requirement 14.4**
  - [ ]* 6.4 Fog map of results with coordinates
    - _Requirements: 14.6, 14.7, 14.8_

## Notes

- Tasks marked with `*` are optional for a faster MVP, but the testing steering rule asks to keep the property tests, so run them before each checkpoint.
- Each task references requirements for traceability. Property tests validate the universal properties of the design; component and end-to-end tests cover the examples and edge cases.
- Files and their tests belong to exactly one lane. A lane that needs a change in another lane's file asks that lane's owner; it never edits the file itself.

## Interfaces with other specs

What 04 hands to 05 (property and key rack) and 06 (guest ledger and payment). 05 and 06 import only from `src/lib/handoff/` and `shared/`, never from `src/features/search/`.

1. URL: `/hotel/:id?<query>`. `:id` is `HotelSummary.id`, URL-encoded. `<query>` is exactly the query string of the `/results` URL the door was opened from, produced by `encodeSearch(state)`: always `loc`, `lt`, `ln`, `in`, `out`, `rooms`; and `sort`, `stars`, `cur` when set (`pmax` and `name` dropped, amended 2026-11-21, owner UAT). Decode with `decodeSearch(params, todayIso)` from `src/lib/handoff/search-url.ts` to get `checkIn`, `checkOut`, `rooms` (each `{ adults, children: number[] }`) and `currency` (absent means `DEFAULT_CURRENCY`).
2. Client state in `location.state`, read with `readHotelNavState(location.state)` from `src/lib/handoff/hotel-nav-state.ts`: `{ v: 1, searchId: string, searchStartedAt: number, hotelName: string, doorIndex: number }`. `searchId` is session bound and must be passed back exactly as received. `searchStartedAt` is epoch ms; offers expire at `searchStartedAt + SEARCH_LIFETIME_MS` (R05.7.1). The state is present when the door was opened in this tab (it survives a reload of that tab) and absent on a shared link, a new tab or a direct load; then 05 has no `searchId` and falls back to its own Check rates form search, prefilled from the decoded query (R05.8). Nothing else travels: no hotel summary, no price, and no `sid` or `st` query parameter.
3. Signal: `onDoorOpened(listener)` from `src/lib/handoff/door-signal.ts` receives `{ propertyId, searchId, hotelName, doorIndex, currency }` synchronously before navigation starts, for the preload and walk-in of R05.9.1; `currency` is `cur` or `DEFAULT_CURRENCY`. `doorSideOf(doorIndex)` returns `"left"` for even indexes. The opened leaf carries `data-opening`. 05's walk-in draws its own copy of the door, so the hall draws nothing further.
4. Return: 05's "Back to the hall" calls `navigate(-1)` when `readHotelNavState(location.state)` is not null, else `navigate(resultsHref(state))`. `/results` then restores the held run for `searchKey(state)` at `doorIndex` with focus on that hotel's option, or shows "The night has moved on" and searches again when the held run is older than `SEARCH_LIFETIME_MS`, or searches afresh when nothing is held (for example after a reload).
5. Constant: `SEARCH_LIFETIME_MS` from `shared/search-lifetime.ts`.
6. 06 gets the search from 05 through `CreateStayInput.search`. For any link back to a hotel it uses `hotelHref(propertyId, { checkIn, checkOut, rooms, currency })` (a partial state, no navigation state), which 05 opens on its Check rates form prefilled.
7. 04 has no `property_id` search path. The property-limited search is 05's stopgap (partner-proxy R5.16 rejects `property_id`, owner rule).

## Parallel work lanes

Lane 0 is small and lands first on `main`. Lanes A, B and C then branch from it into separate worktrees and run at the same time. Integration (task 5) runs after A, B and C have merged, in lane B's files. No file is owned by two lanes; colocated tests belong to the lane that owns the file under test.

| Lane | Tasks | Files owned |
|---|---|---|
| 0 - Shared contracts (first, small) | 0.1 to 0.10 | `shared/search-lifetime.ts`; `src/lib/handoff/search-url.ts`, `src/lib/handoff/door-signal.ts`, `src/lib/handoff/hotel-nav-state.ts` (and their `.test.ts`); `src/features/search/types.ts`, `src/features/search/copy.ts`, `src/features/search/hotel-text.ts`, `src/features/search/search-outcome.ts` (and tests); `src/components/checkbox.tsx`, `src/components/checkbox.css`, `src/components/claw-marks.tsx` (and tests). Route wiring: none needed, `src/app/routes.tsx` already lazy-loads `src/features/search/index.tsx` and `src/features/search/results-page.tsx` and is not edited. |
| A - Search door | 3.1 to 3.12, stretch 6.1 and 6.2 to 6.3 | `src/lib/api/places.ts`; `src/features/search/index.tsx`, `search-door.tsx`, `search-door.css`, `search-form.tsx`, `destination-field.tsx`, `stay-dates-field.tsx`, `guests-field.tsx`, `sort-and-filters.tsx`, `search-echo.tsx`, `door-scenery.tsx`, `form-draft.ts`, `use-places.ts`, `use-today.ts`, `use-wide.ts` (stretch: `moon-phase.ts`, `guest-ghosts.tsx`), and their tests. |
| B - Engine, results page, list, integration | 1.1 to 1.13, 2.1 to 2.7, 5.1 to 5.4, stretch 6.4 | `src/lib/api/client.ts` (extension), `src/lib/api/sse.ts`, `src/lib/api/search.ts`; `src/features/search/search-request.ts`, `lamps.ts`, `search-run.ts`, `held-run.ts`, `use-hotel-search.ts`, `use-open-door.ts`, `use-live-region.ts`, `results-page.tsx`, `results.css`, `hotel-list.tsx`, `hotel-row.tsx`, `brass-plate.tsx`, `search-progress.tsx`, `search-notices.tsx` (stretch: `fog-map.tsx`), and their tests; `e2e/search.spec.ts`. |
| C - Hall | 4.1 to 4.12 | `src/features/search/hall.tsx`, `hall.css`, `hall-door.tsx`, `blade-sign.tsx`, `hall-controls.tsx`, `hall-scenery.tsx`, `hall-geometry.ts`, `doors.ts`, `scenery-plan.ts`, and their tests. |

How the lanes meet:

- A, B and C compile only against lane 0: `types.ts` (`SearchDoorProps`, `HallProps`, `HotelListProps`, `HotelSearch`, `SearchRun`), `copy.ts`, `hotel-text.ts`, `search-outcome.ts` and `src/lib/handoff/*`.
- A never imports B's or C's files. The Knock Promise reaches B through `search-outcome.ts`.
- C never imports B's or A's files. It receives hotels, `lit`, `current` and callbacks through `HallProps` and tests itself with fixture hotels.
- B renders placeholders for the door and the hall until task 5.1, then imports `SearchDoor` (A) and `Hall` (C). B's `use-open-door.ts` uses `doorSideOf` only through lane 0.
- If a lane finds that a lane 0 contract must change, it stops and asks the owner, and the change lands in lane 0 on `main` before the lanes rebase.
