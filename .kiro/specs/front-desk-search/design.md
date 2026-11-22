# Design Document

## Overview

Front desk search builds the first two scenes of the stay: the search door at `/` and the hall at `/results`. It is a SPA feature in `src/features/search/` plus three small cross-feature modules in `src/lib/handoff/`, two API modules in `src/lib/api/`, one shared constant in `shared/`, one new themed wrapper (`Checkbox`) and one scenery primitive (`ClawMarks`) in `src/components/`. It adds no backend route: it consumes `GET /api/places`, `POST /api/search` and `POST /api/search/stream` exactly as the partner-proxy spec ships them.

The design has three layers:

1. Pure modules that carry every rule worth testing: the URL codec (`search-url.ts`), the form draft (`form-draft.ts`), the search run reducer (`search-run.ts`), the lamp count (`lamps.ts`), the door maths (`doors.ts`), the scenery plan (`scenery-plan.ts`), the held run store (`held-run.ts`), the hotel text formatters (`hotel-text.ts`) and the SSE parser (`src/lib/api/sse.ts`). Each has fast-check properties.
2. Hooks that own effects with an injected clock, timers and API: `use-places.ts` (debounced lookup), `use-hotel-search.ts` (stream, polling fallback, 45 s limit, abort, rate-limit retry, paging, hold and restore) and `use-open-door.ts` (the one open function).
3. Components. `ResultsPage` owns the run, the current door and the presentation choice. `HotelList` (UI SDK Listbox) is the operable view at every fright level. `Hall` is a CSS 3D picture of the same state, `aria-hidden`, with three Buttons. `SearchDoor` is the form, shown at `/` and in place on `/results`.

The approved mock `docs/design/residential-floor-mockup.html` (round 9) is reproduced scene for scene; the owner's instruction is that the front end matches it. Every raw value in the mock is mapped to a token below, except the 3D geometry, which lives only in `hall-geometry.ts`. Mock elements are adapted, not dropped, unless a hard rule of `00-plan.md` or a brief forbids them (papered-over and boarded doors, "N left", the rating and breakfast filters, browser-side filtering); each difference is listed under "Deviations from the mock".

### Key design decisions

| Decision | Rationale |
|---|---|
| Files use kebab-case (`hall-geometry.ts`, `search-door.tsx`); symbols keep the brief's names (`SearchDoor`, `litLamps`, `hallGeometry` constants) | `structure.md` requires kebab-case. The brief lists `hallGeometry.ts`, `doorSignal.ts`, `heldRun.ts`, `searchParams.ts`, `useHotelSearch.ts`; the steering rule wins, as in the partner-proxy spec. |
| The URL codec, the door signal and the navigation state for `/hotel/:id` live in `src/lib/handoff/`, not in `src/features/search/` | `structure.md`: features never import from each other. Brief 05 must read all three. `src/lib/` is outside every feature. Deviation from brief 04, which puts the door signal and the URL encoding in `features/search` (coordinator 2026-11-20). |
| `SEARCH_LIFETIME_MS` lives in `shared/search-lifetime.ts` | Requirement intro. One constant for R04.12.6 and R05.7.1. |
| `HotelList` is a UI SDK `Listbox` with `activation="manual"` | Checked in the installed docs (`node_modules/@ui-sdk/react/docs/components/listbox.md`): with `activation="manual"` "keys only move focus, and Space, Enter or a press selects". `data-highlighted` and `data-selected` are separate. Activation arrives as `onValueChange(value, { reason: "item-press" })`; the highlight as `onHighlight(value, details)`; a `createListboxController()` drives the highlight from the hall. The Buttons fallback of R04.7.4 is not needed. |
| The hall is `aria-hidden` and has no focusable descendants; its three Buttons sit outside the scene in a bar | R04.11.5 and R04.7.8: the list and the Buttons are the keyboard and screen reader path. The scene root has `tabIndex={-1}` only so a click can give it focus for Arrow Up and Arrow Down (R04.11.7). |
| `ResultsPage` is the only component that reads the presentation flag to choose hall or list | R04.13.4. It passes `presentation: "hall" | "list"` down. Motion differences come from the motion tokens (`--nd-dur-walk`, `--nd-motion-travel`, `--nd-ambient-state`) and from `profileOf()` in `src/theme/fright.ts`, never from a level check. |
| Raked echoes go through one local component, `SearchEcho`, which renders nothing at Lights On and nothing when the text cannot be drawn | `RakedText` already falls back to typeset text at Lights On and beyond 12 characters. On the door that fallback would show the value twice, so the echo slot stays empty instead (R04.1.8, R04.1.9, R04.13.1). The one raked word that is not a value, "COME IN", is Scenery in `DoorScenery` under the same Lights On rule. |
| Filters and sort are sent with the request; nothing is filtered or sorted in the browser | R04.8.5. List order is arrival order, which is the partner's order for the current sort (P04.4). |
| The Knock Promise is a small in-memory outcome bus keyed by the search key | The Knock Button at `/` unmounts when the route changes, but its `onClick` Promise must settle on the first frame, an empty result or an error (R04.4.6). `search-outcome.ts` resolves it from the engine on `/results`. It always resolves, never rejects, so the SDK Button never enters its `error` state. |
| Every costume Button and costume label carries its plain meaning as small visible text, as the mock does on the search door | Resolves the WCAG 2.5.3 open item for the door (visible "Knock / Search hotels"). The hall bar follows the mock (no small line) and switches on the same small line through one prop if the 2.5.3 check fails (see Open questions). Amended 2026-11-21: every costume control's accessible name is the visible costume words, a comma, then the plain meaning ("Knock, search hotels", "Where, Destination", "Walk on, next hotel"), because axe reported `label-content-name-mismatch` (serious); owner-review item. |
| Geometry numbers reach CSS only as custom properties set inline from `hall-geometry.ts` | R04.11.15. `hall.css` contains tokens and `var(--hall-*)` references only. |

### UI SDK check (installed docs, 2026-11-20)

| Part | Finding used here |
|---|---|
| Listbox | `activation="manual"`, `onValueChange` with `details.reason`, `onHighlight`, `controller` (`highlight`, `focus`), `items` for unrendered options, `data-highlighted`, `data-selected`. |
| Combobox | Async: `items`, `filter={false}`, `query` / `onQueryChange`, `status` (`idle`, `loading`, `error`). `ComboboxGroup` + `ComboboxGroupLabel`, `ComboboxEmpty`, `ComboboxStatus`. Value is the item value or `null`. Escape closes the list first and keeps focus in the input. `data-open` on input, trigger and content. |
| Date Picker | `mode="range"`, two `DatePickerInput` (one `end`), ISO string values, range value `[start, end] | null` (null until both ends are valid), `min`, `max`, `minDays`, `maxDays` (both count both endpoints), `months`, `startName`, `endName`, invalid typed text keeps `data-invalid`. `CalendarDay` render state allows custom day content (stretch R04.S.2). |
| Number Input | `value: number | null` (empty is `null`), `min`, `max`, `step`, `required`, clamps and snaps on commit, parts `NumberInputGroup`, `NumberInputDecrement`, `NumberInputControl`, `NumberInputIncrement`. |
| Progress | `value` on `min`..`max` (default 0 to 100), name from `ProgressLabel` or `aria-label`, renders `role="progressbar"` with `aria-valuenow`. |
| Select | `value` / `onValueChange`, `items` for labels before first open. |
| Checkbox | `Checkbox`, `CheckboxIndicator`, `CheckboxGroup` (`value: T[]`, `onValueChange`). No wrapper exists in `src/components/` yet; this spec adds `src/components/checkbox.tsx` (lane 0). |
| Button | `onClick` may return a Promise; while pending the Button gets `data-pending`, `aria-busy`, `aria-disabled` and ignores presses. `focusableWhenDisabled` keeps a disabled Button in the tab order with `aria-disabled`. |

## Architecture

```mermaid
flowchart TB
  subgraph handoff["src/lib/handoff (contract, read by 05 and 06)"]
    URL["search-url.ts: encode, decode, searchKey"]
    SIG["door-signal.ts: DoorOpened, emit, subscribe"]
    NAV["hotel-nav-state.ts: HotelNavState"]
  end
  subgraph api["src/lib/api"]
    CLIENT["client.ts: apiFetch, apiFetchResponse"]
    SSE["sse.ts: frame parser"]
    SEARCHAPI["search.ts: streamSearch, fetchSearchPage"]
    PLACES["places.ts: fetchPlaces"]
  end
  subgraph search["src/features/search"]
    PAGE["index.tsx: SearchPage at /"]
    DOOR["SearchDoor + fields"]
    RESULTS["results-page.tsx: ResultsPage at /results"]
    ENGINE["use-hotel-search.ts"]
    RUN["search-run.ts + lamps.ts"]
    HELD["held-run.ts"]
    OPEN["use-open-door.ts"]
    LIST["HotelList (Listbox)"]
    HALL["Hall (CSS 3D, aria-hidden)"]
    PLATE["BrassPlate, SearchProgress, SearchNotices"]
  end
  PAGE --> DOOR
  DOOR -->|Knock: navigate| RESULTS
  RESULTS --> ENGINE --> RUN
  ENGINE --> SEARCHAPI --> SSE
  SEARCHAPI --> CLIENT
  DOOR --> PLACES --> CLIENT
  RESULTS --> LIST
  RESULTS --> HALL
  RESULTS --> PLATE
  RESULTS -->|in place| DOOR
  LIST -->|item-press| OPEN
  HALL -->|Open the door, click, tap| OPEN
  OPEN --> HELD
  OPEN --> SIG
  OPEN -->|navigate /hotel/:id + HotelNavState| P05["brief 05: /hotel/:id"]
  P05 -->|back| RESULTS
  RESULTS --> URL
  DOOR --> URL
```

### Scenes

```mermaid
flowchart LR
  D["Search door at /"] -->|Knock| H["Hall at /results"]
  H -->|brass plate| E["Search door, in place"]
  E -->|Knock, search unchanged; Escape| H
  E -->|Knock, search changed| H
  H -->|Open the door| R["Room door, brief 05"]
  R -->|Back to the hall, browser back| H
```

At Lights On the hall node is the flat list; every edge is the same.

### Search run

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> searching: valid URL state, no held run
  idle --> complete: held run restored
  idle --> stopped: held run restored, was still searching
  searching --> searching: results frame (append, lamps on, progress up)
  searching --> complete: done or progress 1, hotels > 0
  searching --> empty: done or progress 1, hotels = 0
  searching --> timed_out: 45 s without done
  searching --> error: error frame, failed request, Api_Error response
  searching --> stopped: guest opened a door
  error --> searching: rate-limit countdown elapsed, or Knock again
  timed_out --> searching: Knock again
  stopped --> searching: Knock again
  complete --> searching: sort, filter or search changed, then Knock in place
  empty --> searching: filter or search changed, then Knock in place
```

(amended 2026-11-22, owner ruling 2026-11-22: one button in place, same as the search door.) The door in place has one Button, Knock, as at `/`. Knock with the search unchanged walks back to the hall with no search, as Escape does; Knock with a changed search runs it. "Knock again" is now only the notices' action (R04.4.9).

### Opening a door and coming back

```mermaid
sequenceDiagram
  participant G as Guest
  participant H as Hall or HotelList
  participant O as useOpenDoor
  participant S as held-run
  participant B as door-signal
  participant R as Router
  participant P as /hotel/:id (brief 05)
  G->>H: Open the door / Enter on option / click / tap
  H->>O: open(index)
  O->>O: ignore if already opened (R04.12.3)
  O->>S: hold(searchKey, run, index) (and stop a running search: status stopped)
  O->>B: emitDoorOpened({propertyId, searchId, hotelName, doorIndex, currency})
  O->>R: navigate(/hotel/:id?<same query>, state: HotelNavState)
  R->>P: mount, walk-in owned by 05
  G->>P: Back to the hall / browser back
  P->>R: navigate(-1) or /results?<same query>
  R->>H: ResultsPage mounts, finds held run for searchKey
  H->>H: restore with a cut, focus the option of the held door
```

### Files

```
shared/search-lifetime.ts                  SEARCH_LIFETIME_MS (15 min)
src/lib/handoff/search-url.ts              SearchState, encodeSearch, decodeSearch, normalizeSearchState, searchKey
src/lib/handoff/door-signal.ts             DoorOpened, emitDoorOpened, onDoorOpened, doorSideOf
src/lib/handoff/hotel-nav-state.ts         HotelNavState, readHotelNavState, hotelHref, resultsHref
src/lib/api/client.ts                      + apiFetchResponse (raw Response with the same session retry)
src/lib/api/sse.ts                         createSseParser (bytes in, frames out)
src/lib/api/search.ts                      streamSearch, fetchSearchPage
src/lib/api/places.ts                      fetchPlaces
src/components/checkbox.tsx, checkbox.css  themed Checkbox, CheckboxIndicator, CheckboxGroup
src/components/claw-marks.tsx              ClawMarks: four claw gouges, scenery, built only on raked-drawing.tsx
src/components/listbox.tsx                 + re-exports createListboxController, ListboxController, ListHighlightDetails (added 2026-11-21)
shared/currency.ts                         + currencyExponent (added 2026-11-21; also used by worker/partner/normalize.ts)
src/features/search/
  types.ts                                 SearchRun, SearchStatus, Door, HeldRun, SearchOutcome, component props
  copy.ts                                  every guest-facing string, countText, foundText, sessionAnnouncements, stepper names
  hotel-text.ts                            formatTotal, optionLabel, signLines, statusLine, cancellationLine, echoDate
  search-outcome.ts                        expectOutcome(key, clock?, timeoutMs?), reportOutcome (Knock Promise); the clock is passed whole or not at all
  costume-label.tsx                        CostumeLabel: costume and plain lines inside one label element (added 2026-11-21)
  index.tsx                                SearchPage (route /)
  search-door.tsx, search-door.css         SearchDoor scene (page and in-place)
  search-form.tsx                          the form body shared by both modes
  destination-field.tsx, stay-dates-field.tsx, guests-field.tsx, sort-and-filters.tsx
  search-echo.tsx                          the one RakedText/Tally slot on the door
  door-scenery.tsx                         the two handprints and the raked "COME IN" on the search door
  form-draft.ts                            pure draft state, edits, party summary, validation, toState
  use-places.ts, use-today.ts, use-wide.ts
  search-request.ts                        toSearchRequest(state, page, perPage)
  lamps.ts                                 litLamps
  search-run.ts                            pure reducer over run events
  held-run.ts                              hold, take, expiry
  use-hotel-search.ts                      the engine hook
  use-open-door.ts                         the one open function
  use-live-region.ts                       the one polite live region
  results-page.tsx, results.css            ResultsPage (route /results)
  hotel-list.tsx, hotel-row.tsx            the Listbox and its options
  brass-plate.tsx, search-progress.tsx, search-notices.tsx
  hall.tsx, hall.css                       Hall scene
  hall-door.tsx, blade-sign.tsx, hall-controls.tsx, hall-scenery.tsx
  hall-geometry.ts                         the only home of the 3D numbers
  doors.ts                                 toDoors, nextDoor, previousDoor, visibleDoors
  scenery-plan.ts                          which scenery sits in which segment, figureDepth
```

`src/app/routes.tsx` is not changed: it already lazy-loads `../features/search` (the default export of `index.tsx`) for `/` and `../features/search/results-page` for `/results`. Both placeholders are replaced in place.

## Components and Interfaces

### Component 1: Handoff contract (`src/lib/handoff/`)

```ts
// search-url.ts
export type LocationType = "place_id" | "city_code" | "airport_code";   // from shared/schemas/place.ts
export type SortValue = (typeof SORT_VALUES)[number];                   // from shared/schemas/search.ts
export interface SearchState {
  location: { id: string; type: LocationType; name: string };
  checkIn: string; checkOut: string;                                    // ISO dates, local calendar dates
  rooms: { adults: number; children: number[] }[];
  sort?: Exclude<SortValue, "recommended">;                             // absent means Recommended
  filter?: { stars?: number[] };                                        // absent when no filter is set; priceMax and name dropped (amended 2026-11-21, owner UAT)
  currency?: SupportedCurrency;                                         // amended 2026-11-21 (was string)
}
export const SEARCH_PARAMS = ["loc", "lt", "ln", "in", "out", "rooms", "sort", "stars", "cur"] as const;  // pmax, name dropped (amended 2026-11-21, owner UAT)
export type SearchParam = (typeof SEARCH_PARAMS)[number];
export function normalizeSearchState(state: SearchState): SearchState;
export function encodeSearch(state: SearchState): URLSearchParams;      // canonical order, optional params only when set
export type DecodeResult =
  | { ok: true; state: SearchState }
  | { ok: false; invalid: SearchParam[]; partial: Partial<SearchState> };
export function decodeSearch(params: URLSearchParams, todayIso: string): DecodeResult;  // never throws
export function searchKey(state: SearchState): string;                  // encodeSearch(normalize(state)).toString()
```

Encoding rules:

- `loc` = location id, `lt` = location type, `ln` = display name (1 to 200 code points, `MAX_LOCATION_NAME`; amended 2026-11-21 from 120 because place names run up to 200).
- `in` and `out` = ISO dates. Validated with `validateSearchRequest` from `shared/search-request-rules.ts` against the guest's local today.
- `rooms` = per room the adult count, then `:` and the child ages joined by `,` when the room has children; rooms joined by `_` (`2_2:5,9`). Limits from `MAX_ROOMS`, `MAX_ADULTS`, `MAX_CHILDREN`, `MAX_CHILD_AGE`.
- `sort` only when not `recommended`. `stars` = sorted unique values from 3, 4, 5 joined by `,`. `cur` = a value of `SUPPORTED_CURRENCIES`.
- (amended 2026-11-21, owner UAT) `pmax` and `name` are no longer search parameters. `decodeSearch` treats them as unknown parameters and ignores them, so an older link that carries them still opens (without those filters, never as invalid), and `encodeSearch` never writes them, so the next URL the app writes drops them. Nothing in the SPA reads a hotel name filter from the URL: the 05 property-limited search builds its own request with `filter.name` from the hotel name.
- Canonical order is `SEARCH_PARAMS`. `normalizeSearchState` drops empty filters, sorts stars and drops `sort: "recommended"`, so `searchKey` is stable and a filter change is a new key.
- `decodeSearch` collects every invalid or missing required parameter into `invalid` and keeps every valid one in `partial`, for the redirect of R04.4.5.

```ts
// door-signal.ts
export interface DoorOpened {
  propertyId: string; searchId: string; hotelName: string; doorIndex: number;
  currency: SupportedCurrency;                                          // state.currency ?? DEFAULT_CURRENCY, so 05 can preload rooms
}
export function emitDoorOpened(signal: DoorOpened): void;               // synchronous, listeners called in order
export function onDoorOpened(listener: (signal: DoorOpened) => void): () => void;
export function doorSideOf(doorIndex: number): "left" | "right";        // even index is left (R04.11.1)

// hotel-nav-state.ts
export interface HotelNavState {
  v: 1;
  searchId: string;            // exactly as received from the stream or the page (session bound)
  searchStartedAt: number;     // epoch ms from the injected clock when the search started
  hotelName: string;
  doorIndex: number;           // 0-based, same as DoorOpened.doorIndex
}
export function readHotelNavState(value: unknown): HotelNavState | null;   // guard for location.state
export function hotelHref(propertyId: string, state: SearchState | Partial<SearchState>): string; // /hotel/:id?<encodeSearch(state)>
export function resultsHref(state: SearchState): string;                   // /results?<encodeSearch(state)>
```

`hotelHref` URL-encodes the property id and builds its query with `encodeSearchParts(state: Partial<SearchState>)`, an extra export of `search-url.ts` (added 2026-11-21) that `encodeSearch` also delegates to. For a partial state (06's links back to a hotel carry dates, rooms and currency but no location) it writes only the parameters present, in canonical order, with the same per-parameter encoders as `encodeSearch`; `/hotel/:id` then decodes it as `{ ok: false, partial }` and 05 shows its Check rates form prefilled. The `searchId` and start time never go in the URL (non-functional requirement 7); they travel in `history.state`, which survives a reload of the same tab and is absent when the link is shared.

### Component 2: API modules (`src/lib/api/`)

```ts
// client.ts (addition)
export function apiFetchResponse(path: string, init?: RequestInit): Promise<Response>;
// Same session retry as apiFetch (401 session_required -> ensureSession -> resend once).
// Throws ApiClientError when the response is not ok and carries an ApiError body.
// Throws StreamUnavailableError when the response is not ok and has no ApiError body.

// sse.ts
export interface SseParser { push(chunk: Uint8Array): StreamFrame[]; end(): StreamFrame[] }
export function createSseParser(): SseParser;
// One TextDecoder in stream mode, so a multi-byte character split across chunks decodes once.
// Boundaries: \r\n\r\n, \n\n, \r\r, including a \r at the end of one chunk and \n at the start of the next.
// Comment lines (leading ":") are ignored. data lines are joined with "\n", parsed as JSON and checked with
// StreamFrameSchema; a frame that fails is skipped and parsing continues (R04.6.1, Requirement 6.10, 6.11).

// search.ts
export class StreamUnavailableError extends Error {}
export interface StreamCallbacks { onFrame: (frame: StreamFrame) => void }
export function streamSearch(req: SearchRequest, cb: StreamCallbacks, signal: AbortSignal): Promise<"done" | "ended">;
export function fetchSearchPage(req: SearchRequest, signal: AbortSignal): Promise<SearchPage>;

// places.ts
export function fetchPlaces(q: string, signal: AbortSignal): Promise<Place[]>;   // GET /api/places?q=, unwraps { data: { places } }
```

`streamSearch` throws `StreamUnavailableError` for a network error, a response with no readable body or a non-ok response without an `ApiError` body, before the first frame. It throws `ApiClientError` for a non-ok response with an `ApiError` body (for example `rate_limited`). After the first frame, a broken connection resolves `"ended"` (no `done` seen) and the engine ends the run with a synthesized `partner_unavailable` Api_Error.

### Component 3: Search request (`search-request.ts`)

```ts
export const PAGE_SIZE = 20;
export function toSearchRequest(state: SearchState, page?: number, perPage?: number): SearchRequest;
```

Maps the state one to one. `filter` is present only when the state has at least one filter, and carries exactly those keys (P04.10); since the amendment of 2026-11-21 (owner UAT) that is `filter.stars` only. `SearchRequest.filter.priceMax` and `filter.name` stay in `shared/schemas/search.ts` and the Worker for the 05 property-limited search, which sets `filter.name` itself. `currency` only when `cur` is set. The stream request carries no `page` or `perPage`. Polling and "Show more hotels" requests carry `page` and `perPage: PAGE_SIZE`.

### Component 4: Search run reducer (`search-run.ts`, `lamps.ts`)

```ts
export type RunEvent =
  | { type: "start"; at: number }
  | { type: "meta"; searchId: string }
  | { type: "results"; hotels: HotelSummary[]; progress?: number }
  | { type: "page"; page: SearchPage }
  | { type: "done"; totalCount: number }
  | { type: "error"; error: ApiError }
  | { type: "timeout" }
  | { type: "stop" }
  | { type: "restore"; held: HeldRun };
export function initialRun(): SearchRun;
export function reduceRun(run: SearchRun, event: RunEvent): SearchRun;   // pure
export function litLamps(received: number, previous: number): number;   // lamps.ts
```

- Hotels are appended in arrival order. A hotel whose `id` is already present is dropped (P04.4).
- `progress` is a running maximum of the clamped streamed value. `done`, or a page with `progress` 1, sets it to 1.
- Completion: `complete` when the hotel count is above 0, `empty` otherwise.
- `hasMore`: from the page when a page arrived; on the stream path, `totalCount > hotels.length` after `done`.
- `lit` is stored on the run and updated with `litLamps(hotels.length, run.lit)` after each event. `litLamps` returns `min(received, max(previous, received))` clamped at 0; within one run `received` never falls, so the count never falls (P04.2) and never exceeds `received` (P04.7).
- Events after a terminal state (`complete`, `empty`, `error`, `timed_out`, `stopped`) are ignored, except `page` (Show more), which appends without changing the status.

### Component 5: Held runs (`held-run.ts`)

```ts
export interface HeldRun { key: string; run: SearchRun; currentDoor: number; shown: number }
export function holdRun(store: HeldStore, held: HeldRun): void;            // replaces any run under the same key
export function takeHeldRun(store: HeldStore, key: string, now: number):
  | { kind: "fresh"; held: HeldRun } | { kind: "expired" } | { kind: "none" };
export function createHeldStore(limit = 3): HeldStore;                     // in memory, module singleton in the app
```

Age is `now - run.startedAt`, compared with `SEARCH_LIFETIME_MS`. An expired entry is removed when taken. A page reload empties the store, which is the "none" case of Requirement 12.10.

### Component 6: The engine (`use-hotel-search.ts`)

```ts
export interface HotelSearchDeps {
  now: () => number; setTimer: (fn: () => void, ms: number) => unknown; clearTimer: (id: unknown) => void;
  streamSearch: typeof streamSearch; fetchSearchPage: typeof fetchSearchPage; held: HeldStore;
}
export interface HotelSearch {
  run: SearchRun;
  shown: number;                         // hotels shown in the list and the hall: multiples of PAGE_SIZE
  restored: "no" | "fresh" | "expired";  // how this mount began
  restoredDoor: number | null;           // held current door when restored is "fresh" (added 2026-11-21)
  moreError: boolean;                    // last Show more request failed (added 2026-11-21)
  restart(): Promise<SearchOutcome>;     // the notices' Knock again (Search again); also when nothing changed
  showMore(): Promise<void>;
  hold(currentDoor: number): void;       // called by useOpenDoor; stops a running search first
}
export function useHotelSearch(state: SearchState, deps?: Partial<HotelSearchDeps>): HotelSearch;
```

Behaviour:

- On mount and whenever `searchKey(state)` changes: try `takeHeldRun`. `fresh` dispatches `restore` (no request, R04.12.4). `expired` starts a search and sets `restored: "expired"` (R04.12.6). `none` starts a search. A sort or filter change, Knock with a changed search (at `/` or in place) and the notices' Knock again skip the held run and search afresh from page 1 (R04.8.3; noted 2026-11-21).
- Start: abort any previous run (one search in flight per page), dispatch `start`, arm the 45 s timer from `now()`, call `streamSearch`. Each frame dispatches an event. The first `results`, `done` or `error` calls `reportOutcome(key, ...)` for the Knock Promise.
- Fallback (R04.6.2 as amended): on `StreamUnavailableError` before the first frame, poll `fetchSearchPage(toSearchRequest(state, 1, PAGE_SIZE))`; the next poll starts `POLL_INTERVAL_MS` (2000 ms; amended 2026-11-21 from 1500 ms, which tripped `RL_SEARCH` 6 per 10 s) after the previous one started, while `progress < 1`. A failed poll ends the run with its Api_Error.
- Timeout: at 45 s without completion, abort and dispatch `timeout` (status `timed_out`, hotels kept).
- Rate limit: `rate_limited` with whole `retryAfter >= 1` sets the error; `SearchNotices` runs the countdown and calls `restart()` once at zero (`autoRetried` flag on the run). Otherwise the notice shows "Knock again".
- `invalid_request` returns a redirect instruction to `ResultsPage` (Requirement 9.6).
- `showMore()`: if `shown < run.hotels.length`, add `PAGE_SIZE` to `shown` with no request (hotels already streamed). Else if `run.hasMore`, fetch `page = floor(hotels.length / PAGE_SIZE) + 1` and dispatch `page`; de-duplication makes an overlapping page safe. A failure keeps the hotels and sets `moreError` (Requirement 7.9).
- Unmount, key change and `hold` abort the request, cancel the poll and the timers, and ignore anything that arrives after (R04.6.4).

### Component 7: The one open function (`use-open-door.ts`)

```ts
export function useOpenDoor(args: {
  state: SearchState; search: HotelSearch; hotels: HotelSummary[];
}): { open(index: number): void; opened: number | null };
```

`open(index)`: if `opened !== null` return (R04.12.3). If the run is still searching and no `searchId` has arrived yet, return without opening (amended 2026-11-21, R04.12.1); a hotel from a "Show more hotels" page carries that page's own `searchId` (`searchIdOf(hotelId)`). Otherwise, synchronously and in this order: set `opened`; `search.hold(index)` (stops a running search, status `stopped`, then holds); `emitDoorOpened({ propertyId, searchId, hotelName, doorIndex: index, currency: state.currency ?? DEFAULT_CURRENCY })`; `navigate(hotelHref(id, state), { state: HotelNavState })`. Nothing is awaited (R04.12.2). The list's item press, the "Open the door" Button, a click on the current door and the narrow tap target all call this function and nothing else (R04.12.1).

### Component 8: `ResultsPage` (`results-page.tsx`)

Owns: decoded state, the engine, `current: number | null`, `listFocused`, `doorShown: false | { focus: "heading" | "stay-dates" }`, `opened`, the live region. It is the one place that reads `useFrightView().presentation` to choose `presentation = presentation === "plain" ? "list" : "hall"` (R04.13.4).

DOM order (also the tab order):

```html
<section data-slot="results" data-presentation="hall|list">
  <h1 tabindex="-1">  CostumeHeading level 1: "The hall" / "Search results" (visually hidden in the hall)
  <BrassPlate />                      Button "Change search and filters"
  <SearchProgress visual="lamps|bar"/> exactly one role="progressbar"
  <SearchNotices />                    empty, errors, timed out, stopped, expired, ignored filters
  <HotelList presentation="assistive|visible" />
  <Hall /> only when presentation is "hall"
  <p role="status" aria-live="polite" class="sr-only" />  the one live region
  <SearchDoor mode="in-place" /> only while doorShown; the rest of the section is inert meanwhile
</section>
```

- Invalid URL: `decodeSearch` fails, so `navigate("/?" + encode(partial), { replace: true, state: { invalid } })` (R04.4.5).
- Current door: set to 0 when the first hotel arrives (R04.11.3), `null` while there are no hotels, unchanged when more arrive (R04.11.12), reset on restart (R04.11.13), set from the held run on restore.
- Two-way sync (R04.7.10): `HotelList.onHighlight(id)` sets `current`; a change of `current` from the hall calls `controller.highlight(id)`. Equal values are ignored, so there is no loop. `listFocused` comes from `focusin` and `focusout` on the list and is passed to the hall to draw the ring on the current door.
- Announcements through `useLiveRegion` (R04.5.6, R04.11.9, R04.10.5): "Searching for hotels" on start; "N hotels found" or "No hotels found" on completion; the error's plain meaning on failure (for `session_required` and `session_rejected`, the `sessionAnnouncements` line; added 2026-11-21); the status line when the guest changes the current door (not when the first result sets it); the count text when it changes while the door is shown. Each text is set once; repeating identical text clears the region for one frame first.
- Focus: the `h1` once per search start (R04.11.17) and on expiry (R04.12.6); on restore, `controller.highlight(id)` then `controller.focus()` (R04.12.4); the door heading when the door opens; the plate when the door closes (R04.10.4).
- Sound: `useSound().play("door-knock")` exactly once when the run reaches `complete` from `searching` (never on restore, never for `empty` or errors) (R04.5.3, P04.3).
- Dial change: nothing here depends on the level except `presentation`, so the run, `current`, the highlight, sort, filters and form values survive and no request is sent (R04.13.3).

### Component 9: `HotelList` and `HotelRow`

```ts
export interface HotelListProps {
  hotels: HotelSummary[];              // run.hotels.slice(0, shown)
  presentation: "visible" | "assistive";
  controller: ListboxController;
  arriving: boolean;                   // status is searching
  canShowMore: boolean; onShowMore(): Promise<void>; moreError: boolean;
  onHighlight(index: number): void; onActivate(index: number): void;
}
```

- `Listbox` named "Hotels" (`aria-label`), `activation="manual"`, `value={null}` kept controlled so selection never sticks; `onValueChange(v, d)` with `d.reason === "item-press"` calls `onActivate`; `onHighlight` calls `onHighlight`.
- Each `ListboxItem` has `value={hotel.id}` and `aria-label={optionLabel(hotel)}` (R04.7.2).
- `presentation="visible"` (Lights On): a row shows the thumbnail (`loading="lazy"`, `alt` = hotel name, `md` then `sm`, placeholder with empty `alt` on missing or failed image, R04.7.7), name (Bodoni, `--nd-text-4`), stars, "Rated 8.6 by 412 guests", the total as "USD 412 total for 3 nights" (`hotelCopy.totalFor`, so the visible text matches the option's accessible name for axe; amended 2026-11-21), and the cancellation line. Up to 4 skeleton rows (`aria-hidden`) while arriving.
- `presentation="assistive"` (Dusk, Witching Hour): the same Listbox with the `sr-only` utility on its wrapper, rows render text only (no image request), no skeletons. It stays in the accessibility tree (R04.7.8).
- "Show more hotels" is a Button after the list, returning `onShowMore()`'s Promise. The hall shows its own copy of the action (R04.11.12); both call the same function.

### Component 10: `BrassPlate`, `SearchProgress`, `SearchNotices`

- `BrassPlate`: `Button` with `aria-label="Change search and filters"` and `aria-describedby` pointing at the two visible lines. Line 1 (Newsreader `--nd-weight-semibold`): the summary "Brindle Bay, 10 Dec to 13 Dec, 2 adults, 1 room". Line 2 (`--nd-text-1`, underlined): `countText(...)` then "Change search and filters". The accessible name is contained in the visible text (WCAG 2.5.3). Pressing it opens the door in place.
- `SearchProgress`: one `Progress` with `aria-label="Search progress"`, `value={Math.round(progress * 100)}`. `visual="bar"` at Lights On shows `ProgressLabel` "Search progress", the track and the indicator. `visual="lamps"` wraps the same element in `sr-only`; the lamps are its picture.
- `SearchNotices`: a parchment notice (`--nd-parchment`, `--nd-ink`, `--nd-shadow-3`, `--nd-radius-1`, padding `--nd-space-3` `--nd-space-4`, the mock's `.d-notice`) with a `CostumeHeading` level 2 (costume line, plain line) and its actions. Content per state is in Error Handling. In the hall the notice sits centred over the dark end of the corridor, under the plate, above the bar (`--nd-z-raised`); at Lights On it sits above the list.

### Component 11: The search door (`search-door.tsx`, `search-form.tsx`, fields)

```ts
export type SearchDoorProps =
  | { mode: "page"; initial: Partial<SearchState>; invalid: SearchParam[] }
  | { mode: "in-place"; state: SearchState; countText: string; focus: "heading" | "stay-dates";
      onKnockAgain(next: SearchState): Promise<SearchOutcome>;   // Knock with a changed search
      onSortOrFilterChange(next: SearchState): void;
      onWalkTheHall(): void };                                   // Knock with the search unchanged, or Escape
```

DOM (both modes; the mock's `.s-board > .s-door`):

```html
<section data-slot="search-door" data-mode="page|in-place" aria-labelledby="door-h">
  <div data-part="door">
    <DoorScenery />                               two handprints and raked "COME IN", aria-hidden, absent at Lights On
    <h1|h2 id="door-h" tabindex="-1" data-part="plate" aria-label="Night Desk, Search hotels">Night Desk <small>Search hotels</small></h1|h2>
    <form data-part="form" noValidate>
      <div data-part="where">                     Destination
        <div data-part="word" aria-hidden="true"><SearchEcho text=... height=mark-4/></div>
        <CostumeLabel costume="Where" plain="Destination" helper="It rakes in what you type." />
        <Combobox .../> + inline error with "Try again"
      </div>
      <div data-part="grid">                      3 columns wide, 1 column narrow
        <StayDatesField />  (spans 2 columns)
        <GuestsField />     (tally cell; the room inputs follow as a full-width row)
      </div>
      <CostumeHeading level=3 costume="Only show the doors that" plain="Filters" />
      <div data-part="grid"> <SortAndFilters /> </div>
      <p data-part="count">8 hotels found with your filters</p>   in-place only, plain type
      <div data-part="go"> Knock </div>               one Button in both modes (owner ruling 2026-11-22)
      <ul data-part="reasons" id="knock-reasons">  why Knock is disabled, plain type
    </form>
  </div>
</section>
```

`CostumeLabel` renders the mock's `.s-lab`: a costume line (Bodoni `--nd-weight-bold`, `--nd-text-1`, `--nd-tracking-caps`, uppercase, `--nd-brass-bright`, `aria-hidden`) above a small plain line (Newsreader `--nd-text-1`, `--nd-bone-dim`) whose first words are the real `<label>` text (`FieldLabel` or `ComboboxLabel`), so the accessible name is exactly the plain label. Amended 2026-11-21 (owner review): both lines sit inside the real label element with a visually hidden comma, so the accessible name is costume then plain ("Where, Destination", "In the order, Sort by"), WCAG 2.5.3 label in name; built as `costume-label.tsx`.

| Field | Costume line | Plain label (accessible name) | Raked echo |
|---|---|---|---|
| Destination | Where | Destination (+ helper "It rakes in what you type.") | typed text in a `--nd-mark-4` box (`--nd-mark-3` below 768 px); glyphs `--nd-mark-3` wide, `--nd-mark-2` narrow, a long word scaled below the 40 px minimum (as built 2026-11-21, per mock) |
| Stay dates | Arriving, leaving | Stay dates | check-in and check-out day and month ("12 DEC"), `--nd-mark-1` each (as built 2026-11-21: `--nd-mark-2` overflows the mock's 68 px well); shown only once both dates are chosen |
| Guests (fieldset legend) | Guests | One mark each (legend text "Guests") | `Tally` of all guests, `--nd-mark-1` (as built 2026-11-21) |
| Stars (CheckboxGroup) | Have stars | Stars | none (typeset only, R04.8.9) |
| Sort by (Select) | In the order | Sort by | none |

(amended 2026-11-21, owner UAT) The "Maximum total price" row (costume "Cost under", raked value with the caption "USD, whole stay") and the "Hotel name contains" row (costume "Are called") are removed: the door no longer has those fields (R04.8.2, R04.8.9 withdrawn).

`DestinationField`: `Combobox` with `items` = `[{ type: "group", label: "Places", items }]` built from `fetchPlaces` (the response has no hotel rows, so the "Hotels" group is never rendered, Requirement 1.3), `filter={false}` (the Worker already narrows the response to destination types and one row per city, `worker/partner/place-filter.ts`, and keys its places cache on `PLACES_CACHE_VERSION` and live or fixture mode; amended 2026-11-22, autocomplete dedupe), `query` controlled by the draft text, `status` from `use-places`, `ComboboxEmpty` "No place by that name in our directory", `ComboboxStatus` for loading. Selecting stores `{ id, type: locationType, name }` and sets the text to the name; typing after a selection clears the location (Requirement 1.11). `use-places` waits 250 ms after the last keystroke with 3 or more characters, aborts the previous request, drops responses of aborted requests, and exposes `retry()` for "Try again".

`StayDatesField`: `DatePicker mode="range"` with `startName="checkin"`, `endName="checkout"`, `min = today`, `max = today + 365`, `minDays={2}` and `maxDays={31}` (the SDK counts both endpoints, so this is 1 to 30 nights; Requirement 2.2), `months={wide ? 2 : 1}` from `use-wide` (`matchMedia("(min-width: 48rem)")`), today from `use-today` (local date, rechecked every 60 s with the injected clock). Night count "3 nights" in plain type beside the inputs. `FieldError` states "Stay dates - choose a check-in from today to <date> and a stay of 1 to 30 nights." The two echoes sit in a row above the inputs, each `aria-hidden`.

Opening the calendar from the inputs (R04.2.8, amended 2026-11-21, owner UAT). The SDK has no open-on-focus option and `DatePickerContent` takes no `initialFocus`: any open the app requests through `open`/`onOpenChange` or the controller counts as an imperative open, and the popup then moves focus to the calendar's tab stop. So the field keeps the open state in the SDK and drives it with a `createDatePickerController()` controller, re-exported by `src/components/date-picker.tsx` together with `openDatePickerKeepingFocus(controller)`. That helper opens with the popup's own "leave focus alone" opener (the `by: "hover"` plan of `popups.md`, Focus: "Hover - Nowhere. Focus stays where it is."), so focus stays in the input and typing works; the workaround is commented in the wrapper. Rules in `StayDatesField`:

- Focus on, or a click on, either date input opens the calendar (if closed).
- A press on a date input while the calendar is open is not an outside press for this field: the close is cancelled in `onOpenChange` (reason `outside-press`, event target inside a date input), so the calendar does not flicker shut and open again.
- A close (Escape, a picked end date, a typed range) sets a one-shot flag that swallows the next focus of a date input, so focus that the popup returns to an input after closing never reopens it; any other focus inside the field, a blur of an input, or focus leaving the field clears the flag.
- Tab or Shift+Tab out of the field closes the calendar through the SDK's own `focus-out` rule. That rule also fires when focus moves to the other date input (it is outside the popup layer), so a `focus-out` or `outside-press` close whose event target is one of this field's inputs is cancelled. Tab from the trigger enters the calendar and keeps it open.
- A close for `focus-out`, `outside-press` or `window-blur` does not set the one-shot flag (focus went elsewhere and is never handed back to an input).
- A range finished by typing Check-out (`onValueChange` with reason `input-commit`, both ends set, event target the Check-out input) closes the calendar; a new Check-in committed beside an old Check-out (editing a search) keeps it open on the way to Check-out, as a picked end date does, so it does not stay over the rest of the door.
- The calendar is anchored to the whole picker (`DatePickerContent anchor`), not to the Check-in input, so on a narrow screen it opens below Check-out instead of covering it.
- Alt+Down Arrow in an input moves focus into the open calendar (`controller.focus()`); when it is closed the SDK's own Alt+Down opens it with focus in the grid, as before.

`GuestsField`: `Tally count={guests}` and the summary "2 adults, 1 child, 1 room" in plain type beside it (the mock's `#nd-g` cell). The room inputs follow as a full-width `FieldSet`: "Rooms" `NumberInput` 1 to 4, then per room a `FieldSet` legend "Room N" with "Adults in room N" (1 to 6), "Children in room N" (0 to 4) and one required "Age of child M in room N" (0 to 17, empty by default) per child. Steppers are the mock's brass studs: `NumberInputDecrement` and `NumberInputIncrement` 44 by 44 (`--nd-target-min`), `--nd-radius-pill`, `--nd-brass-plate`, `--nd-ink`, `--nd-text-6` glyph, `--nd-shadow-1`; the control centred between them.

`SortAndFilters` (amended 2026-11-21, owner UAT): "Stars" `CheckboxGroup` of three `Checkbox` cells (3, 4, 5) styled as the mock's segmented cells; "Sort by" `Select` with the five options of R04.8.1; "Clear filters" `Button` beside them while a Stars value is checked (or, in place, while the running search has one). In place, a sort or Stars change calls `onSortOrFilterChange` at once (R04.8.3). The "Maximum total price" `NumberInput` with its raked echo and caption, the "Hotel name contains" `Input`, their 400 ms quiet period, their Enter rule and their inline errors are removed (R04.8.2, R04.8.9 and criterion 8.12 withdrawn).

Actions:

- Page mode: `Button variant="primary"` with visible "Knock" and small "Search hotels", `aria-label="Knock, search hotels"` (amended 2026-11-21), `focusableWhenDisabled`, `aria-describedby="knock-reasons"` while disabled. `onClick` returns `expectOutcome(key)` and then calls `navigate(resultsHref(state))` (R04.4.1, R04.4.6).
- In place: the same one Knock as page mode (visible "Knock", small "Search hotels", `aria-label="Knock, search hotels"`, primary variant, half the row, disabled with its reasons the same way). Its `onClick` compares `searchKey(next)` with `searchKey(current)`: unchanged, it calls `onWalkTheHall()` and starts no search; changed, it calls `onKnockAgain(next)` and returns its Promise (R04.4.8, R04.10.4). (amended 2026-11-22, owner ruling 2026-11-22: one button in place, same as the search door. Before it, the door in place had "Knock again" (small "Search again", plain variant) beside "Walk the hall" (small "Show results", primary variant), and the variants swapped once the search was edited; the owner found two buttons confusing.)
- Escape on the door (in place): if the event was handled by a popup (`event.defaultPrevented`) or any `[data-open]` element is inside the door, do nothing; else `onWalkTheHall()` (Requirement 10.5, 10.6).
- Disabled reasons (plain type, one line each): "Choose a destination from the list.", "Choose check-in and check-out dates.", "Stay dates - <range rule>.", "Enter the age of child M in room N."

`SearchEcho` (the only place on the door that renders a value with `RakedText` or `Tally`; `DoorScenery` renders the one scenery word):

```ts
export function SearchEcho(props:
  | { kind: "text"; text: string; height: number; chosen?: boolean }
  | { kind: "tally"; count: number; height: number }): JSX.Element | null;
```

It returns `null` when `useFrightView().presentation === "plain"`, when `drawableText(text)` is `null` or empty, or when the count is below 1. Otherwise it renders the component inside a box whose block size is reserved by the parent (`min-block-size` = the mark token) so drawing causes no layout shift. The wrapper is `aria-hidden="true"`.

`index.tsx` (`SearchPage`): reads `decodeSearch` of its own query as `partial` prefill, reads `location.state.invalid` for the inline message "Some details were missing or not valid: Stay dates, Guests." (names, not parameter codes), calls `useRouteAnnouncer("Search hotels")`.

### Component 12: The hall (`hall.tsx` and parts)

```ts
export interface HallProps {
  hotels: HotelSummary[];          // the same slice as HotelList, same order
  lit: number;
  current: number | null;
  status: SearchStatus;
  statusLine: string;              // from statusLine() or "Searching for hotels"
  listFocused: boolean;
  opened: number | null;           // freezes input (R04.12.3)
  cut: boolean;                    // true for the render that restores a held run (R04.12.7)
  searchKey: string;               // resets scenery creep per search
  nights: number;                  // nights of the stay, for the wall tallies (Requirement 11.21); from nightsBetween in ResultsPage
  canShowMore: boolean; onShowMore(): Promise<void>;
  onWalkTo(index: number): void;
  onOpen(index: number): void;
}
```

DOM (the mock's `.lh` stage, generated by React instead of the mock script):

```html
<div data-slot="hall" style="--hall-*: ..." data-list-focus data-cut>
  <div data-part="view" aria-hidden="true" tabindex="-1">          perspective, horizon
    <div data-part="eye">                                          parallax tilt
      <div data-part="track" style="--current: N">                 the walk
        <div data-part="segment" style="--i: -1">                  the mouth: walls, floor, ceiling, no Lamp;
                                                                    the wall sconce (data-part="sconce", not a Lamp)
        <HallDoor index=i ... /> for each door in visibleDoors     walls (one with the hole), floor, ceiling,
                                                                    lamp, leaf (claw marks on doors 1 and 6),
                                                                    number plate, knob, blade sign
        <div data-part="segment" data-tail> x TAIL_SEGMENTS         after the last door, when it is in range
        <div data-part="fog" />  <HallScenery figure />
  <div data-part="vignette" aria-hidden="true" />
  <div data-part="dip" aria-hidden="true" />                       the dark fade used by the figure creep
  <Button data-part="tap" tabIndex={-1} aria-hidden="true">Open door N</Button>   below 768 px only
  <HallControls />                                                  the bar
</div>
```

`HallControls` (the mock's `.h-bar`): `<p data-part="status">` with the status line (plain text, not a live region; the page's live region announces it), then `Button` "Step back" (`aria-label="Step back, previous hotel"`), `Button variant="primary"` "Open the door" (`aria-label="Open the door, view this hotel"`), `Button` "Walk on" (`aria-label="Walk on, next hotel"`; names amended 2026-11-21), and "Show more hotels" when `canShowMore` and the current door is the last shown (R04.11.12). Disabled Buttons use `focusableWhenDisabled` and `aria-describedby` to a plain reason under the bar: "This is the first door.", "This is the last door.", "No doors yet." (R04.11.4, Requirement 11.5). `HallControls` takes `plainLines: boolean` (default false) to add the small plain line inside each Button if the 2.5.3 check fails.

Input handling in `Hall`:

- Click on the view (R04.11.5): `const el = target.closest("[data-door-index]")`. If `el` is the current door's leaf, `onOpen(current)`; if another door, `onWalkTo(index)`; otherwise `onWalkTo(nextDoor(...))` when there is one. Pointer targets are not focusable.
- Keys (R04.11.7): a `keydown` handler on the hall root, active while focus is on the view or one of the bar Buttons: Arrow Up walks on, Arrow Down steps back, `preventDefault` only when a move happens. The list keeps its own arrows (it is outside the hall root).
- `opened !== null` ignores all of the above (R04.12.3).
- Parallax (mock `pointermove` on non-touch pointers): sets `--hall-tilt-x` and `--hall-tilt-y` in the range -1 to 1 through `requestAnimationFrame`; CSS multiplies them by `TILT_Y_DEG`, `TILT_X_DEG` and `--nd-motion-travel`, so reduced motion and Lights On give no tilt without a level check.

`HallScenery` reads `useFrightView().scenery` once and sets `data-scenery` on its root; `"changing"` (Witching Hour) enables the figure creep, the pool's slow growth and the figure's two points of light (its eyes); (amended 2026-11-21, owner UAT) it also starts the figure `CREEP_HEAD_START` steps nearer, with the fog closed in behind it, and hangs the lamp that dies just before it. It renders nothing for `"none"` (the hall is not rendered at Lights On anyway).

## Data Models

```ts
// types.ts
export type SearchStatus = "idle" | "searching" | "complete" | "empty" | "timed_out" | "stopped" | "error";
export interface SearchRun {
  status: SearchStatus;
  searchId: string | null;       // exactly as received
  startedAt: number | null;      // injected clock
  progress: number;              // 0..1, never falls within a run
  hotels: HotelSummary[];        // arrival order, unique ids
  lit: number;                   // litLamps
  totalCount: number;
  hasMore: boolean;
  ignoredFilters: string[];
  error: ApiError | null;
  autoRetried: boolean;          // rate-limit automatic retry used
}
export interface Door { index: number; side: "left" | "right"; hotel: HotelSummary; lampLit: boolean }
export type SearchOutcome = { kind: "results" | "empty" | "error" | "timeout" };
```

```ts
// form-draft.ts
export interface RoomDraft { adults: number | null; children: number | null; ages: (number | null)[] }
export interface FormDraft {
  text: string; location: SearchState["location"] | null;
  range: [string, string] | null; rangeInvalid: boolean;
  rooms: RoomDraft[];
  sort: SortValue; stars: number[];                  // priceMax, priceInvalid and name dropped (amended 2026-11-21, owner UAT)
  currency?: string;
}
export function draftFrom(partial: Partial<SearchState>): FormDraft;
export function setRoomCount(d: FormDraft, n: number): FormDraft;          // keeps rooms below n unchanged
export function setChildren(d: FormDraft, room: number, n: number): FormDraft;  // keeps remaining ages
export function partySummary(rooms: RoomDraft[]): string;                  // "2 adults, 1 child, 1 room"
export function guestCount(rooms: RoomDraft[]): number;
export function nightsBetween(checkIn: string, checkOut: string): number;  // calendar days, UTC dates
export function toState(d: FormDraft, todayIso: string):
  | { ok: true; state: SearchState } | { ok: false; reasons: string[] };   // uses validateSearchRequest
```

### Geometry (`hall-geometry.ts`)

All values are the mock's, in CSS pixels unless stated. `hallStyle()` returns them as `--hall-*` custom properties for the hall root.

| Constant | Value | Mock source |
|---|---|---|
| `PERSPECTIVE` | 700 | `.h-view { perspective: 700px }` |
| `EYE_Z` | 700 | `.h-eye { transform: translateZ(700px) }` |
| `HORIZON_WIDE`, `HORIZON_MID`, `HORIZON_NARROW` | `"max(42%, 296px)"`, `"max(42%, 392px)"` (48rem to 75rem), `"max(38%, 284px)"` (as built 2026-11-21: pixel minimums keep the current blade sign inside the stage; narrow is lower than the mock's 255 px) | `--oy` |
| `HALL_BLOCK` | `"clamp(35rem, calc(100svh - 7rem), 50rem)"` | 800 px stage; narrow `clamp(560px, 100svh - 110px, 760px)` |
| `HALF_WIDTH` | `"clamp(100px, 25cqi, 300px)"` | `--hw` (hall root is an inline-size container) |
| `SIGN_WIDTH` | `"clamp(104px, 13cqi, 150px)"` | `--sw` |
| `SEGMENT_DEPTH` | 600 | `.h-seg translateZ(i * -600px)`, wall width |
| `STAND_BACK` | 300 | track `translate3d(0, 0, c * 600 - 300px)` |
| `WALL_TOP`, `WALL_HEIGHT` | -240, 540 | `.h-wall` |
| `FLOOR_Y` | 300 | `.h-floor translate3d(-hw, 300px, -600px) rotateX(90deg)` |
| `SKIRT` | 386, 390, 397 | wall skirting stops |
| `DOOR_X`, `DOOR_W`, `DOOR_TOP`, `DOOR_H` | 150, 300, 60, 480 | `.h-hole` clip path, `.h-leaf` |
| `FRAME_X`, `FRAME_Y`, `FRAME_W`, `FRAME_H`, `FRAME_EDGE` | 136, 46, 328, 494, 14 | `.h-frame` |
| `LEAF_Y`, `LEAF_Z` | -180, -450 | `.h-leaf` |
| `PANEL_INSET` | 70, 40, 56 | `.h-leaf::before` |
| `PLATE_X`, `PLATE_Y` | 123, 22 | `.h-no` |
| `KNOB_Y`, `KNOB_X_RIGHT`, `KNOB_X_LEFT` | 250, 258, 18 | `.h-kn` |
| `SIGN_Y`, `SIGN_Z` | -236, -300 | `.h-sign` |
| `LAMP_Y`, `LAMP_Z`, `LAMP_W`, `LAMP_H`, `LAMP_CORD` | -240, -560, 90, 70, 22 | `.h-lamp` |
| `GLOW_SIZE` | 300 | `.h-lamp::after` |
| `FOG_Z` | -6000 | `.h-fog` |
| `FIGURE_W`, `FIGURE_H`, `FIGURE_TOP` | 80, 515, -215 | `.h-thing` |
| `FIGURE_FAR`, `FIGURE_NEAR`, `FIGURE_CLEAR`, `CREEP_STEP` | 8.4, 1.6, 0.5, 0.55 (segments) | `FAR`, `NEAR`, `creep()` |
| `CREEP_HEAD_START`, `FIGURE_NEAREST`, `DYING_LAMP_BEFORE` (amended 2026-11-21, owner UAT) | 8 (steps; was 6 before the second UAT pass), 3.6, 0.4 (segments) | Witching Hour start, the creep's nearest point ahead of the current door, the dying lamp's place before the figure |
| `DARK_NEAR`, `DARK_STEP`, `DARK_LIT_MAX`, `DARK_UNLIT` | 0.14, 0.13, 0.76, 0.93 | `light()` `--dk` |
| `TILT_Y_DEG`, `TILT_X_DEG` | 5, 3 | `pointermove` |
| `CLAW_DOOR_1`, `CLAW_DOOR_6` | `{150, 270, 12}`, `{60, 250, -9}` (x, y, degrees on the leaf) | `.ha-claw` on doors 1 and 6 |
| `SLUMP_W`, `SLUMP_H`, `SLUMP_X`, `SLUMP_Y`, `SLUMP_Z` | 170, 150, `6 - hw`, 152, -330 | `.ha-slump` in segment 5 |
| `TALLY_WALL` | `{190, 150, -2}`, `{240, 120, 3}` | `.ha-tally` slots of `WALL` |
| `SCONCE_X`, `SCONCE_Y` | 300, -150 (left wall of the mouth) | mouth lamp of segment -1, moved to the wall |
| `EYE_R`, `EYE_GLINT_R`, `EYE_MIN`, `EYE_MAX`, `EYE_FADE` | 4.5, 13, 0.8, 1, 6 (second owner UAT pass, 2026-11-21; first pass 2.4, 6, 0.55, 0.9); were 1.5, none, 0.15, 0.4 | `.h-thing` eye circles (centres `EYE_LEFT_X` 33, `EYE_RIGHT_X` 49, `EYE_Y` 24) and `--ey`, with a bone glow; at the earlier values they could not be seen at UAT. At Witching Hour the fog behind the figure is a lit pale haze so its silhouette reads, and the dying lamp hangs off to one side so its glow never covers the face |
| `DOORS_AHEAD`, `DOORS_BEHIND`, `TAIL_SEGMENTS` | 8, 1, 3 | R04.11.16; mock draws N + 3 segments |
| `NARROW_BELOW` | 768 | R04.11.6 (CSS media queries use `48rem`) |

The creep interval is not a geometry number: it is `profileOf(level, reduced).durMs.ambient * 0.75` (4.5 s at the token's 6 s; (amended 2026-11-21, owner UAT), was `* 1.5`, 9 s), so it comes from the motion tokens.

### Pure door maths (`doors.ts`)

```ts
export function toDoors(hotels: HotelSummary[], lit: number): Door[];      // same ids, same order; side by doorSideOf
export function nextDoor(doors: Door[], current: number): number | null;   // current + 1, null at the far end
export function previousDoor(doors: Door[], current: number): number | null;
export function visibleDoors(doors: Door[], current: number): Door[];      // [current - DOORS_BEHIND, current + DOORS_AHEAD]
export function segmentDarkness(index: number, current: number, lit: boolean): number;
```

`segmentDarkness` is `min(DARK_LIT_MAX, DARK_NEAR + max(0, index - current) * DARK_STEP)` for a lit door segment, `DARK_NEAR` for the mouth (lit by its sconce, as the mock's mouth is lit) and `DARK_UNLIT` for the tail and any unlit segment (the mock's `--dk`).

### Scenery plan (`scenery-plan.ts`)

```ts
export type WallPiece = "tally" | "hand" | "hands" | "tear" | "tear-hand";
export interface ClawPlacement { x: number; y: number; rotateDeg: number }  // on the leaf, mock .ha-claw values
export interface SegmentScenery {
  wall: WallPiece | null; claw: ClawPlacement | null;
  floor: "feet" | "trail" | null; feetOpacity: number;
  slump: boolean; pool: boolean; sconce: boolean;
}
export function sceneryFor(segment: number, doorCount: number, nights: number): SegmentScenery;
export function figureDepth(args: { doorCount: number; current: number; creep: number }): number;
export function eyeOpacity(args: { figure: number; current: number }): number;   // EYE_MIN..EYE_MAX
```

The rule (coordinator 2026-11-20, owner instruction "match the mock"): every mock scenery piece is adapted, not dropped, unless a hard rule forbids it. All pieces are inline SVG or shared drawing components, `aria-hidden`, non-interactive, under content (`--nd-z-scenery`), and absent at Lights On (the hall is not rendered there).

- Wall pieces cycle through the mock's `WALL` list (tally, hand, tear-hand, hands, tally, tear, hand) by segment index and sit only on the wall opposite the door (the mock's rule `d ? WALL[i] : ""`), never on a leaf, frame or sign.
- Wall tallies are not free scenery: a `"tally"` slot draws `Tally count={nights}` at `--nd-mark-3` (as built 2026-11-21, lowered for a long stay so its gates still end on the wall; `Tally` keeps its minimum), rotated as in the mock (`-2deg`, `3deg`), so the marks count the nights of the stay "the way days are counted on a cell wall" (mock copy). The night count is plain text in every Hotel_List option label ("for 3 nights"). When `nights` is above `MAX_TALLY_MARKS` the slot is left empty rather than showing a typeset number on the wall (Requirement 11.21). The colour is `Tally`'s own; nothing overrides it.
- Claw marks: on the leaves of door 1 (segment 0) and door 6 (segment 5), at the mock's places (`150, 270, 12deg` and `60, 250, -9deg` in leaf pixels, stored in `hall-geometry.ts`), drawn only by `ClawMarks` from `src/components/claw-marks.tsx` at `--nd-mark-4` (as built 2026-11-21: the gouges cross the panel moulding by about 10 px; the mock's gouge is about 150 px, and the lane 0 default of `--nd-mark-3`, about 80 px, read too small; the colours are the shared raked colours, not the mock's dark gouge), inside the leaf's panel and never over the number plate, the knob or the blade sign. No boards and no paper on any leaf.
- Floor: footprints on segments 0 to 3 with opacity `min(0.9, 0.3 + i * 0.28)`, the drag trail from segment 4 on and in the tail.
- The slump sits by door 6, as in the mock: in segment 5, on the floor against the wall opposite door 6 (`SLUMP_X`, `SLUMP_Y`, `SLUMP_Z`), never in front of a leaf, frame, sign or Button. It is a plain silhouette: one flat `--nd-ground` fill, no face, no wound, no detail, with a soft `--nd-shade` shadow. With fewer than 6 doors it sits in the first tail segment instead. Under `[data-scenery="changing"]` it fades out (opacity over `--nd-dur-walk`) once the guest has walked past door 6 and steps back, as the mock's `is-gone`; the flag resets per `searchKey`.
- The pool sits in the first tail segment, after the last door, against the wall, so it never reads as part of a hotel.
- The mouth (segment -1) has `sconce: true`: a wall bracket on the left wall with a round glass, steady light, no cord and no conical shade, so its form differs from a Lamp; it sits outside the row of ceiling Lamps, is `aria-hidden`, and is never counted in `lit` or in the progress value (Requirement 11.22). The mock's dying lamp (`.h-dy`, a lamp that flickers out near the figure) is not built as a door's Lamp: a Lamp is a found door, and a flickering one would misstate progress. (amended 2026-11-21, owner UAT) Instead, at Witching Hour a bare bulb on a long cord (no conical shade, `--nd-lamp-dying` glass and glow) hangs `DYING_LAMP_BEFORE` in front of the figure, beyond the last drawn door, never counted in `lit` or the progress value, and fades out once over `--nd-dur-ambient` after a wait of half that, with `animation-play-state: var(--nd-ambient-state)`: no flicker, never relit, and lit and still under reduced motion.
- `figureDepth = max(current + FIGURE_NEAR, lastDrawnDoor + 1 + FIGURE_CLEAR, current + FIGURE_FAR - creep * CREEP_STEP)` where `lastDrawnDoor = min(doorCount - 1, current + DOORS_AHEAD)`. As built (2026-11-21) the far term is capped at the hall's end, `min(current + FIGURE_FAR, doorCount + TAIL_SEGMENTS - FIGURE_CLEAR) - creep * CREEP_STEP`, so the figure never stands beyond the last tail segment. The figure is never in front of a drawn door, a sign or a lamp (P04.18). (amended 2026-11-21, owner UAT) With `creep > 0` the figure is `max(min(still, current + FIGURE_NEAREST), still - creep * CREEP_STEP)`, where `still` is the value above with no creep, so the creep works from the first door of a long hall (it used to be held at `lastDrawnDoor + 1 + FIGURE_CLEAR`, which with eight doors drawn ahead was always nearer than the far place). `doorsAheadOf` then draws only `floor(figure - current - 1 - FIGURE_CLEAR)` doors ahead, at most `DOORS_AHEAD`, and the corridor runs on through the segments of the doors it hides, dark and doorless (`data-kind="gap"`, no Lamp, so no progress is stated), as far as `DOORS_AHEAD` and the fog; `hallLayout` sets the fog at `min(fogSegment, figure + FIGURE_CLEAR)`. With no creep (Dusk) all three are unchanged. Witching Hour passes `CREEP_HEAD_START + creep`, and Dusk passes 0 even after a creep at Witching Hour. At Witching Hour the fog takes its new place at once on a walk, as the figure, its lamp and the drawn doors do (only the eye moves), and moves with them under the dip of a creep, so it never stands in front of the figure; a dial change between Dusk and Witching Hour is a cut.
- The figure's eyes: only under `[data-scenery="changing"]` (Witching Hour), two points of light in the figure's head (`EYE_R` in the SVG's own units, `fill: var(--nd-bone)`), opacity `eyeOpacity = clamp(EYE_MIN, 1 - (figure - current - FIGURE_NEAR) / EYE_FADE, EYE_MAX)`, so they are lit from the first door and brighten as it creeps nearer. (amended 2026-11-21, owner UAT) A soft glint (`EYE_GLINT_R`, at 0.3 of the eyes' opacity) round each, so they read down the hall. No other facial feature. Owner-review item.

## Visual design: the search door (mock `.s-board`)

Every value below is the mock's, mapped to a token. Selectors are scoped under `[data-slot="search-door"]`.

| Mock | Value in mock | Implementation |
|---|---|---|
| Board background | lamp glow at 32% 30%, vignette, vertical grain, `#2e1a10` to `#180c06` | `background: radial-gradient(ellipse 60% 50% at 32% 30%, color-mix(in srgb, var(--nd-lamp) 16%, transparent), transparent 70%), var(--nd-wood-grain)` |
| Board padding, placement | 16 px, `place-items: center`, scrolls on overflow | `padding: var(--nd-space-4)`; narrow `var(--nd-space-2)`, `place-items: start center`; `overflow: hidden auto` |
| Door column | `width: min(100%, 780px)`, `gap: 14px` | `inline-size: min(100%, calc(var(--nd-space-8) * 12))`, `gap: var(--nd-space-3)` |
| Handprints | two `.ha-hand` 70 x 190, opacity 0.7, behind content; top right rotated 9deg, left at 55% rotated -14deg scale 0.85 | `DoorScenery`: inline SVG (`fill: currentColor`, `color: var(--nd-blood)`), `z-index: var(--nd-z-below)` inside the door's isolation, same placement and rotations, absent at Lights On |
| Plate (`.s-plate`) | brass, one nail at 11 px, rotated -2.4deg about the nail, Bodoni 700 18 px, 0.14em caps; small line 0.04em, normal case | `background: radial-gradient(circle at var(--nd-space-3) 50%, var(--nd-nail) 0 3px, transparent 4px), var(--nd-brass-plate)`; `color: var(--nd-ink)`; `font: var(--nd-weight-bold) var(--nd-text-3)/var(--nd-leading-snug) var(--nd-font-display)`; `letter-spacing: var(--nd-tracking-caps)`; `box-shadow: var(--nd-shadow-bevel), var(--nd-shadow-2)`; padding `var(--nd-space-1) var(--nd-space-5)`; small line `var(--nd-text-1)` Newsreader. It is the scene heading (`h1` at `/`, `h2` in place). The nail dot sizes (3 px, 4 px) are the token request `--nd-nail-size` (see Open questions); until then `TODO(token)` with `var(--nd-space-1)` |
| Raked word box (`.s-word`) | `min-height: 112px` (76 px narrow), colour `#e6c98f` | `min-block-size: var(--nd-mark-4)` (narrow `var(--nd-mark-3)`); colour comes from `RakedText` (`--nd-raw`) |
| Labels (`.s-lab`) | Bodoni 700 15 px, 0.16em caps, `#d4b160`; small 14 px Newsreader `#cdbf9f` | costume line `font: var(--nd-weight-bold) var(--nd-text-1)/var(--nd-leading-snug) var(--nd-font-display)`, `letter-spacing: var(--nd-tracking-caps)`, `color: var(--nd-brass-bright)`; plain line `var(--nd-text-1)` `--nd-font-ui`, `color: var(--nd-bone-dim)` |
| Destination input | 44 px tall, 0 8 px padding, 2 px bottom rule `#6a5020`, dark well, `#efe3cc`, 20 px | `min-block-size: var(--nd-target-min)`, `padding-inline: var(--nd-space-2)`, `border-block-end: var(--nd-focus-width) solid var(--nd-brass-dim)`, `background: var(--nd-veil)`, `color: var(--nd-bone)`, `font-size: var(--nd-text-4)`, `border-radius: 0`. Superseded by the field box row below (amended 2026-11-21, owner UAT) |
| Field boxes (owner UAT 2026-11-21: "keep the theme, but clearer boxes") | not in the mock | Every field control on the door (`combobox-input`, `date-picker-input`, the Guests `number-input-control`, the Sort by `select-trigger`), scoped under `[data-slot="search-door"]` so the shared controls and the ledger are untouched (R04.10.6): `min-block-size: calc(var(--nd-target-min) + var(--nd-space-2))`, `padding-inline: var(--nd-space-3)`, `background-color: var(--nd-ground-sunken)`, `border: 1px solid var(--nd-brass)` (3:1 or more on the well and the wood), `border-radius: var(--nd-radius-1)`, `box-shadow: var(--nd-shadow-1)`; hover `border-color: var(--nd-brass-bright)`; focus keeps the house ring; invalid keeps the shared ember rule (`background-image`) and turns the border `--nd-ember`. The Destination box keeps its larger `--nd-text-4` type |
| Grid (`.s-grid`) | 3 columns, gap 14 x 24; narrow 1 column, each row `0.8fr 1.5fr`, gap 10 | `grid-template-columns: repeat(3, minmax(0, 1fr))`, `gap: var(--nd-space-3) var(--nd-space-5)`; narrow `minmax(0, 1fr)` and rows `minmax(0, 0.8fr) minmax(0, 1.5fr)`, `gap: var(--nd-space-2)` |
| Value cell (`.s-st output`) | 66 px tall, centred, `#e6c98f`, colour change 0.4 s | `min-block-size: calc(var(--nd-target-min) + var(--nd-space-5))`; the echo's colour is `RakedText`'s; no colour transition of our own |
| Stepper studs | 44 px round brass, 30 px glyph, drop shadow | Number Input steppers as in Component 11 |
| Filter cells (`.s-seg button`) | 66 px, `#a8906a` text on a dark well with a 1 px `#3a2114` inset; pressed: red text, `rgba(40,4,6,.6)`, 2 px `#7d0b10` inset | Stars `Checkbox` cells: `min-block-size: calc(var(--nd-target-min) + var(--nd-space-5))`, `background: var(--nd-veil)`, `box-shadow: var(--nd-shadow-keyline)`, `color: var(--nd-bone-dim)`; `[data-checked]`: `color: var(--nd-bone)`, `background: color-mix(in srgb, var(--nd-blood) 40%, var(--nd-veil))`, `box-shadow: inset 0 0 0 var(--nd-focus-width) var(--nd-blood)`, and the `CheckboxIndicator` tick, so the state is not colour alone. Running text never uses `--nd-blood-wet` (lint rule) |
| Filters heading (`.s-sub`) | 12 px top padding, 1 px `#3a2114` rule, Bodoni caps `#d4b160` | `CostumeHeading` level 3 with `padding-block-start: var(--nd-space-3)`, `border-block-start: 1px solid var(--nd-line)`, costume line styled as `.s-lab` |
| Count (`.s-count`) | 16 px | `font-size: var(--nd-text-2)`, plain type; not a live region (the page's region announces) |
| Actions (`.s-go .h-btn`) | flex `1 1 9rem`, 54 px tall; small line 14 px | `flex: 1 1 calc(var(--nd-space-8) * 2 + var(--nd-space-4))`, `min-block-size: calc(var(--nd-target-min) + var(--nd-space-3))`; small line `var(--nd-text-1)`, `display: block` |
| "COME IN" raked bottom right (`.s-odd`) | `justify-self: end`, dimmed, 38 px, hidden on narrow | `DoorScenery` renders `RakedText text="COME IN" height={mark["--nd-mark-1"]}` in an `aria-hidden` box (`justify-self: end`, `min-block-size: var(--nd-mark-1)` reserved), Scenery, not a value. Absent at Lights On (the component returns `null` there, so `RakedText`'s typeset fallback never shows) and below `48rem`, as in the mock. Colour is `RakedText`'s resting `--nd-raw`; the mock's dimmer tone is not reproduced (no token, and dimming a mark is reserved for `struck`) |
| Shown in place | overlay, opacity 0 to 1 over 0.45 s | `position: absolute; inset: 0; z-index: var(--nd-z-bar)`; `transition: opacity var(--nd-dur-3) var(--nd-ease-out)`; `@starting-style { opacity: 0 }`. The hall, list and plate are `inert` while it is shown |

Focus on the door uses the house ring: `outline: var(--nd-focus-width) solid var(--nd-ecto); outline-offset: var(--nd-focus-offset); box-shadow: var(--nd-shadow-focus)`. The mock's `#ffd27a` ring is not used.

## Visual design: the hall (mock `.lh`)

Scoped under `[data-slot="hall"]`. Geometry comes from `--hall-*` (set from `hall-geometry.ts`); everything else is a token.

| Part | Mock | Implementation |
|---|---|---|
| Stage | `#030202`, `#e9dcc0` text, Newsreader 16 px | `background: var(--nd-ground)`, `color: var(--nd-bone)`, `font: var(--nd-text-2)/var(--nd-leading-body) var(--nd-font-ui)`; `block-size: var(--hall-block)`; `container-type: inline-size`; `position: relative; overflow: hidden; isolation: isolate` |
| View | `perspective: 700px`, origin `50% 42%` (38% narrow) | `perspective: var(--hall-perspective)`, `perspective-origin: 50% var(--hall-horizon)`; narrow (`width < 48rem`) the horizon var switches and the view starts below the plate strip (`inset-block-start: var(--nd-space-8)`) |
| Eye | at the horizon, `translateZ(700px)`, tilt transition 0.5 s ease-out | `transform: translateZ(var(--hall-eye-z)) rotateY(calc(var(--hall-tilt-x) * var(--hall-tilt-y-deg) * var(--nd-motion-travel))) rotateX(...)`, `transition: transform var(--nd-dur-3) var(--nd-ease-out)` |
| Track (walking) | `translate3d(0, 0, c * 600 - 300px)`, transition 1 s `cubic-bezier(.45, .05, .3, 1)` | `transform: translate3d(0, 0, calc(var(--current) * var(--hall-seg) - var(--hall-stand)))`, `transition: transform var(--nd-dur-walk) var(--nd-ease-walk)` (exactly the mock's values; 0 s under reduced motion, so a cut). `[data-cut]` sets `transition: none` for the restore frame (R04.12.7). As built (2026-11-21) a step of more than one door, or a step taken while a walk is still under way, is also a cut |
| Segment | `translateZ(i * -600px)`, `preserve-3d` | `transform: translateZ(calc(var(--i) * var(--hall-seg) * -1))`; each child `position: absolute; transform-origin: 0 0` |
| Darkness | per segment `::after` `#030101` at `--dk`, 0.6 s linear | `::after { background: var(--nd-shade); opacity: var(--seg-dark); transition: opacity calc(var(--nd-dur-3) * var(--nd-motion-travel)) linear }` on walls, floor, ceiling, leaf and sign; `--seg-dark` from `segmentDarkness` |
| Walls | 600 x 540; left `translate3d(-hw, -240px, 0) rotateY(90deg)`, right `translate3d(hw, -240px, -600px) rotateY(-90deg)`; lamp light at the top, skirting, top shade, damp stains, a blood stain, two paper seams, damask | `background:` lamplight `radial-gradient(ellipse 50% 56% at var(--lx) 0, color-mix(in srgb, var(--nd-lamp) 30%, transparent), transparent 70%)` only on `[data-lit]` segments; skirting bands `var(--nd-ground-sunken)`, `var(--nd-line)`, `var(--nd-ground-raised)` at `--hall-skirt-*`; top shade and stains `color-mix(in srgb, var(--nd-shade) 60%, transparent)`; blood stain `color-mix(in srgb, var(--nd-blood-dry) 55%, transparent)`; seams `color-mix(in srgb, var(--nd-wood-deep) 50%, transparent)`; then `var(--nd-damask-pattern) 0 0 / var(--nd-damask-tile), var(--nd-damask)` |
| Door hole and frame | wall clip path leaving 150..450 x 60..540 open; frame 14 px `#120805` with a 2 px `#2a170e` ring | `clip-path: polygon(...)` from `--hall-door-*`; frame `border: var(--hall-frame-edge) solid var(--nd-ground-raised)`, `box-shadow: 0 0 0 2px var(--nd-line)` (2 px is `--nd-focus-width`) |
| Floor | runner with border stripes, two dark patches, diagonal weave, `#2a0a0d` | stripes `var(--nd-ground)`, `var(--nd-carpet-trim)`, `color-mix(in srgb, var(--nd-blood-dry) 60%, var(--nd-carpet))`; patches and weave `color-mix(in srgb, var(--nd-shade) 30% to 66%, transparent)`; ground `var(--nd-carpet)` |
| Ceiling | `rotateX(-90deg)`, lamp glow, a dark patch, `#1c150f` | glow `color-mix(in srgb, var(--nd-lamp) 42%, transparent)` only on `[data-lit]`; patch `color-mix(in srgb, var(--nd-shade) 70%, transparent)`; `var(--nd-ceiling)` |
| Lamp (one per door segment) | cord 2 x 22, conical shade, glow `#ffe0a8` core to amber, opacity 0 to 0.9 over 0.6 s | cord `var(--nd-ground)`; shade `linear-gradient(var(--nd-wood), var(--nd-wood-deep))` with the mock's clip path; glow `radial-gradient(circle at 50% 42%, var(--nd-lamp-core) 0 5%, color-mix(in srgb, var(--nd-lamp) 70%, transparent) 9%, color-mix(in srgb, var(--nd-lamp) 20%, transparent) 25%, transparent 56%)`; `opacity: 0` and `0.9` when `[data-lit]`; `transition: opacity calc(var(--nd-dur-3) * var(--nd-motion-travel)) linear`, so a lamp comes on in one frame under reduced motion (R04.13.2) and fades once (no flash) otherwise. The mouth and tail segments have no Lamp. No lamp ever dies or flickers (the mock's `.h-dy` is not built) |
| Mouth sconce (mock: a lit lamp in the mouth segment) | the mouth segment's lamp is always on | `data-part="sconce"` on the left wall of segment -1 at `--hall-sconce-*`: a bracket `var(--nd-brass-stud)` of `var(--nd-space-3)` by `var(--nd-space-5)`, a round glass `var(--nd-space-6)` across with `radial-gradient(circle, var(--nd-lamp-core) 0 20%, color-mix(in srgb, var(--nd-lamp) 60%, transparent) 45%, transparent 70%)`, and a wall glow `color-mix(in srgb, var(--nd-lamp) 24%, transparent)`. Steady, no transition, no animation; not `[data-part="lamp"]`, so no Lamp query or count ever finds it (Requirement 11.22) |
| Leaf | 300 x 480 at `LEAF_Y`, `LEAF_Z`, rotated to face the corridor; edge shading; panel moulding | `background: linear-gradient(90deg, color-mix(in srgb, var(--nd-shade) 50%, transparent), transparent 12% 88%, color-mix(in srgb, var(--nd-shade) 50%, transparent)), var(--nd-wood-grain)`; panel `box-shadow: var(--nd-shadow-panel)` at `--hall-panel-inset`. Claw marks on the leaves of doors 1 and 6 (mock `.ha-claw`) through `ClawMarks` at `--nd-mark-3`, positioned from `CLAW_DOOR_1` and `CLAW_DOOR_6`, `aria-hidden`, under the number plate, knob and sign in stacking order. No boards and no paper on any leaf |
| Door number (`.h-no`) | brass oval 54 x 32, Bodoni 700 19 px, `#140c04` | `background: var(--nd-brass-plate)`, `color: var(--nd-ink)`, `border-radius: var(--nd-radius-pill)`, `font: var(--nd-weight-bold) var(--nd-text-4)/1 var(--nd-font-display)`, `box-shadow: var(--nd-shadow-1)`; shows `index + 1` (R04.11.11) |
| Knob | 24 px radial brass | `background: var(--nd-brass-stud)`, `border-radius: var(--nd-radius-pill)`, `box-shadow: var(--nd-shadow-1)`, size `var(--nd-space-5)` |
| Blade sign | `--sw` wide, 8 x 6 padding, centred, brass, 5 px dark top edge, 2 px inset, drop shadow; name Bodoni 700 15 px, lines 14 px 600 | `BladeSign`: `inline-size: var(--hall-sign-w)`, `padding: var(--nd-space-2) var(--nd-space-1)`, `background: var(--nd-brass-plate)`, `color: var(--nd-ink)`, `border-block-start: var(--nd-space-1) solid var(--nd-nail)`, `box-shadow: var(--nd-shadow-bevel), var(--nd-shadow-3)`; name `var(--nd-weight-bold) var(--nd-text-2)/var(--nd-leading-snug) var(--nd-font-display)`; lines `var(--nd-weight-semibold) var(--nd-text-1)`. Lines: name, "from USD 412", "rated 8.6" when present. Never "left" or "unavailable" (R04.11.2) |
| Fog and figure | fog at `translateZ(-6000px)` `#100807` to `#030202`; figure silhouette 80 x 515 with two eye dots | fog `radial-gradient(var(--nd-ground-raised), var(--nd-ground))`; figure inline SVG `fill: var(--nd-ground)` at `translateZ(calc(var(--figure) * var(--hall-seg) * -1))`. Eye dots only under `[data-scenery="changing"]`: two circles `r = EYE_R`, `fill: var(--nd-bone)`, `opacity: var(--figure-eyes)` from `eyeOpacity` (0.55 to 0.9, (amended 2026-11-21, owner UAT)), with a glint, no other facial feature (owner-review item) |
| Wall tallies (`.ha-tally`) | dark scratched gate of five, 230 x 136, rotated | `Tally count={nights} height={mark["--nd-mark-3"]}` in the `"tally"` slots at `--hall-tally-*`, rotated as the mock, inside an `aria-hidden` wall; colour from `Tally`; empty slot when `nights > MAX_TALLY_MARKS` (Requirement 11.21) |
| Vignette | radial, transparent 36% to 80% black | `radial-gradient(ellipse 74% 68% at 50% var(--hall-horizon), transparent 36%, color-mix(in srgb, var(--nd-shade) 80%, transparent))`, `pointer-events: none` |
| Dip | `#020101` to 0.9 over 0.5 s | `background: var(--nd-ground)`, `opacity: 0.9` when `[data-dip]`, `transition: opacity var(--nd-dur-walk) var(--nd-ease-in-out)` (1 s, slower than the half-second limit on full-screen brightness changes) |
| Scenery pieces | handprints and dragged fingers `#62070a` / `#4a0508`; torn paper; footprints `#650709`; drag trail `#460407` and `#700709`; pool `#6a070b` to `#3d0306` growing over 18 s; slumped shape `#070403` | inline SVG components with `fill: currentColor`: hands and footprints `color: var(--nd-blood)`, drags and trail `var(--nd-blood-dry)`, tear `var(--nd-ground-sunken)` to `var(--nd-wood)` to `var(--nd-damask-figure)`, pool `radial-gradient(var(--nd-blood), var(--nd-blood-dry) 55%, transparent 72%)`, slump a plain silhouette `var(--nd-ground)` (no face, no wound, no detail) by door 6 with a soft shadow `color-mix(in srgb, var(--nd-shade) 70%, transparent)`, `filter: brightness(calc(1.1 - var(--seg-dark)))` as the mock, with no transition on `filter` (only `transform` and `opacity` animate). The pool's growth runs only under `[data-scenery="changing"]` with `animation-duration: calc(var(--nd-dur-ambient) * 3)` and `animation-play-state: var(--nd-ambient-state)` |
| Plate (`.h-chip`) | top left 16 x 14, max 264 px, 9 12 10 px padding, brass, 3 px radius, 2 px inset; narrow: full-width 62 px strip, one line each with ellipsis | `BrassPlate` in the hall: `inset-block-start: var(--nd-space-3)`, `inset-inline-start: var(--nd-space-4)`, `max-inline-size: min(100% - var(--nd-space-6), 30ch)`, `padding: var(--nd-space-2) var(--nd-space-3)`, `background: var(--nd-brass-plate)`, `color: var(--nd-ink)`, `border-radius: var(--nd-radius-1)`, `box-shadow: var(--nd-shadow-bevel), var(--nd-shadow-3)`, `z-index: var(--nd-z-bar)`; narrow: `inset-inline: 0`, `min-block-size: var(--nd-space-8)`, radius 0, `text-overflow: ellipsis` on both lines |
| Bar (`.h-bar`) | bottom, gradient to `rgba(3,1,1,.94)`, 26 16 14 px padding, gap 8 x 10, centred; status line full width | `background: linear-gradient(transparent, var(--nd-scrim) 40%)`, `padding: var(--nd-space-5) var(--nd-space-4) var(--nd-space-3)`, `gap: var(--nd-space-2) var(--nd-space-3)`, `z-index: var(--nd-z-bar)`; narrow: Buttons `flex: 1 1 0`, `padding-inline: var(--nd-space-1)`, `font-size: var(--nd-text-1)` |
| Bar Buttons (`.h-btn`) | 46 px, 1 px brass border, 2 px radius, `#120a07`, Newsreader 600 16 px; primary `#7d0b10` | the themed `Button` (plain and primary variants already map to `--nd-ground-raised`, `--nd-brass`, `--nd-blood`, `--nd-radius-1`) with `min-block-size: var(--nd-target-min)` |
| Tap target (`.h-tap`) | below 720 px container: 46% wide on the current door's side, from the plate strip to above the bar; brass tag "Open door N", Bodoni 700 16 px, 0.12em caps | `Button` with `tabIndex={-1}` and `aria-hidden="true"`, shown only below 768 px (R04.11.6): `inline-size: 46%`, `inset-block: var(--nd-space-8) calc(var(--nd-space-8) * 2)`, side from `doorSideOf(current)`; tag `var(--nd-brass-plate)`, `var(--nd-ink)`, `var(--nd-weight-bold) var(--nd-text-2) var(--nd-font-display)`, `letter-spacing: var(--nd-tracking-label)`, uppercase, `box-shadow: var(--nd-shadow-bevel), var(--nd-shadow-3)` |
| Focus ring on the current door | `.h-dr:focus-visible` 5 px ring inset -10 px | `[data-list-focus] [data-current] [data-part="leaf"] { outline: var(--nd-focus-width) solid var(--nd-ecto); outline-offset: calc(var(--nd-space-2) * -1); box-shadow: var(--nd-shadow-focus) }` (R04.7.10) |

Lights On has no hall. The results page there is: the `h1` (visible, `--nd-font-display`, `--nd-text-6`), the brass plate as a block Button, the Progress bar, notices, then the list on `--nd-ground-raised` rows divided by `--nd-line`, each `min-block-size: var(--nd-target-min)`, padding `var(--nd-space-3) var(--nd-space-4)`, thumbnail `calc(var(--nd-space-8) + var(--nd-space-6))` square with `--nd-radius-1`, highlighted option `background: color-mix(in srgb, var(--nd-brass) 14%, var(--nd-ground-raised))` and the house focus ring.

### Deviations from the mock

| Mock | This design | Reason |
|---|---|---|
| Papered-over doors, boarded doors, "Unavailable", "N left" on signs, "4 of 6 doors match" | Not built. A filtered search has fewer doors; the count is "N hotels found with your filters" | Brief decisions 2026-11-19, R04.11.2, R04.11.10, plan "Counts" |
| Rating and breakfast filters | Not built. Stars and sort only (maximum total price and hotel name removed, amended 2026-11-21, owner UAT) | R04.8.2; `HotelSummary` has no board basis |
| Filtering in the browser | Filters go to the partner | R04.8.5 |
| Date and guest steppers | Date Picker range and Number Inputs, with the raked echoes | R04.2.1, R04.3.1; the mock's own UI SDK table says the steppers are stand-ins |
| Raked "COME IN" in the corner of the door | Restored as Scenery: `RakedText` in `DoorScenery`, `aria-hidden`, absent at Lights On and on narrow screens | Owner instruction to match the mock (coordinator 2026-11-20). Owner-review item: the steering scenery rule says scenery is never aimed at the guest in words |
| Scratched tally marks on the hall walls (`.ha-tally`) | Restored at the mock's places, drawn by `Tally` and bound to the nights of the stay; empty above `MAX_TALLY_MARKS` | Coordinator 2026-11-20: a tally must count something real. Owner-review item: it extends the steering data table (tally marks are the party on the door) |
| Claw marks on door leaves | Restored on doors 1 and 6 through `ClawMarks`, `aria-hidden` | Coordinator 2026-11-20. Owner-review item: steering says no damage is placed so that it reads as part of a named hotel; the marks are on the house's door leaf, never on the sign, plate or a photograph |
| Boards across a door, pool and drag turning into the boarded door | Boards not built; pool in the first segment after the last door; the trail runs straight down the carpet | R04.11.10 (no door marked as unavailable); "no blood is ever placed so that it reads as part of a named hotel" |
| Slumped shape by door 6 | Restored by door 6 as a plain silhouette against the opposite wall, fading at Witching Hour once passed, as the mock | Coordinator 2026-11-20; steering lists "the slumped shape by a door" as scenery. Kept to one flat fill: no face, no wound, no detail |
| Eye glints on the figure | Restored only at Witching Hour as two faint points of light, no other feature | Coordinator 2026-11-20. Owner-review item: the plan says "no faces" |
| Dying lamp near the figure, lamps beyond the figure going dark | Not built; a door's Lamp depends only on `litLamps` | R04.5.1, R04.5.2, R04.11.14: a Lamp is a found door, so a dying one would misstate progress. (amended 2026-11-21, owner UAT) Built as a bare bulb near the figure that is not a Lamp (Scenery plan), so the steering line "a lamp dies" is met without misstating progress. The doors beyond a nearer figure are not drawn, rather than drawn with their lamps dark |
| A lit lamp in the mouth segment | A wall sconce of a different form at the mouth, outside the Lamp row and never counted | Requirement 11.22 |
| Tap target at every width | Below 768 px only | R04.11.6 |
| Status line as `role="status"` | Plain text; the page's one live region announces | R04.5.6 (one live region) |
| "Show 7 doors" under Walk the hall | "Show results" | Accessible name of R04.10.4; avoids a second count. (amended 2026-11-22, owner ruling 2026-11-22: one button in place, same as the search door. "Walk the hall" is removed; the door in place shows only Knock, small "Search hotels") |
| Plate small text "Tell it where" | "Search hotels" | Plain meaning of the heading (`copy-voice.md` rule 1) |
| Focus ring `#ffd27a` 3 px | `--nd-ecto` 2 px with `--nd-shadow-focus` | Steering accessibility rule |

## Algorithmic Pseudocode

### Lit lamps and completion

```
litLamps(received, previous):
  r = max(0, floor(received))
  return min(r, max(previous, r))        // previous <= r inside one run, so this is r and never falls

on run event e:
  run = reduceRun(run, e)
  if run.status changed from searching to complete: play door-knock once; announce "N hotels found"
  if run.status changed from searching to empty:    announce "No hotels found"; show Nobody answers
  if run.status changed from searching to error:    announce the plain meaning once
```

### Engine start

```
start(state):
  abort(previous)
  key = searchKey(state); dispatch(start, now())
  timer45 = setTimer(timeout, 45000)
  try:
    await streamSearch(toSearchRequest(state), frame -> dispatch(frameEvent(frame)), signal)
  catch StreamUnavailableError before first frame:
    loop while progress < 1 and not aborted:
      t0 = now(); page = await fetchSearchPage(toSearchRequest(state, 1, PAGE_SIZE)); dispatch(page)
      await sleep(max(0, POLL_INTERVAL_MS - (now() - t0)))   // 2000 ms, amended 2026-11-21
  catch ApiClientError e: dispatch(error, e.body)
  first terminal or first results -> reportOutcome(key, outcome)
```

### Walking

```
walkTo(index):
  if opened != null or index == current or index out of range: return
  current = index                      // ResultsPage state
  list.controller.highlight(hotels[index].id)
  announce statusLine(current)
  // CSS: --current changes, the track transitions over --nd-dur-walk (0 s = cut under reduced motion)
```

## Error Handling

| Condition | Costume line | Plain line | Recovery |
|---|---|---|---|
| Zero hotels | "Nobody answers" | "No hotels found for these dates." or "No hotels match these dates and filters." | "Change dates" (door in place, focus on Stay dates); "Clear filters" when filters are set |
| `rate_limited`, valid `retryAfter` | "The spirits are restless" | "Too many searches right now - try again in N seconds." (ticks visibly; announced at start and end only) | Automatic retry once at zero, then "Knock again" |
| `rate_limited`, no usable `retryAfter` | "The spirits are restless" | "Too many searches right now." | "Knock again" |
| `partner_unavailable`, `partner_contract`, `internal`, stream ended without `done` | "The switchboard is silent" | "The booking system is not reachable." | "Knock again" |
| `partner_timeout` or the 45 s limit | "The line went quiet" | "The search took too long." | "Knock again"; doors already shown stay |
| `invalid_request` | "The desk cannot read that" | "A search detail is not valid." | Redirect to `/` with the field marked (path from the message "Invalid field: checkIn" maps to Stay dates; `rooms.*` to Guests; `location.*` to Destination; `filter.*` to the filter) |
| Stream fails before the first frame (transport) | none | none | Silent polling fallback |
| Stopped because a door was opened | "The rest of the hall is dark" | "The search stopped when you opened a door." | "Knock again" |
| Held run expired on return | "The night has moved on" | "These prices have expired. Searching again." | Search runs by itself; focus on the `h1` |
| `ignoredFilters` not empty | none | "The booking system ignored this filter: Stars." (the partner's names `priceMax` and `name` keep their plain names in `FILTER_NAMES`, in case the partner reports them) | Stays until the next restart |
| Next page failed | none | "More hotels could not be loaded." | "Show more hotels" stays available |
| Places lookup failed | none | "Destination - the place list could not be loaded." | "Try again" repeats the lookup with the current text |
| `session_required` that the client cannot recover, `session_rejected` | as the app shell's `ApiErrorState` | as the app shell's | as the app shell's; the live region also announces the matching `sessionAnnouncements` line from `copy.ts`, with a variant while the door is shown in place (added 2026-11-21) that tells the guest to press Knock to return to the results, then Try again or Reload (amended 2026-11-22, owner ruling 2026-11-22: one button in place, same as the search door; it said "choose Walk the hall") |

Every "Knock again" here is a `Button` with visible "Knock again" and `aria-label="Knock again, search again"` (R04.4.9, amended 2026-11-21). Notices keep the brass plate working (R04.9.3). No message blames the guest, and none is raked.

## Testing Strategy

### Unit and property tests

Vitest with fast-check, `numRuns` at least 100, seeds recorded as regression `examples`, each property test titled with its identifier and tagged `// Feature: front-desk-search, Property P04.N: <title>`. The clock, timers and API functions are injected; no test touches the network or real time. React components use Testing Library in jsdom with `FIXTURE_MODE="true"`.

| Property | Test location | Generators |
|---|---|---|
| P04.1 | `src/lib/handoff/search-url.test.ts` | Valid states from the limits in `shared/search-request-rules.ts`; arbitrary query strings including garbage, duplicates and unicode |
| P04.2, P04.7 | `src/features/search/search-run.test.ts` | Sequences of `results`, `page`, `done`, `error` events with overlapping and duplicate hotels |
| P04.3 | `src/features/search/search-run.test.ts` | Completed runs with 0 to 60 hotels; the effects function `completionEffects(prev, next)` |
| P04.4 | `src/features/search/search-run.test.ts` | Frame sequences with shuffled overlap |
| P04.5 | `src/features/search/form-draft.test.ts` | Sequences of room, adult, child and age edits |
| P04.6 (stretch) | `src/features/search/moon-phase.test.ts` | Dates 1900 to 2100 |
| P04.8, P04.9, P04.11 | `src/features/search/doors.test.ts` | Hotel lists 0 to 200, every current index, lit counts |
| P04.10 | `src/features/search/search-request.test.ts` | States with and without a Stars filter (amended 2026-11-21, owner UAT) |
| P04.12 | `src/features/search/held-run.test.ts` | Runs and current doors, clock values around `SEARCH_LIFETIME_MS` |
| P04.13 | `src/lib/api/sse.test.ts` | Valid frames, serialized, split at arbitrary byte positions (inside lines, inside multi-byte characters, between `\r` and `\n`), with comment lines and invalid frames mixed in |
| P04.14 | `src/features/search/hotel-text.test.ts` | Arbitrary `HotelSummary` values with nullable fields and currencies from `SUPPORTED_CURRENCIES` |
| P04.15 | `src/features/search/search-echo.test.tsx` | Destination strings and dates; party sizes (price values dropped, amended 2026-11-21, owner UAT) |
| P04.16 | `src/features/search/form-draft.test.ts` | Date pairs and time zone offsets |
| P04.17 | `src/features/search/form-draft.test.ts` | Arbitrary drafts compared with `validateSearchRequest` |
| P04.18 | `src/features/search/scenery-plan.test.ts` | Door counts, current indexes, creep counts |

### Example and component tests

- `use-places`: no request under 3 characters; one request 250 ms after the last keystroke; an earlier request aborted; a late response of an aborted request ignored; "Try again" repeats with the current text.
- `use-hotel-search` with a fake stream: fallback on `StreamUnavailableError` only; no fallback on an `ApiError` response; poll cadence of 2000 ms start to start (amended 2026-11-21); 45 s timeout keeps hotels; abort on unmount and key change; rate-limit retry exactly once; `showMore` reveals locally before it requests; restore makes zero requests.
- `ResultsPage`: exactly one `progressbar` named "Search progress" with `aria-valuenow = round(progress * 100)`; the live region sequence for start, a door change, completion; no announcement on arrival; focus on the `h1` once; dial change keeps the run, the current door and the highlight and sends no request; Lights On renders no hall, a visible Progress and the list; invalid URL redirects with the invalid names.
- `HotelList`: arrows move the highlight and never navigate; Enter, Space and click open; labels match `optionLabel`; failed image shows the placeholder and the row still opens.
- `Hall`: no door, sign or lamp before the first result; the three Buttons with accessible names and disabled reasons; Arrow Up and Arrow Down; click routing (current door opens, another door walks, elsewhere walks on); input ignored after open; no text "left" or "unavailable" anywhere; the scene is `aria-hidden` with no focusable descendant except itself at `tabIndex=-1`; under reduced motion `getAnimations()` on the hall is empty. Scenery: the count of `[data-part="lamp"][data-lit]` equals `lit` with the mouth sconce present; claw marks only on the leaves of doors 1 and 6 and never inside the number plate, knob or sign boxes; the wall tallies show `nights` and are absent above `MAX_TALLY_MARKS`; the slump is in segment 5 with 6 or more doors, else in the first tail segment; the eye circles exist only at `scenery === "changing"`.
- `ClawMarks`: renders nothing at `presentation === "plain"`, is `aria-hidden`, has an empty value, and draws through `RakedDrawing` only.
- `DoorScenery`: "COME IN" exists at Dusk and Witching Hour inside an `aria-hidden` box and does not exist at Lights On.
- `useOpenDoor`: for every entry point, the order signal, then navigation with `HotelNavState`, then nothing awaited; a second open is ignored.
- `SearchDoor`: Knock disabled with the right reasons; Knock's `onClick` Promise settles on the reported outcome or after 30 s with `{ kind: "error" }`; Escape closes only an open popup; Escape otherwise restores destination, dates and party and keeps sort and filters; in place there is one Knock, which walks back with no search when the search is unchanged and searches when it changed (amended 2026-11-22, owner ruling 2026-11-22: one button in place, same as the search door); at Lights On no `[data-slot="raked"]` exists on the door. `StayDatesField` (R04.2.8, amended 2026-11-21, owner UAT): focus or a click on Check-in or Check-out opens the calendar with focus left in the input and typing still committing; Escape closes it and it stays closed; Tab out of the field closes it; Alt+Down moves focus into the calendar; picking the end date closes it and it does not reopen. No price or name field exists on the door.

### End-to-end (`e2e/search.spec.ts`, Playwright with axe, fixture mode)

- At `lights-on`, `dusk` and `witching-hour`: destination "Brindle", pick the place, dates, party, Knock, wait for "8 hotels found", walk to door 3 (hall) or arrow to option 3 (list), open, assert `/hotel/nd-h-1003?...` and the `DoorOpened` signal; go back and assert the same door and focus on its option without a new search request.
- Keyboard only at `dusk` and at `lights-on`.
- axe on `/`, `/results` searching, complete, empty (opened directly with `loc=nd-fixture-empty`), rate limited (`loc=nd-fixture-429`) and switchboard silent (`loc=nd-fixture-500`), with zero serious or critical violations. These fixture destinations exist in `worker/partner/fixtures.ts`.
- `prefers-reduced-motion: reduce`: no running animations on the hall or the door.
- Every raked value on `/` has an equal text twin in its control.
- (amended 2026-11-21, owner UAT) Clicking Check-in opens the calendar with focus still in the input, and typing a date there still works (R04.2.8).
- (amended 2026-11-21, owner UAT) Back navigation: at Dusk, search, open a hotel, take a key to the ledger, then press Back until `/results`; the Hall `[data-slot="hall"]` is visible and the list carries `sr-only`. At Lights On the list is the visible presentation (R04.12.8).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system - essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

P04.1 to P04.15 keep the identifiers of the requirements document. P04.16 to P04.18 are added from the testing steering rules (dates and occupancy) and from the scenery rule. Criteria on layout, copy, focus moves and timing budgets are example, component or end-to-end tests and have no property.

### Property 1: URL state round-trips and decoding never throws (P04.1)

*For any* valid normalized `SearchState`, `decodeSearch(encodeSearch(state))` SHALL return `{ ok: true, state }` with a deeply equal state, and `searchKey` SHALL be equal for two states that normalize equally. *For any* query string, `decodeSearch` SHALL return either a valid state or a non-empty `invalid` list whose `partial` contains only valid values, and SHALL never throw.

**Validates: Requirements 4.2, 4.3, 4.5**

### Property 2: Lit lamps never fall within a search (P04.2)

*For any* sequence of run events in one search, the `lit` value after each event SHALL be greater than or equal to the value before it.

**Validates: Requirements 5.1, 5.2, 5.10**

### Property 3: Completion effects (P04.3)

*For any* run that reaches a terminal state from `searching`, `completionEffects` SHALL return the `door-knock` cue exactly once and `lit` equal to the hotel count if and only if the status is `complete` with at least one hotel; for zero hotels it SHALL return no cue, zero doors, zero lamps and the "Nobody answers" notice; for an error it SHALL return no cue.

**Validates: Requirements 5.3, 5.4, 5.11**

### Property 4: Hotels are unique and keep first-arrival order (P04.4)

*For any* sequence of `results` and `page` events whose hotels overlap, the run's hotels SHALL contain each id exactly once, in the order of first arrival.

**Validates: Requirements 6.1, 7.1**

### Property 5: Room edits keep the limits and the remaining rooms (P04.5)

*For any* sequence of room count, adult, child and age edits, every room in the draft SHALL satisfy the limits of Requirement 3, and lowering the room count or a room's child count SHALL leave the remaining rooms and ages unchanged.

**Validates: Requirements 3.1, 3.2, 3.6, 3.7, 3.8**

### Property 6: Moon phase is in range and periodic (P04.6, stretch)

*For any* date, `moonPhase` SHALL be in [0, 1), and two dates one synodic month apart SHALL differ in phase by less than 0.001 (modulo 1).

**Validates: Requirement 14.4**

### Property 7: Lit lamps never exceed results and equal them at completion (P04.7)

*For any* sequence of run events, `lit` SHALL never exceed the number of hotels received, and SHALL equal it when the run is `complete`.

**Validates: Requirements 5.1, 5.3, 5.9**

### Property 8: Walking stays inside the hall (P04.8)

*For any* list of doors and any current index, `nextDoor` SHALL return `current + 1` or `null` at the last door, `previousDoor` SHALL return `current - 1` or `null` at the first door, and neither SHALL return an index outside the list.

**Validates: Requirements 11.4, 11.5, 11.8**

### Property 9: The list and the doors are the same hotels (P04.9)

*For any* run and `shown` value, the ids of the list's hotels and of `toDoors(hotels, lit)` SHALL be equal in the same order, SHALL all be ids the run received, and door `i` SHALL be on the left exactly when `i` is even.

**Validates: Requirements 7.12, 7.13, 11.1, 11.11**

### Property 10: The request carries exactly the state's filters (P04.10)

*For any* `SearchState`, `toSearchRequest(state)` SHALL carry a `filter` whose keys and values equal the state's filter, and SHALL carry no `filter` key when the state has none. Since the amendment of 2026-11-21 (owner UAT) the state's filter can hold only `stars`, so the request never carries `priceMax` or `name` from the door.

**Validates: Requirement 8.5**

### Property 11: Only nearby doors are drawn (P04.11)

*For any* list of doors and any current index, `visibleDoors` SHALL contain the current door, SHALL be a contiguous run of indexes, and SHALL hold at most `DOORS_BEHIND + 1 + DOORS_AHEAD` doors.

**Validates: Requirement 11.17**

### Property 12: Hold and restore is lossless (P04.12)

*For any* run and current door, `holdRun` then `takeHeldRun` with the same key at an age within `SEARCH_LIFETIME_MS` SHALL return the same hotel ids in the same order, the same `searchId`, `progress`, `hasMore` and current door; beyond the lifetime it SHALL return `expired`; with another key it SHALL return `none`.

**Validates: Requirements 12.4, 12.5, 12.7, 12.10**

### Property 13: SSE parsing is independent of chunking (P04.13)

*For any* sequence of valid stream frames serialized as SSE, with comment lines and invalid frames interleaved, splitting the bytes at any positions and feeding them to `createSseParser` SHALL yield exactly the valid frames in order.

**Validates: Requirements 6.1, 6.10, 6.11**

### Property 14: Labels and signs show only present fields (P04.14)

*For any* `HotelSummary`, `optionLabel` and `signLines` SHALL contain the stars part only when `stars` is present, the rating part only when `guestRating` is present, and the total as `formatTotal(hotel.total)` (amended 2026-11-22, whole-number prices): a whole-unit total, rounded to the nearest unit with halves up, never with a fraction; neither SHALL contain "left", "sold out" or "unavailable".

**Validates: Requirements 7.2, 11.2**

### Property 15: Raked echoes equal their controls (P04.15)

*For any* destination text of 1 to 12 drawable characters, chosen dates and party, each `[data-slot="raked"]` on the door SHALL have a value equal to the plain text of its control (the field text, `echoDate` of the picker value, the guest count), SHALL sit inside an `aria-hidden="true"` ancestor, and at Lights On SHALL not exist. (amended 2026-11-21, owner UAT: the price ceiling and its Number Input are removed from the door, so they are no longer generated.)

**Validates: Requirements 1.7, 1.8, 2.6, 3.9, 10.2**

### Property 16: Nights are calendar days (P04.16)

*For any* pair of ISO dates and any time zone offset of the injected clock, `nightsBetween(checkIn, checkOut)` SHALL equal the calendar-day difference, and the night count text SHALL use "night" for 1 and "nights" otherwise.

**Validates: Requirement 2.4**

### Property 17: Knock is enabled exactly for valid searches (P04.17)

*For any* form draft, `toState(draft, today)` SHALL return `ok` if and only if a location is chosen, the range is set and accepted by `validateSearchRequest` with `today`, and every child age is a whole number from 0 to 17; every state it returns SHALL have `checkOut` after `checkIn`.

**Validates: Requirements 4.1, 2.5, 3.3**

### Property 18: The figure never stands in front of a door (P04.18)

*For any* door count, current index and creep count, `figureDepth` SHALL be greater than the index of the last drawn door plus 1, and at least `current + FIGURE_NEAR`. (amended 2026-11-21, owner UAT) The last drawn door is `min(doorCount - 1, current + doorsAheadOf(...))` from `hallLayout`, and the fog stands beyond it too.

**Validates: Requirement 11.15**

## Non-functional

- First hotel visible within 500 ms of its frame: a frame causes one reducer dispatch and one render; rows are light (text, one lazy image at Lights On).
- 200 hotels: the list renders `shown` hotels only (20 per page); the hall renders at most 10 door segments plus the mouth and tail; appending is measured in a component test with 200 fixture hotels (under 16 ms per append in jsdom as an indicator, confirmed in Playwright with a performance mark).
- Walking starts within 100 ms: one state update sets `--current`; the transition starts in the next frame.
- Restore within 300 ms and zero requests: the held run is in memory.
- Only `transform` and `opacity` animate in the hall.
- No guest detail or `searchId` in a URL beyond the Search_State parameters; nothing logs request or response bodies.
- Partner text renders as React text nodes only.

## Security Considerations

- Hotel names and place names are rendered as text; no `dangerouslySetInnerHTML` anywhere in the feature.
- `searchId` is passed back exactly as received and lives only in memory and `history.state`.
- `hotelHref` encodes the property id with `encodeURIComponent`, so an id cannot change the path.
- Thumbnails come from partner hosts already allowed by the CSP in `public/_headers`; if staging uses a new image host, the CSP is updated with it (status note).

## Interfaces with other specs

What 04 hands to 05 and 06. 05 and 06 import only from `src/lib/handoff/` and `shared/`, never from `src/features/search/`.

1. Route and URL: `/hotel/:id?<query>`, where `:id` is `HotelSummary.id` (URL-encoded) and `<query>` is exactly `encodeSearch(state)` of the `/results` URL the door was opened from: `loc`, `lt`, `ln`, `in`, `out`, `rooms` always; `sort`, `stars`, `cur` when set (`pmax` and `name` dropped, amended 2026-11-21, owner UAT). 05 decodes it with `decodeSearch(params, todayIso)` to get `checkIn`, `checkOut`, `rooms` and `currency` for rooms and `createStay`, and builds the way back with `resultsHref(state)`.
2. Navigation state (`location.state`, read with `readHotelNavState`): `{ v: 1, searchId, searchStartedAt, hotelName, doorIndex }`. Present when opened from the hall or the list in this tab (it survives a reload of that tab); absent on a shared link, a new tab or a direct load, in which case 05 has no `searchId` and falls back to its own Check rates form search, prefilled from the decoded query (R05.8). 05 reads nothing else: no `sid` or `st` query parameter exists. `searchStartedAt` plus `SEARCH_LIFETIME_MS` is the expiry of R05.7.1. `hotelName` is the fallback heading of R05.1.5.
3. Door signal: `onDoorOpened(listener)` from `src/lib/handoff/door-signal.ts`. Emitted synchronously before navigation with `{ propertyId, searchId, hotelName, doorIndex, currency }`; `currency` is the search currency (`cur`, or `DEFAULT_CURRENCY` when absent), so 05's preload can request rooms before its route loads. `doorSideOf(doorIndex)` tells the walk-in which way to turn (even is left). The hall marks the opened door with `data-opening` on its leaf and draws nothing further; 05's walk-in draws its own copy of the door.
4. Return: "Back to the hall" in 05 calls `navigate(-1)` when `readHotelNavState(location.state)` is not null (it came from the hall in this tab), else `navigate(resultsHref(state))`. Either way `/results` finds the held run under `searchKey(state)` and restores the same hotels at `doorIndex` with focus on that hotel's option (R04.12.4), or shows the expiry notice and searches again (R04.12.6), or searches afresh when nothing is held.
5. Constant: `SEARCH_LIFETIME_MS` from `shared/search-lifetime.ts` (15 minutes, to verify on the portal).
6. 06 receives the search from 05 through `CreateStayInput.search` (checkIn, checkOut, rooms, currency). For its links back to a hotel it calls `hotelHref(propertyId, { checkIn, checkOut, rooms, currency })` with no location and no navigation state, so 05 opens on its Check rates form prefilled.
7. No `property_id` search path exists in 04. The property-limited search of R05.7.3 is the 05 spec's stopgap (partner-proxy R5.16 rejects `property_id`, owner rule).

## Dependencies

- Foundation: routes `/` and `/results` (unchanged), `apiFetch` and `ensureSession` in `src/lib/api/client.ts` (extended with `apiFetchResponse`), `useRouteAnnouncer`, `useCountdown`.
- Design system: `Button`, `Combobox`, `DatePicker`, `NumberInput`, `Select`, `Listbox`, `Progress`, `Field`, `Input`, `CostumeHeading`, `RakedText`, `Tally`, `drawableText`, `useFrightView`, `useFrightLevel`, `profileOf`, `useSound` with `door-knock`, tokens in `tokens.css` and `tokens.ts`. New: `src/components/checkbox.tsx` (lane 0 of this spec, a thin wrapper like the others) and `src/components/claw-marks.tsx` (lane 0, a scenery primitive built only on `RakedDrawing` and `tallyStrokes` from the design-system's raked modules; the design-system owner may adopt it).
- Partner proxy: `GET /api/places`, `POST /api/search`, `POST /api/search/stream`, schemas in `shared/schemas/`, `validateSearchRequest`, `SUPPORTED_CURRENCIES`. Fixture destinations `nd-fixture-429` and `nd-fixture-500`.

## Open questions

- WCAG 2.5.3 for the costume labels "Where" over "Destination" and for the hall Buttons without a small plain line. Test with speech input; `HallControls plainLines` and the label layout switch with one change each. Settled 2026-11-21 (coordinator, pending owner review): accessible names begin with the visible costume words; see Implementation notes.
- The Date Picker's range value is `null` until both ends are valid, so the check-in echo appears when the range is complete, not when the first end is chosen (R04.2.6 "when a check-in or check-out date is chosen"). Check during implementation whether the SDK exposes the pending start; if it does, echo it at once. As built 2026-11-21: the date echoes appear only once both dates are chosen.
- Whether the partner stream delivers every result or only a first page. The engine handles both (local reveal first, then `page` requests), and de-duplicates.
- `--nd-nail-size` (nail dot on the door plate) and breakpoint tokens do not exist. Nail: request in `docs/handoff/token-requests.md` with `TODO(token)`. Breakpoints cannot be custom properties inside media queries, so `48rem` is written in `hall.css` and `search-door.css` and named `NARROW_BELOW` in `hall-geometry.ts` for scripts.
- `ambient-hall` is not a `SoundCue` yet; the hall plays no ambient bed until the design-system spec adds it.
- How the hall stays on screen under the walk-in: settled by the 05 spec (its walk-in draws its own door).
- Brief 05 R05.7.3 searches with `locationType` `property_id`, which the partner proxy rejects (R5.16, owner rule). 04 has no `property_id` path; the 05 spec keeps its stopgap and records the owner decision.
- Owner review (coordinator 2026-11-20, mock fidelity): the figure's eyes at Witching Hour (the plan says "no faces"; built as two faint points of light only), "COME IN" (steering: scenery is never aimed at the guest in words), claw marks on door leaves (steering: no damage reads as part of a named hotel), the wall tallies bound to nights (a new data meaning for `Tally`), the mouth sconce, and the dying lamp, which stays unbuilt because a Lamp is progress ((amended 2026-11-21, owner UAT): built as a bare bulb that is not a Lamp). Each switches off with one change in `scenery-plan.ts` or `hall-scenery.tsx` if the owner declines it.
- `ClawMarks` is a new component in `src/components/` that the design-system spec did not list. It uses only that spec's `RakedDrawing` and `tallyStrokes`; the design-system owner may take it over.

## Implementation notes (2026-11-21)

What the build changed against this design, folded into the sections above. Items marked "owner review" wait for the owner's design review.

Lane 0 (tasks 0.1 to 0.10):

- `SearchState.currency` is typed `SupportedCurrency`, not `string` (Component 1).
- `ln` allows 1 to 200 code points (`MAX_LOCATION_NAME`), not 120, because place names run up to 200 (Component 1).
- `HotelSearch` gains `moreError` and `restoredDoor` (Component 6).
- `expectOutcome(key, clock?, timeoutMs?)` takes the whole clock or none, so a fake timer handle never reaches the real `clearTimeout` (Files).
- `encodeSearchParts(state: Partial<SearchState>)` is a new export of `search-url.ts`, used by `hotelHref` and `encodeSearch` (Component 1).
- `countText(0)` reads "0 hotels so far"; `foundText(0)` reads "No hotels found" (Files, R04.5.6, R04.8.7).
- Outside the lane: `src/components/listbox.tsx` re-exports `createListboxController`, `ListboxController` and `ListHighlightDetails`; `shared/currency.ts` gains `currencyExponent`, which `worker/partner/normalize.ts` also uses (Files).
- `ClawMarks` is drawn at `--nd-mark-4` in the hall (lane 0 started at `--nd-mark-3`, about 80 px; the mock's gouge is about 150 px) and uses the shared raked colours, not the mock's dark gouge (Scenery plan).
- Dismissed: hotel ids "." and ".." as a precondition here; the partner proxy should reject them at its boundary.

Coordinator decision (owner review), WCAG 2.5.3:

- Every costume control's accessible name is the visible costume words, then the plain meaning, for example "Knock, search hotels", because axe reported `label-content-name-mismatch` (serious). The plan had the name "Search hotels". Amended R04.1.1, R04.2.1, R04.4.1, R04.4.8, R04.4.9, R04.8.2, R04.10.4 and R04.11.4 (Key design decisions, Component 11, Component 12, Error Handling).

Lane A, search door (tasks 3.1 to 3.11; P04.5, P04.15 to P04.17):

- Names "Knock, search hotels", "Knock again, search again", "Walk the hall, show results"; field labels "Where, Destination" and "Cost under, Maximum total price" through the new `costume-label.tsx` (owner review). The price field was later removed (amended 2026-11-21, owner UAT). The door in place later lost "Knock again" and "Walk the hall" for the one Knock of `/` (amended 2026-11-22, owner ruling 2026-11-22: one button in place, same as the search door); "Knock again, search again" remains the notices' action.
- The heading at `/` reads "Night Desk Search hotels" on screen, with `aria-label="Night Desk, Search hotels"` (check in the final design review).
- Echo sizes follow the mock: destination glyphs `--nd-mark-3` wide and `--nd-mark-2` narrow, a long word scaled below the 40 px minimum; dates, tally and price at `--nd-mark-1`; the price field has no steppers; the date echoes appear only once both dates are chosen (Component 11, Open questions).
- `TODO(token)` for `--nd-nail-size` stays open (Open questions). The stepper names moved into `copy.ts` in the polish pass.
- Outside the lane: `copy.ts`, `copy.test.ts`, `shell.test.tsx`, `e2e/smoke.spec.ts`; new `costume-label.tsx` and `stepper-names.ts` (the latter later folded into `copy.ts`).

Lane B, engine and results page (tasks 1.1 to 1.13, 2.1 to 2.7, 5.1 to 5.3):

- Rows show "USD 412 total for 3 nights" (`hotelCopy.totalFor`) so the visible text matches the option's accessible name (Component 9, R04.7.2 example).
- A hotel cannot be opened until the stream's `searchId` has arrived (Component 7, R04.12.1).
- A sort or filter change skips the held run and searches afresh (Component 6).
- Fallback polling every 2 s start to start (`POLL_INTERVAL_MS`), not 1.5 s, which tripped `RL_SEARCH` (6 per 10 s); matches 05 lane D (Component 6, Algorithmic Pseudocode, Testing, R04.6.2).
- Session errors are announced in the live region through `sessionAnnouncements` in `copy.ts` (Component 8, Error Handling).
- Outside the lane: `shell.test.tsx`, `e2e/smoke.spec.ts`.

Polish pass:

- `POLL_INTERVAL_MS` 2000, `sessionAnnouncements` and the stepper names in `copy.ts`, the heading `aria-label` "Night Desk, Search hotels".

Owner UAT (amended 2026-11-21, owner UAT):

- The "Maximum total price" and "Hotel name contains" fields are removed from the door, with their copy, draft fields, errors, Knock reasons, raked echo and URL parameters (`pmax`, `name`). `SearchState.filter` holds `stars` only. The shared request schema and the Worker keep `filter.priceMax` and `filter.name` (05's property-limited search sends `filter.name`); `api-contract.md` is unchanged (R04.4.2, R04.8.2, R04.8.3, R04.8.5, R04.8.6, R04.8.9, P04.10, P04.15; Component 1, Component 3, Component 11).
- Focus or a click on a date input opens the calendar with focus left in the input (R04.2.8; Component 11, `StayDatesField`).
- Every field on the door is drawn as a bounded brass-edged box with a 52 px hit area, scoped to the door (R04.10.6; Visual design: the search door).
- An e2e test covers Back from the ledger to `/results` at Dusk (hall shown, list `sr-only`) and the list at Lights On (R04.12.8).
- The horizon has pixel minimums: `max(42%, 296px)` wide, `max(42%, 392px)` from 48rem to 75rem, `max(38%, 284px)` narrow (lower than the mock's 255 px) (Geometry).
- Open for the final polish, in the shell and not in this feature: the header dial wraps to three rows at 320 px; the route fallback is plain "Loading" text; the plate height against the sign at mid widths with a long destination.

Lane C, hall (tasks 4.1 to 4.12):

- `figureDepth` caps the far term at the hall's end (Scenery plan).
- A step of more than one door, or a step taken during a walk, is a cut (Visual design: the hall, Track).
- A long stay's wall tally is lowered so its gates still end on the wall (Scenery plan).
- The horizon pixel minimums above, wide and narrow.
- Claw marks at `--nd-mark-4` cross the panel moulding by about 10 px (Scenery plan).
- The flaky P03.26 (seed 901926348) seen again; it belongs to spec 03 and was fixed on `feat/p3-flaky` (exact BigInt minor-unit scaling).

Tasks left open: 5.3 (the Playwright performance marks; the 200-hotel component test is done) and the stretch tasks 6.1 to 6.4.
