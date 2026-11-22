# Implementation Plan: Property and Key Rack

## Overview

The implementation is TypeScript in strict mode in `shared/`, `src/` and `e2e/`. It builds from a small set of shared contracts (lane 0), then four lanes that can run at the same time in separate worktrees: the pure offer logic with its property tests (lane A), the rates side of the door (lane B), the house, photographs and walking (lane C), and the data hooks and page state (lane D). A short closing integration assembles the page, wires the ports to brief 06 and the front-desk-search client, and runs the end-to-end suite. Each pure module is followed by its property test sub-task.

**Gate.** Specs 01 foundation, 02 design-system and 03 partner-proxy are done. Before lane 0 starts, confirm with the owner that brief 05 may start (`status.md` says briefs 04 to 06 need the owner). Lane 0 needs front-desk-search lane 0 merged (`src/lib/handoff/`, `shared/search-lifetime.ts`), because `types.ts` names `SearchState` and `HotelNavState`. Lanes A to D need only lane 0. The closing integration needs lanes A to D merged, plus the front-desk-search pieces named in "Interfaces with other specs" (`onDoorOpened`, the search client) and `createStay` from 06's lane 0. Where one of those is missing at closing time, stop and ask the coordinator; do not create it under this spec.

Conventions that apply to every task:

- Files use kebab-case names. One React component per file. Tests are colocated, and property tests sit in a `describe("properties")` block in the same file.
- Every property test uses fast-check with at least 100 runs, carries the tag comment `// Feature: property-and-key-rack, Property N: <title>`, and has its identifier (for example `P05.4`) in the test title. Failing seeds are saved as regression `examples`. Property tests are not optional: they are hackathon evidence.
- Tests run with `FIXTURE_MODE="true"`. The clock is injected (`Clock`). No test calls the network.
- A task is done only when its tests pass and `npm run typecheck` is clean. Failing tests are never deleted, skipped or weakened.
- Use tokens only. No raw colour, spacing, radius, font or duration values in `.tsx` or CSS. Never edit `src/theme/tokens.css`, `tokens.ts`, `fonts.css` or `fonts/`. A missing token goes to `docs/handoff/token-requests.md`, the nearest token is used, and the spot gets a `TODO(token)` comment. Only `raked-text.css` names `--nd-blood-wet`.
- Branch on `useFrightView()` flags only, and only in `RateOption`, `PhotoViewer`, `PhotoMosaic` (amended 2026-11-22, image mosaic), `DoorScenery` and the `WalkIn` mount rule. Never read `data-fright`, `data-motion` or the level.
- UI SDK code is never written from memory. Before each component task, re-read the page under `node_modules/@ui-sdk/react/docs/components/` (tabs, listbox, carousel, dialog, button, date-picker, number-input) and use only the wrappers in `src/components/`.
- Partner text is rendered as text. No `dangerouslySetInnerHTML`. Nothing invented is added to hotel text, and nothing is drawn into or over a photograph.
- Copy comes from `src/features/property/copy.ts` and follows `copy-voice.md`. Plain hyphens only.
- Features do not import from each other. Only `src/lib/api/` calls `fetch`.
- Do not use `any`. Comment only the reason for something non-obvious.
- Before finishing any task, check that the diff has no key-shaped strings, no private hostnames and no real personal data.

## Tasks

- [x] 0. Lane 0: shared contracts (lands first, alone)
  - [x] 0.1 Write the type and copy modules
    - Create `shared/offer-terms.ts` with the types `PriceBreakdown` (including `dueAtHotelEmpty` and `dueAtHotelUnavailable`) and `TimelineStep` exactly as in `design.md`. Types only.
    - Create `src/features/property/types.ts` with `BlockedReason`, `OfferView`, `RoomGroup`, `SearchContext` (over `SearchState` from `src/lib/handoff/search-url.ts`), `NavState` (re-export of `HotelNavState`), `Photo`, `CreateStayInput` (the same shape as 06's `CreateStayRequest`, `currency: SupportedCurrency`), `CreateStay`, `ReserveOutcome` (with `too_many`), `PropertySearchInput`, `PropertySearchResult`, `SearchPort`, `PropertyApi`, `Clock`, `DeriveOffers`, `RunPropertySearch`, and the prop interfaces of every component in `design.md` "Presentation components". Types only, no logic.
    - Create `src/features/property/copy.ts` with every string of the page: tab names, plate parts, headings (costume and plain), key states ("total", "in your hand"), fob texts, reason notes per Blocked_Reason, closet lines (including "Hotel fees could not be loaded. Ask the hotel before you travel."), curse clause lines, the `too_many_stays` notice, reserve bar lines, notices of `design.md` "Error Handling", Check rates labels and messages, walk and back labels, accessible names. Functions for strings with values (for example `ratesFor(name)`).
    - _Requirements: R05.1.1, R05.1.5, R05.3.2, R05.3.4, R05.3.6, R05.3.7, R05.3.10, R05.3.11, R05.3.15, R05.4.1, R05.4.2, R05.5.1, R05.6.1, R05.6.4, R05.7.2, R05.7.3, R05.8.2, R05.9.3_
  - [x] 0.2 Write `shared/money.ts`
    - `minorDigits`, `formatMoney` (`Intl.NumberFormat("en-GB", { style: "currency", currency, currencyDisplay: "code", trailingZeroDisplay: "stripIfInteger" })` over `amount / 10 ** minorDigits`), `majorWholeDigits`, `minorPart`, `addMoney`, `subtractMoney` (throw on a currency mismatch). Integer arithmetic only; divide only when formatting.
    - Add `worker/partner/money-agreement.test.ts`: for every `SUPPORTED_CURRENCIES` entry plus JPY, KWD and ISK, `10 ** minorDigits(c)` equals `toMinorUnits(1, c)` from `worker/partner/normalize.ts`.
    - _Requirements: R05.3.13, R05.4.6_
  - [x] 0.3 Write property tests for money formatting
    - **Property 8 (part): formatted total and drawn digits agree (P05.8)**
    - In `shared/money.test.ts`. For any amount and supported currency: `majorWholeDigits(m)` is digits only and equals the integer part of `formatMoney(m)` with separators removed; `minorPart(m)` is null exactly when the minor part is zero; `addMoney(subtractMoney(a, b), b)` equals `a`.
    - **Validates: Requirements R05.3.13, R05.4.6**
  - [x] 0.4 Write `src/lib/api/property.ts`
    - `getProperty(id, signal?)`, `getPropertyImages(id, page, signal?)` (`perPage` default), `getRooms(searchId, propertyId, currency, signal?)`, each through `apiFetch`, URL-encoding every segment and query value, unwrapping `{ data }`, and parsing with `PropertyContentSchema`, `ImagesResponseSchema` and `RoomsResponseSchema`. A parse failure throws `ApiClientError` with code `partner_contract`. The `searchId` is passed exactly as given.
    - Tests in `src/lib/api/property.test.ts` with an injected `fetchImpl`: paths, encoding of a `searchId` containing dots and base64url characters, error passthrough (`not_found`, `search_expired`, `rate_limited` with `retryAfter`).
    - _Requirements: R05.1.1, R05.1.6, R05.7.1, R05.7.3_
  - [x] 0.5 Checkpoint
    - `npm run typecheck`, `npm test`, `npm run lint`. Merge lane 0 before lanes A to D branch.

- [x] 1. Lane A: pure offer logic
  - [x] 1.1 Write `shared/partner-time.ts`
    - `parsePartnerTime` reads year, month, day, hour, minute and the offset literally from an ISO-like string (seconds and fractions ignored), with no `Date` conversion. `formatPartnerTime` gives "8 Dec 2026, 18:00 UTC", "8 Dec 2026, 18:00 UTC+01:00", or the `UNZONED_LABEL` form; an unparseable string is returned as it is. `partnerInstant` returns epoch ms, reading a string with no offset as UTC+14 (the earliest instant, so a free window is never thought open for longer than it is).
    - _Requirements: R05.5.5_
  - [x] 1.2 Write property tests for partner time
    - **Property 13: Deadlines are shown without conversion (P05.13)**
    - In `shared/partner-time.test.ts`. Generate timestamps with `Z`, positive and negative offsets, no offset, seconds and fractions. The displayed digits equal the raw fields; the label matches the raw offset; `partnerInstant` of a string with an offset equals `Date.parse` of it.
    - **Validates: Requirements R05.5.5**
  - [x] 1.3 Write `shared/cancellation-timeline.ts`
    - `freeWindowEnd` and `toTimeline` per `design.md` "Algorithms": free step first, fee steps sorted by start then end (null last) then fee then index, zero-fee entries folded, null `to` as "until check-in", a fee above the total clamped. Texts from `formatPartnerTime` and `formatMoney`. Example test from `fixtures/partner/rooms.refundable.json` (unordered entries with a zero-fee entry).
    - _Requirements: R05.5.2, R05.5.3, R05.5.6_
  - [x] 1.4 Write property tests for the timeline
    - **Property 5: Timeline steps are ordered, one free step first, no fee above the total (P05.5)**
    - In `shared/cancellation-timeline.test.ts`. Entries in any order with zero and non-zero fees, null `to`, missing deadline. Also: the step count equals the number of non-zero entries plus one when a free window exists.
    - **Validates: Requirements R05.5.2, R05.5.3**
  - [x] 1.5 Write `shared/price-breakdown.ts`
    - `breakDown`, `dueAtHotelLines`, `perNightAverage` per `design.md`. Due-at-hotel lines: mandatory lines, then "Optional: " lines, then the payment line built from `onsitePayments`; never summed. A null property gives `dueAtHotelUnavailable: true` and `dueAtHotelEmpty: false`. Examples from `fixtures/partner/property.default.json`.
    - _Requirements: R05.4.3, R05.4.4, R05.4.5, R05.4.6, R05.4.7, Requirement 4.12_
  - [x] 1.6 Write property tests for the breakdown
    - **Property 1: Before tax plus taxes equals the total (P05.1)**
    - **Property 2: No tax amount means no computed tax row (P05.2)**
    - **Property 11: Every on-site line is listed once and never added (P05.11)**
    - **Property 12: The average per night is within half the night count (P05.12)**
    - In `shared/price-breakdown.test.ts`. Also: no line is negative; `dueAtHotelEmpty` and `dueAtHotelUnavailable` are never both true.
    - **Validates: Requirements R05.4.2, R05.4.3, R05.4.4, R05.4.5, R05.4.7**
  - [x] 1.7 Write `src/features/property/offer-view.ts`
    - `blockedReasonOf` (order: expired, no_terms, non_refundable, no_free_window, deadline_passed), `toOfferView`, `offerLabel`, `bedSummary`, `boardOf`. Group name from rooms in `idx` order joined with " and ". Labels per R05.3.2 criteria 3 and 4, from `copy.ts`.
    - _Requirements: R05.3.2, R05.3.3, R05.3.4, R05.5.6, R05.7.2_
  - [x] 1.8 Write property tests for offer views
    - **Property 3: Selectable exactly when refundable, open window, terms and not expired (P05.3)**
    - **Property 6: The label carries the name, the total and the cancellation phrase (P05.6)**
    - In `src/features/property/offer-view.test.ts`, with the clock injected.
    - **Validates: Requirements R05.3.2, R05.3.4, R05.5.6, R05.7.1**
  - [x] 1.9 Write `src/features/property/room-groups.ts`
    - `groupKeyOf` (with the name and beds fallback for a null `propertyRoomId`), `groupOffers`, `initialTab`, `revealBatches`, `RAKED_PER_GROUP = 5`, `KEY_BUDGET = 30`. Stable sorts throughout.
    - _Requirements: R05.3.1, R05.3.3, R05.3.8, R05.3.10, R05.3.11, R05.3.12_
  - [x] 1.10 Write property tests for grouping and reveal
    - **Property 4: Every offer in exactly one group, ascending inside (P05.4)**
    - **Property 7: Same rooms in the same order means the same group; groups ordered by fromTotal (P05.7)**
    - **Property 9 (model): One key per offer, at most 5 drawn per group, at most 30 before any press, all reachable (P05.9)**
    - **Property 10: Initial tab and empty initial selection (P05.10)**
    - **Property 17: Plate label shows "from" exactly when fromTotal exists (P05.17)** (on a pure `plateLabel(group)` exported here)
    - In `src/features/property/room-groups.test.ts`.
    - **Validates: Requirements R05.3.1, R05.3.3, R05.3.8, R05.3.10, R05.3.11, R05.3.12**
  - [x] 1.11 Write `src/features/property/offer-expiry.ts`
    - `isExpired` and `msUntilExpiry`; a start time in the future counts as now.
    - _Requirements: R05.7.1_
  - [x] 1.12 Write property tests for expiry
    - **Property 14: Expired exactly on a 410 or after the lifetime (P05.14)**
    - In `src/features/property/offer-expiry.test.ts`. Also: `msUntilExpiry` is never negative and is 0 exactly when expired by time.
    - **Validates: Requirements R05.7.1**
  - [x] 1.13 Write `src/features/property/search-context.ts`
    - `readSearchContext(params, navState, todayIso)`: the search keys only through `decodeSearch` from `src/lib/handoff/search-url.ts`, the `searchId` and `searchStartedAt` only through `readHotelNavState` from `src/lib/handoff/hotel-nav-state.ts`; null when either is missing or invalid; never throws; never reads `sid` or `st` from the query. `prefillOf` (the decoded state or `partial`, for Check rates), `contextHref` (over `hotelHref`), `nightsOf`. No local copy of the codec. The `searchId` is not trimmed, decoded twice or changed.
    - _Requirements: R05.1.5, R05.7.3, R05.8.1, R05.12.1, R05.12.2_
  - [x] 1.14 Write property tests for the search context
    - **Property 15: Search context from the query and HotelNavState keeps the searchId byte for byte; read never throws and never reads it from the query (P05.15)**
    - In `src/features/property/search-context.test.ts`.
    - **Validates: Requirements R05.7.3, R05.8.2**
  - [x] 1.15 Lane A checkpoint
    - `npm run typecheck`, `npm test`, `npm run lint:tokens`.

- [x] 2. Lane B: the rates side of the door
  - [x] 2.1 Write `src/components/closet-breakdown.tsx` and `src/components/offer-terms.css`
    - Props from `types.ts`. A `Button` disclosure with `aria-expanded` and `aria-controls`, heading "Skeletons in the closet" and subtitle "Taxes and fees"; the panel is a `dl` with "Room price before tax", "Taxes", "Total charged now", or the no-breakdown line; then "Due at the hotel (not included in the total)" with the lines, "None reported" when `dueAtHotelEmpty`, or "Hotel fees could not be loaded. Ask the hotel before you travel." when `dueAtHotelUnavailable`. Controlled `open`. Styles per `design.md` token table (bill rows, disclosure).
    - Tests: closed by default, Enter and Space toggle, names, the no-tax variant, the unavailable variant never says "None reported", no raked drawing inside.
    - _Requirements: R05.4.1, R05.4.2, R05.4.3, R05.4.4, R05.4.7, R05.4.8, Requirement 4.12_
  - [x] 2.2 Write `src/components/curse-clause.tsx`
    - `CostumeHeading` "The curse clause" / "Cancellation terms", then an `ol` of steps with the rail and dots as CSS on the list (in `offer-terms.css`); "No cancellation terms were provided" when `steps` is empty. No drawn content.
    - Tests: list semantics (`ol`, one `li` per step), the free step first, empty variant.
    - _Requirements: R05.4.1, R05.5.1, R05.5.3, R05.5.4, R05.5.6_
  - [x] 2.3 Write `src/features/property/rate-option.tsx`
    - One `ListboxItem` per `OfferView` with `aria-label={view.label}`, `disabled={!view.selectable}`, the parts of `design.md` "Key". With `presentation === "full"` and `drawn`, draw `majorWholeDigits(total)` with `RakedText` (`chosen`, `struck`, height from `mark["--nd-mark-3"]` or `mark["--nd-mark-2"]` below 768 px), the currency and the minor part in type, and the formatted total as visually hidden text. Otherwise typeset the formatted total. Fob, beds, reason note, state text "total" or "in your hand". One key icon.
    - _Requirements: R05.3.1, R05.3.2, R05.3.4, R05.3.13, R05.3.14, R05.3.15, R05.10.1_
  - [x] 2.4 Write property tests for keys
    - **Property 8: The real text total equals the formatted total, the drawn digits its whole units (P05.8)**
    - **Property 18: Every drawn total has an equal text twin and is aria-hidden (P05.18)**
    - In `src/features/property/rate-option.test.tsx`, rendering with generated `OfferView` values (built in the test, not with lane A code) under `full` and `plain`.
    - **Validates: Requirements R05.3.13, R05.10.1**
  - [x] 2.5 Write `src/features/property/door-scenery.tsx`
    - The handprint beside the selected key: inline SVG, `aria-hidden`, `fill: var(--nd-blood-dry)`, behind the key, opacity fade over `--nd-dur-2`. Renders nothing when `scenery === "none"`. Never inside a photo viewer.
    - Tests: absent at Lights On, `aria-hidden`, not focusable.
    - _Requirements: R05.3.9, R05.10.1_
  - [x] 2.6 Write `src/features/property/room-rates.tsx`
    - One `Listbox` with `aria-label="Rates for <name>"`, `activation="manual"`, controlled `value`. First `RAKED_PER_GROUP` options drawn, the rest typeset after "Show more rates" (same Listbox). `onValueChange` selects only selectable ids and plays `key-jingle` once per new selection through `useSound().play`. Renders the `terms` slot only when the selected offer is in this group. Heading "Raked into the door" / "Rates, lowest total first".
    - Tests: one option per offer, no extra options, arrows move without selecting, disabled options skipped and `aria-disabled`, jingle once, overflow behaviour.
    - _Requirements: R05.3.1, R05.3.5, R05.3.8, R05.3.12_
  - [x] 2.7 Write property test for rendered keys
    - **Property 9 (rendered): no key without an offer, no offer twice, at most 5 drawn (P05.9)**
    - In `src/features/property/room-rates.test.tsx`, with generated groups and random "Show more rates" presses.
    - **Validates: Requirements R05.3.1, R05.3.8, R05.3.9**
  - [x] 2.8 Write `src/features/property/room-tabs.tsx` and `room-plates.css`
    - `Tabs` with `aria-label="The house and its rooms"`, controlled, house tab first, one plate per visible group with name, occupancy and "from" line (or "no bookable rate"), `TabsIndicator`, "Show more rooms" Button that reveals the next batch and focuses its first new tab. Plate styles per the token table (tilt, nails, brass, selected plate straight and raised).
    - Tests: names, order, labels, show more and focus.
    - _Requirements: R05.1.3, R05.3.8, R05.3.10, R05.3.11_
  - [x] 2.9 Write `src/features/property/reserve-bar.tsx` and `rates.css`
    - Typeset total and plain line ("<group>, <board>. Charged now for N nights, G guests."), "An average of <amount> per night", or "Rooms from <amount>" with "Choose a key to see its total" when nothing is selected. `Button variant="primary"`, text "Take this key", `aria-label="Reserve this room"`, `focusableWhenDisabled`, reason text "Choose a key first", `onClick` returns the `onReserve` Promise. Sticky foot styles, wide and narrow. Key styles in `rates.css`.
    - Tests: disabled until selection, Promise returned (pending state), no raked drawing.
    - _Requirements: R05.4.1, R05.4.7, R05.4.8, R05.6.1, R05.6.2, R05.6.6_
  - [x] 2.10 Lane B checkpoint
    - `npm run typecheck`, `npm test`, `npm run lint:tokens`.

- [x] 3. Lane C: the house, the photographs and walking
  - [x] 3.1 Write `src/features/property/property-header.tsx`
    - Top strip: "Back to the hall" Button (`aria-label="Back to results"`), `h1 tabIndex={-1}` with the name, facts line from present fields only.
    - Tests: missing fields omitted, `h1` focusable.
    - _Requirements: R05.1.2, R05.1.5, R05.9.3_
  - [x] 3.2 Write `description-sections.tsx`, `house-panel.tsx` and `house.css`
    - Known keys in the order Overview, Rooms, Dining, Location, Amenities, then other keys in received order with the key as a sentence-case heading; amenities and policies lists; the due-at-hotel lines; parchment notice styles. The content-failed notice and "Try again".
    - Tests: order, text rendering of markup-like strings as text, no section for an empty key.
    - _Requirements: R05.1.3, R05.1.4, R05.1.5_
  - [x] 3.3 Write `gash-geometry.ts` and `photo-gashes.tsx`
    - The four gash paths and the four wider edge paths from the mockup (`#nd-gash`, `#nd-gash2`) as path data. `PhotoGashes` renders the `<svg><defs>` with ids from `useId()` and the raw edge span (`--nd-raw-edge`) behind the viewport. No state.
    - _Requirements: R05.2.8_
  - [x] 3.4 Write `photo-viewer.tsx` and `photos.css`
    - Carousel with `aria-label`, controlled `page`, slides of `md` images (first eager, rest lazy, aspect ratio reserved), each a button that opens full size; caption row with Previous, caption ("Photograph N", "of M" only when the last page answered `hasMore: false`), Next; "Full size" Button below the frame; thumbnail buttons with `aria-pressed` and "Photograph N, <caption>". `data-frame="gashes"` when `presentation === "full"`, else `"plain"` (the one branch). Clip on the viewport, focus ring on the frame, grade with `var(--nd-photo-grade)`. `onError` reports the failed id. Near-end paging (within 3).
    - Tests: names, alt rules, lazy attributes, no autoplay and no play toggle, near-end request once, failed image removed and numbering contiguous, placeholder when empty, nothing positioned over the image box, plain frame at Lights On, photo page kept across a presentation change.
    - _Requirements: R05.2.1, R05.2.2, R05.2.3, R05.2.4, R05.2.5, R05.2.6, R05.2.7, R05.2.8, R05.2.9, R05.10.1, R05.10.2_
  - [x] 3.5 Write `photo-dialog.tsx`
    - `Dialog` with the photo at `lg` (or `md`), `object-fit: contain`, no filter, caption as title, Close; Escape closes; focus returns to the opener.
    - Tests: Escape, focus return, no `filter` and no clip on the image at every presentation.
    - _Requirements: R05.2.4_
  - [x] 3.5a (amended 2026-11-22, image mosaic) Write `mosaic-layout.ts`, `photo-mosaic.tsx`, `house-gallery.tsx`, the mosaic part of `photos.css`, and shorten the house notice
    - `mosaicLayout(count)`: `min(count, 7)` slots, areas `a` to `g`, `a` large. `PhotoMosaic`: one `button` tile per slot (name "Full size, <alt>", `alt` per R05.2.2, `md` URL, first eager, size hints, box set by the grid), `data-frame` the one branch on `presentation`, the raw edge as the tile's ground at Witching Hour, `--nd-photo-grade`. `HouseGallery`: mosaic, "Browse every photograph" (`aria-expanded`, only with more to browse), the `PhotoViewer` behind it, the viewer's placeholder for no photographs. `PageState.housePhotosOpen` and the `house_photos` event. The house notice becomes the Details_Box (256 px, scrolls, named, focusable) and the house panel's columns are `1.7fr 1fr` from 768 px. `witching-hour.css` deepens the mosaic's grade like the viewer's.
    - Tests: slot assignment for 0, 1, 3, 5, 7 and 10 (and a property test over any count); each template names exactly the areas assigned; tiles, names, alt, lazy and eager, press opens the dialog by pointer and keyboard, failure closes up, frame at both levels; the disclosure only with more to browse; the Details_Box is a named focusable region holding all the text and capped at 256 px; reducer event. E2E in `e2e/property.spec.ts` at both levels: presence and count, no layout shift while images load, keyboard access to tiles and to the text box (it scrolls), 1 to 10 photographs with no empty tile, the viewer behind the disclosure, phone and wide layouts, reduced motion, axe.
    - _Requirements: R05.1.3, R05.2.1, R05.2.8, R05.10.1, R05.10.2, R05.2.10_
  - [x] 3.5b (amended 2026-11-22, hotel overview) The rooms beside the photographs, the wait in their place, the peek-through mosaic and the three looks
    - `room-list.tsx`, `rooms-wait.tsx`, `peek-geometry.ts`, `look.ts`, `wall-marks.tsx`, `overview.css`; the door keeps the House_Tab on arrival and renders the tabbed door with the house plate while the first offers load; the plate row keeps its height; the gallery lists the looks.
    - Tests: unit tests for each new module and the page (the wait then the rooms on the same overview, open a room or take a rate from the overview, the look from the query); E2E for the wait-to-rooms transition with nothing moved at both levels, each look at both levels with axe, phone order, and the session-kept look.
    - Amended 2026-11-22 (owner pick): the owner picked the claw-marked door. `look.ts` and its tests, the papered wall and the night register (styles, scenery, openings, waits, the tally), the `?look=` switch and its session memory in the door and the hall, and the gallery's "Hotel page looks" section were removed; the door's styles are unconditional. The tests now cover the door at both levels with axe, the peek-through openings, the rooms wait and phone order.
  - [x] 3.5c (amended 2026-11-22, owner) The photographs first on a phone, and the first four rooms on the overview
    - House panel DOM and narrow grid: photographs, rooms, text; the phone mosaic compact (large tile 16:9, the rest three to a row). `RoomList`: `ROOMS_ON_OVERVIEW = 4`, "More behind this door View more rooms (<n> more)" / "Fold the rest away Show fewer rooms" with `aria-expanded` and `aria-controls`, focus to the first room shown or kept on the control, `keepShown` from the page (the Key in hand, else the open plate) opens the list when that room lies past the first four.
    - Tests: unit tests for the cap, no control at four rooms or fewer, show and fold with focus, a rate taken from a shown room, start open and open later for a room past the first four, and the page's DOM order and a Key taken on a sixth room's plate; E2E for the phone mosaic (5, 6 and 7 photographs), phone order with the first photograph inside the first 375 x 812 viewport, the control by keyboard at wide and phone widths with axe, and a Key taken past the first four (rooms served by route interception, no fixture change).
    - _Requirements: R05.2.10, R05.2.11_
    - _Requirements: R05.2.11, R05.3.9, R05.3.12_
  - [x] 3.6 Write `walk-timing.ts`, `walk-in.tsx` and `walk.css`
    - `readDurationMs(name)` from computed style, `WALK_IN_MAX_MS = 1600`, the mount rule (PUSH, a valid `HotelNavState`, unseen location key, `motion === "full"`). Turn then push with the Web Animations API, side from `doorSideOf(doorIndex)`, cap timer, `onDone` focuses the `h1`. `WalkOut` (push reversed) then `navigate(-1)`. Overlay `aria-hidden`; page `inert` while walking. Transforms and opacity only.
    - Tests with fake timers and a stubbed `animate`: cut when motion is reduced, cut on POP and on reload, total time never above 1.6 s, focus on `h1` after, page inert during.
    - _Requirements: R05.9.1, R05.9.2, R05.9.3, R05.9.4, R05.9.5_
  - [x] 3.7 Write `check-rates-form.tsx`
    - Date Picker range, rooms 1 to 4, adults per room, child ages, built from the wrappers with the R04.2 and R04.3 limits; `validateSearchRequest` with the guest's local date; disabled submit with the reason as text; `onClick` returns the Promise. Prefill from `initial`.
    - Tests: limits, messages name the field, submit disabled until valid, Promise returned.
    - _Requirements: R05.3.6, R05.8.1, R05.8.2_
  - [x] 3.8 Lane C checkpoint
    - `npm run typecheck`, `npm test`, `npm run lint:tokens`.

- [x] 4. Lane D: data and page state
  - [x] 4.1 Write `src/features/property/page-state.ts`
    - `pageReducer` and `initialPageState` per `design.md`. A select of an id outside `selectableIds` is ignored; `offers_loaded` sets the tab only when the guest has not chosen one and drops a selection that is no longer selectable; nothing in the state depends on the presentation flag.
    - _Requirements: R05.3.12, R05.4.2, R05.6.4, R05.7.2, R05.10.2_
  - [x] 4.2 Write property tests for page state
    - **Property 16: Dial changes never touch page state (P05.16)**
    - **Property 10 (state): no selection is ever made by the system (P05.10)**
    - In `src/features/property/page-state.test.ts`. Random event sequences; assert the system events (`offers_loaded`, `notice`) never set `selectedOfferId`, and that replaying the same guest events gives the same state.
    - **Validates: Requirements R05.3.12, R05.10.2**
  - [x] 4.3 Write `src/features/property/preload.ts`
    - `preloadProperty` starts content, image page 1 and (with `searchId` and `currency`) rooms through `PropertyApi`; `claimPreloaded` returns each promise once; unclaimed entries are dropped after 10 s (injected clock and timer). No completed offers response is ever kept after its claim.
    - Tests: one request per kind, one claim, expiry of unclaimed entries.
    - _Requirements: R05.1.1, R05.9.1_
  - [x] 4.4 Write `src/features/property/use-property-data.ts`
    - Content (claim or fetch; statuses loading, ready, not_found, failed, limited; `retry`), image pages (append, `hasMore`, `loadNext` once at a time, `markFailed`).
    - Tests: parallel start, not_found, retry repeats only content, image append order, failed ids filtered.
    - _Requirements: R05.1.1, R05.1.5, R05.1.6, R05.2.3, R05.2.4, R05.7.3_
  - [x] 4.5 Write `src/features/property/use-offers.ts`
    - States of `design.md` "Offers state". One rooms request per load (claim or fetch). `derive`, `isExpired` and `msUntilExpiry` are injected (bound to lane A in the closing task). One expiry timer per load. 410 sets `expired`. `reload()` for `offer_unavailable` and Try again. `searchAgain()` calls the injected `runSearch`, then loads rooms with the new `searchId` and calls `onContext` (the page replaces the `HotelNavState` when there is one, else keeps the `searchId` in memory; never in the URL). Live region text "Checking the rooms" while loading or searching.
    - Tests with stubs: request count, expiry timer at the lifetime with an injected clock, 410, reload once, search again success, not_found to empty, unsearchable, rate limited.
    - _Requirements: R05.1.1, R05.3.6, R05.3.9, R05.6.4, R05.7.1, R05.7.2, R05.7.3, R05.7.4, R05.7.5, R05.8.2_
  - [x] 4.6 Write `src/features/property/property-search.ts`
    - `runPropertySearch` with `SEARCH_STRATEGY` per `design.md` "Reconciliation": `property-id` and `destination` (location plus `filter.name`; without a location, a places lookup whose name equals the hotel name, accents and case ignored). Poll while `progress < 1`, stop at the first page containing the property, give up after 45 s with `not_found`, abort on the signal.
    - Tests with a stub `SearchPort` and clock: found on a later page, completed without the property, no matching place gives `unsearchable`, abort, timeout.
    - _Requirements: R05.7.3, R05.7.4, R05.8.2_
  - [x] 4.7 Write `src/features/property/reserve.ts`
    - `reserve(view, ctx, propertyId, port)` builds `CreateStayInput` from the context (`checkIn`, `checkOut`, `rooms`, `currency`) and maps `ApiClientError` codes to `ReserveOutcome` (`offer_unavailable` to taken, `search_expired` to expired, `rate_limited` with `retryAfter`, `too_many_stays` to `too_many` with `retryAfter`, else failed). It refuses a view that is not selectable without calling the port.
    - Tests: exact input passed (including the `searchId` byte for byte and `currency` always present), every outcome.
    - _Requirements: R05.6.2, R05.6.3, R05.6.4, R05.6.5, Requirement 6.10_
  - [x] 4.8 Lane D checkpoint
    - `npm run typecheck`, `npm test`.

- [ ] 5. Closing integration (after lanes A to D merge; sequential)
  - [x] 5.1 Assemble `src/features/property/index.tsx` and `door.css`
    - Replace the placeholder. Read the route id, `readSearchContext`, `readHotelNavState` (from `src/lib/handoff/`), `prefillOf` for Check rates; run `usePropertyData`, `useOffers` (bind `derive` to `toOfferView` and `groupOffers`, and the expiry functions with `SEARCH_LIFETIME_MS`), `pageReducer`. Compose `PropertyHeader`, notices, `RoomTabs` (house panel with `PhotoViewer` and `HousePanel`; room panels with `PhotoViewer` when the group has images, `RoomRates` with `CurseClause` and `ClosetBreakdown` as `terms`, `ReserveBar`), `DoorScenery`, `WalkIn`, `PhotoDialog`, `CheckRatesForm` for no context and for "Change dates". Use `useRouteAnnouncer` with the hotel name, and focus the `h1` after the walk. Page grid, ground and breakpoints in `door.css` per the token table.
    - Reserve flow: `reserve(...)`, then navigate to `/ledger/:stayId`, or apply the outcome (notice and reload, expiry, countdown, three-holds notice, failure).
    - Back flow: Walk_Out and `navigate(-1)` when `readHotelNavState` is valid, else `resultsHref(state)` from `src/lib/handoff/` when the query decodes, or `/`.
    - _Requirements: R05.1.1, R05.1.2, R05.1.5, R05.1.6, R05.3.5, R05.3.6, R05.3.7, R05.3.12, R05.4.1, R05.6.2, R05.6.3, R05.6.4, R05.6.5, R05.7.2, R05.7.3, R05.8.1, R05.9.2, R05.9.3_
  - [x] 5.2 Wire the preload and the ports
    - Create `src/app/door-preload.ts`: subscribe with `onDoorOpened` from `src/lib/handoff/door-signal.ts` and call `preloadProperty` with the signal's `propertyId`, `searchId` and `currency`. Import it once from `src/main.tsx`.
    - Bind `SearchPort` to the front-desk-search client in `src/lib/api/` and `CreateStay` to `createStay` from `src/lib/api/stays.ts` (06 lane 0). If either is missing, stop and ask the coordinator.
    - _Requirements: R05.6.2, R05.9.1_
  - [x] 5.3 Integration tests for the page
    - In `src/features/property/index.test.tsx` with stub ports: parallel requests, sections render on arrival, initial tab, no initial selection, select then closet and curse clause, reserve success navigates, taken reloads once, expiry by clock disables everything, Lights On and dial change keep state (P05.16 at page level), content failure with offers, not found, no context shows the form.
    - _Requirements: R05.1.1, R05.1.5, R05.3.12, R05.6.3, R05.6.4, R05.7.1, R05.8.1, R05.10.1, R05.10.2_
  - [x] 5.4 End-to-end tests
    - `e2e/property.spec.ts` per `design.md` "End-to-end": main path at each level, axe at each level, reduced motion, keyboard only, raked totals have equal text twins, unhappy paths with `page.route` (mixed offers, empty, 410, 429, `offer_unavailable`, 404, no context). Do not edit `worker/partner/fixtures.ts`.
    - _Requirements: R05.1.1, R05.2.4, R05.3.2, R05.3.4, R05.3.6, R05.3.7, R05.6.1, R05.6.4, R05.7.2, R05.9.1, R05.9.2, R05.9.5, R05.10.1, Non-functional 1 to 8_
  - [ ] 5.5 Manual checks
    - Screen reader pass (NVDA and VoiceOver): disabled keys reachable in browse mode with their reason; the closet and curse clause read in order; walk-in announces nothing. WCAG 2.5.3 check for "Take this key" and "Back to the hall" (OQ5). Contrast of plate text and fob text from the real token values. Record results for the coordinator.
    - _Requirements: R05.3.4, R05.6.1, R05.9.3, Non-functional 4_
    - Status 2026-11-21: not done. The NVDA and VoiceOver pass and the contrast check from real token values are still open. The WCAG 2.5.3 part is settled by the coordinator decision (accessible name = visible costume words plus the plain meaning, see `design.md` "Implementation notes (2026-11-21)"), but no speech-input check was run.
  - [ ] 5.6 Close out
    - `npm run typecheck`, `npm test`, `npm run lint`, `npm run build`, `npm run test:e2e`. Scan the diff for key-shaped strings, private hostnames and real personal data. Hand the open questions OQ1 to OQ7 and the manual check results to the coordinator for `docs/kiro-log.md` and `.kiro/steering/status.md`.
    - Status 2026-11-21: partly done. The checks ran green at the closing merge.
    - [x] Secret scan: a scan of all added lines on `main` found no key-shaped strings, private hostnames or real personal data, apart from a local Windows user path in the history of `.kiro/settings/permissions.yaml` (commits 67f6f63 and 5e4a5a5; the current file is clean, history not rewritten).
    - [ ] Hand-over of OQ1 to OQ7 and the 5.5 results to the coordinator (5.5 is not done; OQ1 and OQ2 are in `.kiro/steering/status.md`, all seven in `design.md` "Open for owner").

## Parallel work lanes

Lane 0 lands first and alone. Lanes A, B, C and D then run at the same time, each in its own git worktree, by separate agents. They compile against lane 0 only: lanes B, C and D build test data by hand from the lane 0 types and never import lane A code; the closing integration binds the real functions. No file is owned by two lanes. The closing integration runs after all four lanes merge.

### Lane 0: shared contracts

Tasks 0.1 to 0.5. Owned files:

- `shared/offer-terms.ts`
- `shared/money.ts`, `shared/money.test.ts`
- `worker/partner/money-agreement.test.ts`
- `src/features/property/types.ts`
- `src/features/property/copy.ts`
- `src/lib/api/property.ts`, `src/lib/api/property.test.ts`

### Lane A: pure offer logic

Tasks 1.1 to 1.15. Owned files:

- `shared/partner-time.ts`, `shared/partner-time.test.ts`
- `shared/cancellation-timeline.ts`, `shared/cancellation-timeline.test.ts`
- `shared/price-breakdown.ts`, `shared/price-breakdown.test.ts`
- `src/features/property/offer-view.ts`, `offer-view.test.ts`
- `src/features/property/room-groups.ts`, `room-groups.test.ts`
- `src/features/property/offer-expiry.ts`, `offer-expiry.test.ts`
- `src/features/property/search-context.ts`, `search-context.test.ts`

### Lane B: the rates side of the door

Tasks 2.1 to 2.10. Owned files:

- `src/components/closet-breakdown.tsx`, `closet-breakdown.test.tsx`
- `src/components/curse-clause.tsx`, `curse-clause.test.tsx`
- `src/components/offer-terms.css`
- `src/features/property/rate-option.tsx`, `rate-option.test.tsx`
- `src/features/property/door-scenery.tsx`, `door-scenery.test.tsx`
- `src/features/property/room-rates.tsx`, `room-rates.test.tsx`
- `src/features/property/room-tabs.tsx`, `room-tabs.test.tsx`
- `src/features/property/reserve-bar.tsx`, `reserve-bar.test.tsx`
- `src/features/property/rates.css`, `src/features/property/room-plates.css`

### Lane C: the house, the photographs and walking

Tasks 3.1 to 3.8. Owned files:

- `src/features/property/property-header.tsx`, `property-header.test.tsx`
- `src/features/property/description-sections.tsx`, `description-sections.test.tsx`
- `src/features/property/house-panel.tsx`, `house-panel.test.tsx`
- `src/features/property/gash-geometry.ts`
- `src/features/property/photo-gashes.tsx`
- `src/features/property/photo-viewer.tsx`, `photo-viewer.test.tsx`
- `src/features/property/photo-dialog.tsx`, `photo-dialog.test.tsx`
- `src/features/property/walk-timing.ts`, `walk-timing.test.ts`
- `src/features/property/walk-in.tsx`, `walk-in.test.tsx`
- `src/features/property/check-rates-form.tsx`, `check-rates-form.test.tsx`
- `src/features/property/house.css`, `photos.css`, `walk.css`

### Lane D: data and page state

Tasks 4.1 to 4.8. Owned files:

- `src/features/property/page-state.ts`, `page-state.test.ts`
- `src/features/property/preload.ts`, `preload.test.ts`
- `src/features/property/use-property-data.ts`, `use-property-data.test.ts`
- `src/features/property/use-offers.ts`, `use-offers.test.ts`
- `src/features/property/property-search.ts`, `property-search.test.ts`
- `src/features/property/reserve.ts`, `reserve.test.ts`

### Closing integration (not a lane; after A to D)

Tasks 5.1 to 5.6. Owned files:

- `src/features/property/index.tsx` (replaces the placeholder), `index.test.tsx`
- `src/features/property/door.css`
- `src/app/door-preload.ts`
- `src/main.tsx` (one import line)
- `e2e/property.spec.ts`

Files this spec never edits: `src/theme/tokens.css`, `tokens.ts`, `fonts.css`, `fonts/`; `src/app/routes.tsx` (the route exists); `worker/partner/fixtures.ts` and `fixtures/partner/*`; `src/lib/api/stays.ts` and everything under `src/features/ledger/`, `src/features/payment/` (brief 06); everything under `src/features/search/` and `src/lib/handoff/`, `src/lib/api/sse.ts`, `src/lib/api/search.ts`, `src/lib/api/places.ts` and `shared/search-lifetime.ts` (front-desk-search); `docs/kiro-log.md` and `.kiro/steering/status.md` (the coordinator).

## Interfaces with other specs

### What 05 expects from 04 (front-desk-search)

Decided by the coordinator 2026-11-20. 05 reads 04 only through `src/lib/handoff/` and `shared/`.

- Route and query: `/hotel/:id?<exact /results query>`, built by `hotelHref(propertyId, state)`: `loc`, `lt`, `ln`, `in`, `out`, `rooms` always and `sort`, `stars`, `pmax`, `name`, `cur` when set (R04.4.2, R04.4.3). 05 decodes it with `decodeSearch(params, todayIso)`. There is no `sid` or `st` parameter.
- Navigation state `HotelNavState { v: 1, searchId, searchStartedAt, hotelName, doorIndex }`, read with `readHotelNavState(location.state)` from `src/lib/handoff/hotel-nav-state.ts`, pushed with `navigate(..., { state })` so the walk-in runs and "Back to the hall" can go back one entry. The `searchId` is exactly as received and never appears in a URL. When the state is missing (new tab, shared link, direct load), 05 falls back to its own Check rates form search, prefilled from the decoded query.
- `resultsHref(state)` for every link back to results.
- `SEARCH_LIFETIME_MS` exported from `shared/search-lifetime.ts`. 05 imports it and defines none.
- `onDoorOpened(listener)` and `doorSideOf(index)` from `src/lib/handoff/door-signal.ts`, emitted before navigation starts (R04.12.2). `DoorOpened` is `{ propertyId, searchId, hotelName, doorIndex, currency }`; `currency` is also in the query as `cur` (absent means `DEFAULT_CURRENCY`).
- A search client in `src/lib/api/` that can run one `POST /api/search` page (and `GET /api/places`) with an `AbortSignal`, for `SearchPort`. 05 does not write its own.
- The return: going back one history entry restores the held run at the same door with focus on its control (R04.12.4); a cut, not a walk (R04.12.7).
- No `property_id` path in 04. 05's `runPropertySearch` stopgap stands (OQ1, owner decision).
- Optional: if 04 promotes its dates and guests fields out of `src/features/search/`, 05 switches `check-rates-form.tsx` to them (OQ6).

### What 05 hands to 06 (guest ledger and payment page)

- Choosing a key and pressing "Take this key" calls `createStay(input)` from `src/lib/api/stays.ts` (owned by 06, lane 0), where `input` is `CreateStayInput`, the same shape as 06's `CreateStayRequest` (`POST /api/stays`): `{ propertyId, searchId, offerId, search: { checkIn, checkOut, rooms: { adults, children[] }[], currency } }`, `currency` always present. `searchId` is the `HotelNavState.searchId` (or the page's own search result) byte for byte. The function returns a Promise of a `StayView` (it has `stayId`) and throws `ApiClientError` with `offer_unavailable` (409), `search_expired` (410), `invalid_request` (400), `too_many_stays` (429, `retryAfter`), `rate_limited` (429, `retryAfter`) or another code; 05 shows each (Requirement 6, criteria 4 to 7 and 10).
- On success 05 navigates to `/ledger/:stayId` with no navigation state.
- `ClosetBreakdown` (`src/components/closet-breakdown.tsx`) with props `{ breakdown: PriceBreakdown; open: boolean; onOpenChange(open): void; id?: string }`, and `CurseClause` (`src/components/curse-clause.tsx`) with `{ steps: TimelineStep[]; headingLevel?: 2 | 3 }`, for the payment page (R06.8.1). `PriceBreakdown` carries `dueAtHotelUnavailable` for 06's "due-at-hotel lines unavailable" case (Requirement 4.12).
- The pure builders for those props: `breakDown(offer, property, nights)` in `shared/price-breakdown.ts` and `toTimeline(offer)` in `shared/cancellation-timeline.ts`, plus `formatMoney` in `shared/money.ts` and `formatPartnerTime` in `shared/partner-time.ts`. The Worker may use them for R06.2.1 checks.
- Ownership: `shared/money.ts`, `shared/offer-terms.ts`, `shared/price-breakdown.ts`, `shared/cancellation-timeline.ts`, `shared/partner-time.ts`, `src/components/closet-breakdown.tsx`, `src/components/curse-clause.tsx` and `src/components/offer-terms.css` belong to 05; 06 only imports them.
- For 06's "Search again", "choose another room" and "Start again with this hotel" (R06.7.5, R06.8.7, R06.9.1): 06 links to `hotelHref(propertyId, { checkIn, checkOut, rooms, currency })` from `src/lib/handoff/` with no navigation state. 05 then shows the Check rates form prefilled from those keys.
