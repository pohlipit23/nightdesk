# 04 - Front desk search

## Goal

Build the first two screens of the stay: the front desk (`/`) where a guest chooses destination, dates and party, and the results page (`/results`) where live hotels arrive under a neon VACANCY sign whose letters light with real search progress. Search state lives in the URL so results are shareable and survive a reload. Every costume element reports real data and has a plain accessible name.

## Out of scope

- Backend routes (brief 03) and themed components, dial and sound engine (brief 02).
- The hotel page, key rack and price breakdown (brief 05).
- Map view of results, except as the stretch item at the end.

## Requirements

Kiro: read the bundled UI SDK docs for Combobox, Date Picker, Number Input, Select and Listbox before coding. Use only the wrappers in `src/components/`.

### Story 1 - Destination
As a guest, I want to type a place and pick it from live suggestions.

- R04.1.1 THE SYSTEM SHALL render a Combobox with the label and accessible name "Destination".
- R04.1.2 WHEN the guest has typed 3 or more characters and paused for 250 ms THE SYSTEM SHALL call `GET /api/places` and abort any earlier unfinished request.
- R04.1.3 THE SYSTEM SHALL list at most 8 places and at most 4 hotels, in two labelled groups ("Places", "Hotels").
- R04.1.4 WHEN the guest selects a row THE SYSTEM SHALL store its `id`, `locationType` and display name as the search location.
- R04.1.5 IF the lookup returns no rows THEN THE SYSTEM SHALL show "No place by that name in our directory" inside the list.
- R04.1.6 IF the lookup fails THEN THE SYSTEM SHALL show an inline error under the field with a "Try again" action and keep the typed text.

### Story 2 - Stay dates
As a guest, I want to choose check-in and check-out in one control that refuses impossible stays.

- R04.2.1 THE SYSTEM SHALL render the Date Picker with `mode="range"`, the label "Stay dates", `startName="checkin"` and `endName="checkout"`.
- R04.2.2 THE SYSTEM SHALL set `min` to today, `max` to today plus 365 days, `minDays` to 1 and `maxDays` to 30.
- R04.2.3 THE SYSTEM SHALL show 2 months side by side (`months={2}`) at viewport widths of 768 px and above, and 1 month below.
- R04.2.4 WHEN both dates are valid THE SYSTEM SHALL show the night count next to the field ("3 nights").
- R04.2.5 IF a typed date is unparseable or outside the allowed range THEN THE SYSTEM SHALL show a Field error stating the allowed range and keep the search button disabled.

### Story 3 - Guests and rooms
As a guest, I want to say who is travelling, room by room.

- R04.3.1 THE SYSTEM SHALL render a Number Input "Rooms" (1 to 4, default 1) and, per room, Number Inputs "Adults in room N" (1 to 6, default 2) and "Children in room N" (0 to 4, default 0).
- R04.3.2 WHEN a room has children THE SYSTEM SHALL render one "Age of child M in room N" input (0 to 17) per child, required before search.
- R04.3.3 THE SYSTEM SHALL show a one-line summary such as "2 adults, 1 child, 1 room" that updates on every change.
- R04.3.4 WHEN the room count is lowered THE SYSTEM SHALL remove the highest-numbered rooms and keep the remaining rooms unchanged.

### Story 4 - Submit and URL state
As a guest, I want my search in the address bar so I can reload or share it.

- R04.4.1 THE SYSTEM SHALL render a Button with the accessible name "Search hotels" that is disabled, with the reason shown as text, until destination, dates and all child ages are valid.
- R04.4.2 WHEN the guest presses it THE SYSTEM SHALL navigate to `/results` with the query parameters `loc`, `lt`, `ln`, `in`, `out`, `rooms`, and optional `sort`, `stars`, `pmax`, `name`, `cur`.
- R04.4.3 THE SYSTEM SHALL encode rooms as adults, then an optional colon and comma-separated child ages, with rooms joined by underscores (example: `2_2:5,9` is two rooms, the second with children aged 5 and 9).
- R04.4.4 WHEN `/results` is opened with valid parameters THE SYSTEM SHALL start the search with no further input.
- R04.4.5 IF `/results` is opened with missing or invalid parameters THEN THE SYSTEM SHALL redirect to `/` with every valid value prefilled and an inline message naming what is missing.
- R04.4.6 THE Button `onClick` SHALL return a Promise that settles when the first results frame, an empty result or an error arrives.
- R04.4.7 THE SYSTEM SHALL show a compact, editable summary of the search at the top of `/results` that re-runs the search when changed.

### Story 5 - VACANCY sign
As a guest, I want to see honest search progress.

- R04.5.1 WHILE a search is running THE SYSTEM SHALL light `max(1, floor(progress * 7))` of the 7 letters of VACANCY, left to right.
- R04.5.2 THE SYSTEM SHALL never reduce the number of lit letters during one search.
- R04.5.3 WHEN the search completes with at least one hotel THE SYSTEM SHALL light all 7 letters steadily and play the `desk-bell` cue once.
- R04.5.4 WHEN the search completes with zero hotels THE SYSTEM SHALL show NO VACANCY and play no cue.
- R04.5.5 THE SYSTEM SHALL expose the sign as `role="progressbar"` with the accessible name "Search progress" and `aria-valuenow` equal to `round(progress * 100)`.
- R04.5.6 THE SYSTEM SHALL announce through one polite live region "Searching for hotels" at start and "N hotels found" or "No hotels found" at completion, and nothing in between.
- R04.5.7 WHILE the dial is at Lights On or motion is reduced THE SYSTEM SHALL switch letters on without flicker; at other levels flicker SHALL stay under 3 flashes per second.

### Story 6 - Streaming client
As a guest, I want results as soon as they exist, even if streaming is unavailable.

- R04.6.1 THE SYSTEM SHALL read `POST /api/search/stream` with fetch and a stream reader, appending hotels as `results` frames arrive and de-duplicating by hotel `id`.
- R04.6.2 IF the stream request fails before the first frame THEN THE SYSTEM SHALL fall back to `POST /api/search`, repeating the same request every 1.5 seconds while `progress < 1`.
- R04.6.3 IF no terminal frame or `progress = 1` arrives within 45 seconds THEN THE SYSTEM SHALL stop, keep any hotels already shown, and show a notice with a "Search again" action.
- R04.6.4 WHEN the guest leaves `/results` or changes the search THE SYSTEM SHALL abort the running request.
- R04.6.5 THE SYSTEM SHALL keep the `searchId` and the time the search started, for use by brief 05.

### Story 7 - Results list
As a guest, I want to compare hotels on what matters and open one.

- R04.7.1 THE SYSTEM SHALL render hotels in a UI SDK Listbox with the accessible name "Hotels", one option per hotel, in the order given by the current sort.
- R04.7.2 THE SYSTEM SHALL give each option a full-text label: name, stars, guest rating, total price with currency, and the cancellation line (example: "Hollow Pines Inn, 4 stars, rated 8.6 by 412 guests, 412 USD total for 3 nights, free cancellation until 29 Oct").
- R04.7.3 THE SYSTEM SHALL show per hotel: thumbnail (lazy loaded, `alt` equal to the hotel name), name, stars, guest rating with review count, total price for the stay with the night count, and either "Free cancellation until <date>" or "See cancellation terms".
- R04.7.4 WHEN the guest activates an option (click, Enter or Space) THE SYSTEM SHALL navigate to `/hotel/:id` carrying the search parameters, the `searchId` and the search start time; arrow keys SHALL only move the active option.
- R04.7.5 THE SYSTEM SHALL show 20 hotels at a time and a "Show more hotels" Button that requests the next page while `hasMore` is true.
- R04.7.6 WHILE hotels are still arriving THE SYSTEM SHALL show at most 4 skeleton rows marked `aria-hidden="true"`.
- R04.7.7 IF a hotel has no thumbnail or the image fails THEN THE SYSTEM SHALL show a neutral placeholder and keep the row usable.

Kiro: verify in the bundled docs that Listbox separates the active option from selection. If arrow keys select immediately, render the results as a list of Buttons with distinct labels ("View rooms at <hotel name>") instead.

### Story 8 - Sort and filters
As a guest, I want to narrow and order the list.

- R04.8.1 THE SYSTEM SHALL render a Select "Sort by" with Recommended, Price low to high, Price high to low, Stars, and Guest rating.
- R04.8.2 THE SYSTEM SHALL render filters "Stars" (3, 4, 5 as checkboxes), "Maximum total price" (Number Input) and "Hotel name contains" (text, 60 characters max).
- R04.8.3 WHEN sort or a filter changes THE SYSTEM SHALL update the URL, restart the search from page 1 and reset the sign.
- R04.8.4 IF the response lists `ignoredFilters` THEN THE SYSTEM SHALL show a notice naming each ignored filter.

### Story 9 - Empty and error states
As a guest, I want every dead end to tell me plainly what to do next.

- R04.9.1 WHEN a search returns zero hotels THE SYSTEM SHALL show "No rooms tonight" with the plain line "No hotels match this search" and actions "Change dates" and "Clear filters" (the second only when filters are set).
- R04.9.2 IF the search fails with `rate_limited` THEN THE SYSTEM SHALL show a live countdown from `retryAfter` and retry automatically once when it reaches zero.
- R04.9.3 IF the search fails with any other code THEN THE SYSTEM SHALL show the costume line and plain meaning from the error table, with a "Search again" Button, and keep the search summary editable.

### Stretch (only after briefs 05 and 06 are done, in this order)

- R04.S.1 Guest ghosts: next to the guests control, show one sheet ghost per adult and a smaller one per child, grouped by room, as `aria-hidden` decoration driven by the same state.
- R04.S.2 Moon almanac: show the moon phase for each night in the Date Picker calendar and mark Oct 31 and any Friday the 13th. Phase comes from a pure function `moonPhase(date): number` in 0 to 1 (synodic month 29.530588853 days from a fixed reference new moon). Phases are decoration with a text legend, never the only signal.
- R04.S.3 Fog map: plot results that have coordinates on a parchment-styled map and lift a fog overlay in step with `progress`. The Listbox remains the primary, accessible view.

## Design

### Files

```
src/features/search/FrontDesk.tsx, SearchForm.tsx, DestinationField.tsx, StayDatesField.tsx, GuestsField.tsx
src/features/search/ResultsPage.tsx, VacancySign.tsx, HotelList.tsx, HotelRow.tsx, SortAndFilters.tsx, SearchSummary.tsx
src/features/search/searchParams.ts     (encode, decode, validate URL state)
src/features/search/useHotelSearch.ts   (stream reader, polling fallback, timeout, abort)
src/features/search/vacancy.ts          (pure: progress -> lit letters)
src/lib/api/sse.ts                      (fetch-based SSE frame parser)
```

### Data shapes

```ts
export interface SearchState {
  location: { id: string; type: "place_id" | "city_code" | "airport_code" | "property_id"; name: string };
  checkIn: string; checkOut: string;                       // ISO dates
  rooms: { adults: number; children: number[] }[];
  sort?: "recommended" | "price_asc" | "price_desc" | "stars_desc" | "rating_desc";
  filter?: { stars?: number[]; priceMax?: number; name?: string };
  currency?: string;
}
export type SearchStatus = "idle" | "searching" | "complete" | "empty" | "timed_out" | "error";
export interface SearchRun {
  status: SearchStatus; searchId: string | null; startedAt: number | null;
  progress: number; hotels: HotelSummary[]; totalCount: number; hasMore: boolean;
  ignoredFilters: string[]; error: ApiError | null;
}
export function litLetters(progress: number, previous: number): number;   // 0..7, never below previous
```

### Search run

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> searching: valid URL state
  searching --> searching: results frame (append, progress up)
  searching --> complete: done, hotels > 0
  searching --> empty: done, hotels = 0
  searching --> timed_out: 45 s without done
  searching --> error: error frame or failed request
  error --> searching: retry or countdown elapsed
  timed_out --> searching: Search again
  complete --> searching: sort, filter or search changed
  empty --> searching: search changed
```

### Error handling

| Condition | What the guest sees in costume | Plain meaning | Recovery |
|---|---|---|---|
| Zero hotels | NO VACANCY sign, "No rooms tonight" | No hotels match this search | "Change dates", "Clear filters" |
| `rate_limited` | "The spirits are restless" with countdown | Too many searches right now | Automatic retry once at zero, then a Button |
| `partner_unavailable`, `partner_contract` | "The switchboard is silent" | The booking system is not reachable | "Search again" |
| `partner_timeout` or 45 s limit | "The line went quiet" | The search took too long | "Search again"; hotels already found stay visible |
| `invalid_request` | "The desk cannot read that" | A search detail is not valid | Redirect to `/` with the field marked |
| Stream fails before first frame | Nothing | Streaming unavailable | Silent fallback to polling |

## Non-functional

- First hotel visible within 500 ms of its frame arriving; typing in Destination stays responsive (input delay under 100 ms) while suggestions load.
- At most 1 places request in flight; at most 1 search in flight per page.
- The results page stays usable with 200 hotels loaded (list rendering under 16 ms per frame append; virtualize only if this is missed).
- Full keyboard path from Destination to opening a hotel; all states pass axe with zero serious or critical violations.

## Correctness properties

- P04.1 (R04.4.2 to R04.4.5) For any valid `SearchState`, `decode(encode(state))` equals `state`; for any query string, `decode` returns either a valid state or a list of invalid fields, and never throws.
- P04.2 (R04.5.1, R04.5.2) For any sequence of progress values in 0 to 1, the lit letter count is always 1 to 7 while searching and never decreases.
- P04.3 (R04.5.3, R04.5.4) For any completed run, the sign shows all 7 letters if and only if the hotel count is above zero, else NO VACANCY.
- P04.4 (R04.6.1) For any sequence of result frames with overlapping hotels, the list contains each hotel id exactly once and preserves first-arrival order within the current sort.
- P04.5 (R04.3.1, R04.3.4) For any sequence of room, adult and child edits, the resulting rooms always satisfy the limits, and lowering the room count never alters remaining rooms.
- P04.6 (R04.S.2, stretch) For any date, `moonPhase` is in 0 to 1, and two dates one synodic month apart differ in phase by less than 0.001.

## Dependencies

- Brief 01 (routes, API client), brief 02 (wrappers, dial, `desk-bell` cue), brief 03 (`/api/places`, `/api/search`, `/api/search/stream`, shared types).
- Brief 05 consumes the navigation contract in R04.7.4.

## Decisions already made (do not change)

- The VACANCY sign is driven by the real streaming search `progress`; NO VACANCY on empty results. Must-ship.
- Search results are rendered with UI SDK components (Listbox or Buttons with distinct labels), never as bare clickable divs.
- Async buttons return their Promise from `onClick`.
- Errors show "The spirits are restless" with a live countdown for 429 `Retry-After`.
- Hotels only, English only, no accounts. Never claim a real named hotel is haunted; invented hotel names appear only in fixtures.
- Guest ghosts, moon almanac and fog map are stretch items S2, S3 and S4, in that order.

## Open questions

- Which staging destinations reliably return refundable hotels, for the e2e and demo paths (plan section 9).
- Whether the partner accepts stays further out than 365 days or longer than 30 nights; R04.2.2 uses conservative limits (verify on the developer portal).
