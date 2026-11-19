# 04 - Front desk search

Revised 2026-11-19 by the owner for the design direction "The Residential Floor, raked" (see `.kiro/steering/night-desk-design.md` and the mockup at `docs/design/residential-floor-mockup.html`). The file name and every existing requirement ID are unchanged. Requirements whose text changed are marked (changed). Requirements added in this revision are marked (new).

## Goal

Build the first two scenes of the stay. The search door (`/`) is a door, close up, at the mouth of the hall, where a guest chooses destination, dates and party and sees them raked into the wood. The hall (`/results`) is a first-person corridor with one door per live hotel, where the lamp over a door comes on when that result arrives and walking is browsing. The hall is one view of the results list: the flat list is always in the DOM, and it is the whole presentation at Lights On. Search state lives in the URL so results are shareable and survive a reload. Every costume element reports real data and has a plain accessible name.

Routes are unchanged from the first version of this brief: `/` and `/results`, as registered by brief 01. The scene table in the steering file lists the hall under `/`. On that point this brief wins.

## Out of scope

- Backend routes (brief 03) and themed components, dial and sound engine (brief 02), including the `RakedText` and `Tally` components that draw raked marks.
- The hotel page, key rack and price breakdown (brief 05), including the walk-in transition (R05.9.1). This brief owns the hall up to the moment a door is opened, and the return to it.
- Map view of results, except as the stretch item at the end.

## Requirements

Kiro: read the bundled UI SDK docs for Combobox, Date Picker, Number Input, Select, Listbox and Progress before coding. Use only the wrappers in `src/components/`.

### Story 1 - Destination
As a guest, I want to type a place and pick it from live suggestions.

- R04.1.1 THE SYSTEM SHALL render a Combobox with the label and accessible name "Destination".
- R04.1.2 WHEN the guest has typed 3 or more characters and paused for 250 ms THE SYSTEM SHALL call `GET /api/places` and abort any earlier unfinished request.
- R04.1.3 THE SYSTEM SHALL list at most 8 places and at most 4 hotels, in two labelled groups ("Places", "Hotels").
- R04.1.4 WHEN the guest selects a row THE SYSTEM SHALL store its `id`, `locationType` and display name as the search location.
- R04.1.5 IF the lookup returns no rows THEN THE SYSTEM SHALL show "No place by that name in our directory" inside the list.
- R04.1.6 IF the lookup fails THEN THE SYSTEM SHALL show an inline error under the field with a "Try again" action and keep the typed text.
- R04.1.7 (new) THE SYSTEM SHALL draw the text currently in the Destination field above the field with the shared `RakedText` component, marked `aria-hidden="true"`. The field itself SHALL always show exactly what the guest typed, in plain type. IF the text is empty or longer than 12 characters THEN THE SYSTEM SHALL draw nothing and show the field alone.

### Story 2 - Stay dates
As a guest, I want to choose check-in and check-out in one control that refuses impossible stays.

- R04.2.1 THE SYSTEM SHALL render the Date Picker with `mode="range"`, the label "Stay dates", `startName="checkin"` and `endName="checkout"`.
- R04.2.2 THE SYSTEM SHALL set `min` to today, `max` to today plus 365 days, `minDays` to 1 and `maxDays` to 30.
- R04.2.3 THE SYSTEM SHALL show 2 months side by side (`months={2}`) at viewport widths of 768 px and above, and 1 month below.
- R04.2.4 WHEN both dates are valid THE SYSTEM SHALL show the night count next to the field ("3 nights").
- R04.2.5 IF a typed date is unparseable or outside the allowed range THEN THE SYSTEM SHALL show a Field error stating the allowed range and keep the search button disabled.
- R04.2.6 (new) WHEN a check-in or check-out date is chosen THE SYSTEM SHALL draw its day and month (example: "12 DEC") beside the Date Picker with `RakedText`, marked `aria-hidden="true"`. The Date Picker SHALL keep the full date, with the year, in type. The night count of R04.2.4 stays typeset.

### Story 3 - Guests and rooms
As a guest, I want to say who is travelling, room by room.

- R04.3.1 THE SYSTEM SHALL render a Number Input "Rooms" (1 to 4, default 1) and, per room, Number Inputs "Adults in room N" (1 to 6, default 2) and "Children in room N" (0 to 4, default 0).
- R04.3.2 WHEN a room has children THE SYSTEM SHALL render one "Age of child M in room N" input (0 to 17) per child, required before search.
- R04.3.3 THE SYSTEM SHALL show a one-line summary such as "2 adults, 1 child, 1 room" that updates on every change.
- R04.3.4 WHEN the room count is lowered THE SYSTEM SHALL remove the highest-numbered rooms and keep the remaining rooms unchanged.
- R04.3.5 (new) THE SYSTEM SHALL show the party as tally marks with the shared `Tally` component, one mark per guest (adults plus children, across all rooms), marked `aria-hidden="true"`, with the summary of R04.3.3 in type beside it.

### Story 4 - Submit and URL state
As a guest, I want my search in the address bar so I can reload or share it.

- R04.4.1 (changed) THE SYSTEM SHALL render a Button with the visible text "Knock" and the accessible name "Search hotels" that is disabled, with the reason shown as text, until destination, dates and all child ages are valid.
- R04.4.2 WHEN the guest presses it THE SYSTEM SHALL navigate to `/results` with the query parameters `loc`, `lt`, `ln`, `in`, `out`, `rooms`, and optional `sort`, `stars`, `pmax`, `name`, `cur`.
- R04.4.3 THE SYSTEM SHALL encode rooms as adults, then an optional colon and comma-separated child ages, with rooms joined by underscores (example: `2_2:5,9` is two rooms, the second with children aged 5 and 9).
- R04.4.4 (changed) WHEN `/results` is opened with valid parameters THE SYSTEM SHALL start the search with no further input, unless a run for the same search is held and has not expired (R04.12.4).
- R04.4.5 IF `/results` is opened with missing or invalid parameters THEN THE SYSTEM SHALL redirect to `/` with every valid value prefilled and an inline message naming what is missing.
- R04.4.6 THE Button `onClick` SHALL return a Promise that settles when the first results frame, an empty result or an error arrives.
- R04.4.7 (changed) THE SYSTEM SHALL show a brass plate at the top of `/results` with the search summary (place, dates, guests) and the count of R04.8.7, both in plain type. The plate SHALL be a Button with the accessible name "Change search and filters" that opens the search door in place (R04.10.3), where the search can be edited and run again. The summary and the count SHALL also reach assistive technology as the Button's description.
- R04.4.8 (new) WHILE the search door is shown from the hall THE SYSTEM SHALL give the search Button the visible text "Knock again" and the accessible name "Search again". WHEN it is pressed THE SYSTEM SHALL update the URL, run the search (also when nothing was changed) and show the hall. The rules of R04.4.1 and R04.4.6 apply to it.
- R04.4.9 (new) Wherever this brief names a "Search again" action on `/results` (R04.6.3, R04.9.3, R04.12.5) THE SYSTEM SHALL render it as a Button with the visible text "Knock again" and the accessible name "Search again".

### Story 5 - Lamps in the hall (changed; was the VACANCY sign)
As a guest, I want to see honest search progress.

- R04.5.1 (changed) WHILE a search is running THE SYSTEM SHALL light the lamp over a door when that door's result arrives. The number of lit lamps SHALL never exceed the number of results received.
- R04.5.2 (changed) THE SYSTEM SHALL never reduce the number of lit lamps during one search.
- R04.5.3 (changed) WHEN the search completes with at least one hotel THE SYSTEM SHALL show every lamp lit steadily and play the `door-knock` cue once.
- R04.5.4 (changed) WHEN the search completes with zero hotels THE SYSTEM SHALL show the themed line "Nobody answers" with the plain line "No hotels found for these dates.", draw no door and no lamp, and play no cue.
- R04.5.5 (changed) THE SYSTEM SHALL expose search progress as one element with `role="progressbar"`, the accessible name "Search progress" and `aria-valuenow` equal to `round(progress * 100)`, where `progress` is the real streamed value. The lamps are its picture and are `aria-hidden`.
- R04.5.6 THE SYSTEM SHALL announce through one polite live region "Searching for hotels" at start and "N hotels found" or "No hotels found" at completion, and nothing in between.
- R04.5.7 (changed) WHILE the dial is at Lights On or motion is reduced THE SYSTEM SHALL switch lamps on without flicker and SHALL show no ambient flicker; at other levels a lamp SHALL flash at most once per second (the limit in the steering file).
- R04.5.8 (new) THE SYSTEM SHALL take the lit lamp count from the pure function `litLamps` in `lamps.ts`. A lamp reports the search only. Lamps go out only when the search restarts (R04.8.3, R04.11.13).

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
- R04.7.8 (new) THE SYSTEM SHALL keep the list of R04.7.1 in the DOM and in the accessibility tree at every fright level, with the same hotels in the same order as the doors of the hall. It is what keyboard and screen reader users operate, and it is the visible presentation at Lights On (R04.13.1).
- R04.7.9 (new) THE SYSTEM SHALL show, in the list and in the hall, only the hotels the search returned. A hotel that a filter excludes never arrives (R04.8.5), so it has no option and no door.
- R04.7.10 (new) WHILE the hall is the visible presentation THE SYSTEM SHALL keep the current door and the list's active option the same hotel, in both directions, and SHALL draw the focus ring on the current door whenever focus is in the list, so that focus is never invisible.

Kiro: verify in the bundled docs that Listbox separates the active option from selection. If arrow keys select immediately, render the results as a list of Buttons with distinct labels ("View rooms at <hotel name>") instead. In that case read "active option" in this brief as "focused Button".

### Story 8 - Sort and filters
As a guest, I want to narrow and order the list.

- R04.8.1 THE SYSTEM SHALL render a Select "Sort by" with Recommended, Price low to high, Price high to low, Stars, and Guest rating.
- R04.8.2 THE SYSTEM SHALL render filters "Stars" (3, 4, 5 as checkboxes), "Maximum total price" (Number Input) and "Hotel name contains" (text, 60 characters max).
- R04.8.3 (changed) WHEN sort or a filter changes THE SYSTEM SHALL update the URL, restart the search from page 1 and put out every lamp.
- R04.8.4 IF the response lists `ignoredFilters` THEN THE SYSTEM SHALL show a notice naming each ignored filter.
- R04.8.5 (new) THE SYSTEM SHALL send the filters of R04.8.2 with the search request as `filter`, as the first version of this brief did, so that the partner applies them across its whole inventory. THE SYSTEM SHALL NOT filter received hotels in the browser.
- R04.8.6 (new) WHILE a filter is set THE SYSTEM SHALL offer a "Clear filters" action beside the filters. WHEN it is pressed THE SYSTEM SHALL remove every filter and restart the search as in R04.8.3.
- R04.8.7 (new) THE SYSTEM SHALL state the count in plain type on the brass plate and on the search door: "N hotels so far" while the search runs and "N hotels found" when it is complete. WHILE a filter is set the text SHALL end with "with your filters" (example: "4 hotels found with your filters").
- R04.8.8 (new) THE SYSTEM SHALL place the "Sort by" Select and the filters of R04.8.2 on the search door when it is shown from the hall (R04.10.3). They are the same controls at every fright level.
- R04.8.9 (new) WHEN a maximum total price is set THE SYSTEM SHALL draw it on the search door with `RakedText`, marked `aria-hidden="true"`, in the colour the steering file gives a filter that is switched on, with the currency and the words "whole stay" in type beside it. The Number Input SHALL keep the value in type. Stars and the hotel name text are typeset only.

### Story 9 - Empty and error states
As a guest, I want every dead end to tell me plainly what to do next.

- R04.9.1 (changed) WHEN a search returns zero hotels THE SYSTEM SHALL show "Nobody answers" with the plain line "No hotels found for these dates." (or "No hotels match these dates and filters." when filters are set) and the actions "Change dates", which opens the search door (R04.10.3) with focus on "Stay dates", and "Clear filters" (the second only when filters are set).
- R04.9.2 IF the search fails with `rate_limited` THEN THE SYSTEM SHALL show a live countdown from `retryAfter` and retry automatically once when it reaches zero.
- R04.9.3 (changed) IF the search fails with any other code THEN THE SYSTEM SHALL show the costume line and plain meaning from the error table, with a "Search again" Button, and keep the brass plate of R04.4.7 working.
- R04.9.4 (new) WHEN the guest presses "Clear filters" in the empty state of R04.9.1 THE SYSTEM SHALL behave as in R04.8.6.

### Story 10 - The search door (new)
As a guest, I want the search form to be the first door of the house, without it getting harder to fill in.

- R04.10.1 (new) THE SYSTEM SHALL present the form of Stories 1 to 4 as one door, close up, at the mouth of the hall. The fields, their rules, validation, URL state and submit behaviour are those of Stories 1 to 4. This story changes presentation and labels only.
- R04.10.2 (new) THE SYSTEM SHALL draw every raked value and tally with the shared `RakedText` and `Tally` components from `src/components/`, laid over or beside an ordinary control that keeps its own text, role and keyboard behaviour. THE SYSTEM SHALL NOT rake a label, an error, a count, the night count or the party summary.
- R04.10.3 (new) WHEN the guest presses the brass plate (R04.4.7) THE SYSTEM SHALL show the search door in place on `/results`, with the current search, sort and filters filled in, SHALL keep the current results and any running search, and SHALL move focus to the door's heading.
- R04.10.4 (new) WHILE the search door is shown from the hall THE SYSTEM SHALL render a Button with the visible text "Walk the hall" and the accessible name "Show results". WHEN it is pressed, or Escape is pressed, THE SYSTEM SHALL return to the hall without searching, discard unsent changes to destination, dates and party, keep the sort and filters as set, and return focus to the brass plate.
- R04.10.5 (new) THE SYSTEM SHALL show the count of R04.8.7 on the search door while it is shown from the hall, and SHALL announce a changed count through the live region of R04.5.6.

### Story 11 - The hall (new)
As a guest, I want to walk past the hotels one door at a time and open the one I like.

- R04.11.1 (new) THE SYSTEM SHALL render the results as a first-person corridor built with CSS 3D transforms: one door per received hotel, in the order of R04.7.1, alternating left and right with the first door on the left.
- R04.11.2 (new) THE SYSTEM SHALL hang a brass blade sign over each door showing, in type, the hotel name, "from <total>" for the whole stay, and "rated <overall>" when the result has a guest rating. THE SYSTEM SHALL show only fields the result has, SHALL format the total with `Intl.NumberFormat` in the search currency, and SHALL NOT show "rooms left" or any count the data does not contain.
- R04.11.3 (new) THE SYSTEM SHALL keep exactly one current door while the hall has doors. WHEN the first results of a search arrive it is the first door.
- R04.11.4 (new) THE SYSTEM SHALL render three Buttons: "Walk on" (accessible name "Next hotel"), "Step back" ("Previous hotel") and "Open the door" ("View this hotel"). "Walk on" SHALL move to the next door and "Step back" to the previous one. A Button with nowhere to go SHALL be disabled with the reason shown as text.
- R04.11.5 (new) WHEN the guest clicks or taps the scene THE SYSTEM SHALL: open the current door if the click is on it; walk to a further door if the click is on one; and walk on if the click is anywhere else. These pointer targets SHALL NOT be in the tab order. The Buttons and the list are the keyboard and screen reader path.
- R04.11.6 (new) At viewport widths below 768 px THE SYSTEM SHALL make the whole side of the view that the current door is on one tap target that opens that door, with a visible brass tag "Open door N".
- R04.11.7 (new) WHILE focus is on the scene or on one of its three Buttons, Arrow Up SHALL walk on and Arrow Down SHALL step back. Inside the list, arrow keys keep the behaviour of R04.7.4 and the hall follows (R04.7.10).
- R04.11.8 (new) THE SYSTEM SHALL show a status line in plain type that states the current door: "Door N of M. <name>, from <total>, rated <rating>". The rating part is left out when the result has none. Before the first result arrives it reads "Searching for hotels".
- R04.11.9 (new) WHEN the current door changes THE SYSTEM SHALL announce the status line through the live region of R04.5.6. An arriving result SHALL NOT cause an announcement. This is the only addition to the announcements of R04.5.6 while a search runs.
- R04.11.10 (new) THE SYSTEM SHALL draw a door only for a hotel in the current results. A filtered search has fewer doors. THE SYSTEM SHALL NOT draw a door that is papered over, boarded, dimmed or otherwise marked as hidden, sold out or unavailable.
- R04.11.11 (new) THE SYSTEM SHALL number doors from 1 in result order. The number in the status line (R04.11.8), on the tap tag (R04.11.6) and in the `DoorOpened` signal (R04.12.2, as a 0-based index) SHALL refer to the same door.
- R04.11.12 (new) WHILE `hasMore` is true and no door ahead can be walked to THE SYSTEM SHALL show the "Show more hotels" Button of R04.7.5 beside the three Buttons. New doors join the far end of the hall and the current door does not change.
- R04.11.13 (new) WHEN the search restarts (new search, or a sort or filter change under R04.8.3) THE SYSTEM SHALL empty the hall and start again at the mouth of it.
- R04.11.14 (new) THE SYSTEM SHALL NOT draw a door, a sign or a lamp for a hotel that has not arrived. Everything else in the hall that carries no data (the figure at the far end, the trail on the carpet, handprints and the like) is scenery and SHALL follow the scenery rules in the steering file.
- R04.11.15 (new) THE SYSTEM SHALL keep the 3D geometry numbers (segment depth, wall height, perspective, doors drawn ahead and behind) as named constants in `hallGeometry.ts` and nowhere else. This is the one exception to the token rule that the steering file allows. Colours, spacing, radii, fonts and durations in the hall still come from tokens.
- R04.11.16 (new) THE SYSTEM SHALL draw only the doors from `DOORS_BEHIND` (1) behind the current door to `DOORS_AHEAD` (8) ahead of it. The list of R04.7.1 is not limited this way.
- R04.11.17 (new) WHEN the hall is first shown for a search THE SYSTEM SHALL move focus to the `h1` of `/results`.

### Story 12 - Opening a door and coming back (new)
As a guest, I want to go through a door and find the hall as I left it when I come back.

- R04.12.1 (new) THE SYSTEM SHALL route every way of opening a hotel through one function: activating an option (R04.7.4), the "Open the door" Button, a click on the current door, and the side tap target.
- R04.12.2 (new) WHEN the guest opens a door THE SYSTEM SHALL, in this order and without waiting for anything: emit the `DoorOpened` signal with the property id, the search id, the hotel name and the door index; start navigation to `/hotel/:id` with the state of R04.7.4 plus the hotel name and the door index; and hand the picture over to the walk-in transition owned by brief 05 (R05.9.1). This brief draws no walk-in of its own.
- R04.12.3 (new) WHEN a door has been opened THE SYSTEM SHALL ignore further walking and opening in the hall until the guest returns.
- R04.12.4 (new) WHEN the guest opens a door THE SYSTEM SHALL hold in memory the run (hotels, `searchId`, start time, progress, `hasMore`) and the current door index, keyed by the search. WHEN `/results` is opened again for the same search (browser back, or "Back to the hall" in R05.9.3) and the held run has not expired THE SYSTEM SHALL restore the same hotels in the same order at the same door without a search request, and SHALL move focus to that door's control. That control is the hotel's option in the list of R04.7.1.
- R04.12.5 (new) IF the search was still running when the door was opened (it was aborted under R04.6.4) THEN on return THE SYSTEM SHALL show the hotels received so far, SHALL NOT resume by itself, and SHALL show "The rest of the hall is dark" with the plain line "The search stopped when you opened a door" and a "Search again" action.
- R04.12.6 (new) IF the held run is older than the search lifetime used by R05.7.1 THEN THE SYSTEM SHALL discard it, show "The night has moved on" with the plain line "These prices have expired. Searching again.", start the search as in R04.4.4, and move focus to the `h1`.
- R04.12.7 (new) THE SYSTEM SHALL restore the hall at the held door with a cut. It SHALL NOT replay a walk from the first door.

### Story 13 - Lights On and reduced motion (new)
As a guest who wants a plain results page, I want the same search with the house switched off.

- R04.13.1 (new) WHILE the fright dial is at Lights On THE SYSTEM SHALL NOT render the hall. It SHALL show the list of R04.7.1 as the visible presentation, a plain Progress bar for R04.5.5, every search value typeset with no raked mark and no tally, and no scenery. The fields, list, sort, filters, brass plate Button and their data are the same.
- R04.13.2 (new) WHILE `prefers-reduced-motion: reduce` applies and the dial is at Dusk or Witching Hour THE SYSTEM SHALL keep the hall, replace walking with a cut, switch lamps on without flicker, show raked marks without drawing them stroke by stroke, and run no ambient motion.
- R04.13.3 (new) WHEN the dial changes THE SYSTEM SHALL keep the results, the current door and active option, the sort, the filters and the form values, and SHALL NOT run a search.
- R04.13.4 (new) THE SYSTEM SHALL decide between the hall and the visible list in one place, from the presentation flag that brief 02 exposes. Motion differences come from tokens, not from a branch on the level.

### Stretch (only after briefs 05 and 06 are done, in this order)

- R04.S.1 Guest ghosts: next to the guests control, show one sheet ghost per adult and a smaller one per child, grouped by room, as `aria-hidden` decoration driven by the same state.
- R04.S.2 Moon almanac: show the moon phase for each night in the Date Picker calendar and mark Oct 31 and any Friday the 13th. Phase comes from a pure function `moonPhase(date): number` in 0 to 1 (synodic month 29.530588853 days from a fixed reference new moon). Phases are decoration with a text legend, never the only signal.
- R04.S.3 Fog map: plot results that have coordinates on a parchment-styled map and lift a fog overlay in step with `progress`. The Listbox remains the primary, accessible view.

Note added 2026-11-19: the tally marks of R04.3.5 are the must-ship picture of the party. Guest ghosts, if they are built, are extra, follow the scenery rules in the steering file and are absent at Lights On.

## Design

### Files

```
src/features/search/SearchDoor.tsx, SearchForm.tsx, DestinationField.tsx, StayDatesField.tsx, GuestsField.tsx
src/features/search/ResultsPage.tsx, HotelList.tsx, HotelRow.tsx, SortAndFilters.tsx, BrassPlate.tsx, SearchProgress.tsx
src/features/search/Hall.tsx, HallDoor.tsx, BladeSign.tsx, HallControls.tsx, HallScenery.tsx
src/features/search/hallGeometry.ts     (the only home of the 3D numbers, DOORS_AHEAD, DOORS_BEHIND, doorSide)
src/features/search/lamps.ts            (pure: results received -> lit lamps)
src/features/search/doors.ts            (pure: toDoors, nextDoor, previousDoor, visibleDoors)
src/features/search/doorSignal.ts       (DoorOpened type, emit and subscribe; read by brief 05)
src/features/search/heldRun.ts          (in-memory hold and restore of a run and its current door)
src/features/search/searchParams.ts     (encode, decode, validate URL state)
src/features/search/useHotelSearch.ts   (stream reader, polling fallback, timeout, abort)
src/lib/api/sse.ts                      (fetch-based SSE frame parser)
```

Renamed from the first version of this brief: `FrontDesk` is now `SearchDoor`, `SearchSummary` is `BrassPlate`, `vacancy.ts` is `lamps.ts`. `VacancySign` is gone; `Hall`, `SearchProgress` and `lamps.ts` take over its job. `RakedText` and `Tally` come from `src/components/` (brief 02).

`Hall` is a picture of the same state that `HotelList` renders. It holds no hotel data of its own. `ResultsPage` owns the current door, passes it to both, and is the one place that chooses between the hall and the visible list (R04.13.4).

### Scenes

```mermaid
flowchart LR
  D["Search door at /"] -->|Knock| H["Hall at /results"]
  H -->|brass plate| E["Search door, in place"]
  E -->|Walk the hall, Escape| H
  E -->|Knock again| H
  H -->|Open the door| R["Room door, brief 05"]
  R -->|Back to the hall, browser back| H
```

### Layout

Wide screens: the hall fills the view. The brass plate sits at the top centre. The status line and the three Buttons sit along the bottom edge. Blade signs hang into the corridor so the near ones can be read from where the guest stands.

Narrow screens (below 768 px): the corridor narrows and the doors still alternate. The brass plate becomes a strip across the top so it never covers a door sign. The three Buttons sit along the bottom edge. The side of the view that the current door is on is one tap target with the tag "Open door N" (R04.11.6).

Lights On: no hall. Brass plate Button, plain Progress bar, then the list.

### Data shapes

```ts
export interface SearchState {
  location: { id: string; type: "place_id" | "city_code" | "airport_code" | "property_id"; name: string };
  checkIn: string; checkOut: string;                       // ISO dates
  rooms: { adults: number; children: number[] }[];
  sort?: "recommended" | "price_asc" | "price_desc" | "stars_desc" | "rating_desc";
  filter?: { stars?: number[]; priceMax?: number; name?: string };   // sent with the request (R04.8.5)
  currency?: string;
}
export type SearchStatus = "idle" | "searching" | "complete" | "empty" | "timed_out" | "stopped" | "error";
export interface SearchRun {
  status: SearchStatus; searchId: string | null; startedAt: number | null;
  progress: number; hotels: HotelSummary[]; totalCount: number; hasMore: boolean;
  ignoredFilters: string[]; error: ApiError | null;
}
export function litLamps(received: number, previous: number): number;     // never below previous, never above received
export interface Door {
  index: number;                                           // 0-based; shown to the guest as index + 1
  side: "left" | "right";                                  // doorSide(index): even index is left
  hotel: HotelSummary;
  lampLit: boolean;
}
export function toDoors(hotels: HotelSummary[], lit: number): Door[];          // same hotels, same order
export function nextDoor(doors: Door[], current: number): number | null;       // current + 1, or null at the far end
export function previousDoor(doors: Door[], current: number): number | null;   // current - 1, or null at the first door
export function visibleDoors(doors: Door[], current: number): Door[];          // DOORS_BEHIND behind to DOORS_AHEAD ahead
export interface DoorOpened { propertyId: string; searchId: string; hotelName: string; doorIndex: number }
export function emitDoorOpened(signal: DoorOpened): void;
export function onDoorOpened(listener: (signal: DoorOpened) => void): () => void;   // returns unsubscribe
export interface HeldRun { key: string; run: SearchRun; currentDoor: number }
export function searchKey(state: SearchState): string;    // encode(state), filters included, since a filter change is a new search
```

### Search run

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> searching: valid URL state, no held run
  idle --> complete: held run restored
  idle --> stopped: held run restored, was still searching
  searching --> searching: results frame (append, lamps on, progress up)
  searching --> complete: done, hotels > 0
  searching --> empty: done, hotels = 0
  searching --> timed_out: 45 s without done
  searching --> error: error frame or failed request
  searching --> stopped: guest opened a door
  error --> searching: retry or countdown elapsed
  timed_out --> searching: Knock again
  stopped --> searching: Knock again
  complete --> searching: sort, filter or search changed
  empty --> searching: filter or search changed
```

### Error handling

| Condition | What the guest sees in costume | Plain meaning | Recovery |
|---|---|---|---|
| Zero hotels | "Nobody answers" | No hotels found for these dates, or no hotels match these dates and filters | "Change dates", "Clear filters" |
| `rate_limited` | "The spirits are restless" with countdown | Too many searches right now | Automatic retry once at zero, then a Button |
| `partner_unavailable`, `partner_contract` | "The switchboard is silent" | The booking system is not reachable | "Knock again" (Search again) |
| `partner_timeout` or 45 s limit | "The line went quiet" | The search took too long | "Knock again" (Search again); hotels already found keep their doors |
| `invalid_request` | "The desk cannot read that" | A search detail is not valid | Redirect to `/` with the field marked |
| Stream fails before first frame | Nothing | Streaming unavailable | Silent fallback to polling |
| Search stopped because a door was opened | "The rest of the hall is dark" | The search stopped when you opened a door | "Knock again" (Search again) |
| Held search expired on return | "The night has moved on" | These prices have expired | The search runs again by itself |

## Non-functional

- First hotel visible within 500 ms of its frame arriving; typing in Destination stays responsive (input delay under 100 ms) while suggestions load.
- At most 1 places request in flight; at most 1 search in flight per page.
- The results page stays usable with 200 hotels loaded (list rendering under 16 ms per frame append; virtualize only if this is missed).
- Full keyboard path from Destination to opening a hotel; all states pass axe with zero serious or critical violations.
- (new) The keyboard path and the axe result hold at every fright level, with the hall shown and with the list shown.
- (new) The hall stays usable on a mid-range phone. It draws only doors within a fixed distance of the guest (8 ahead and 1 behind, R04.11.16) and animates transforms and opacity only.
- (new) Walking starts within 100 ms of the press, click or key.
- (new) A raked value reserves its box before it is drawn, so drawing causes no layout shift, and drawing makes no network request.
- (new) Restoring a held run on return makes no search request and shows the hall within 300 ms.

## Correctness properties

- P04.1 (R04.4.2 to R04.4.5) For any valid `SearchState`, `decode(encode(state))` equals `state`; for any query string, `decode` returns either a valid state or a list of invalid fields, and never throws.
- P04.2 (changed; R04.5.1, R04.5.2) For any sequence of result frames in one search, the lit lamp count never decreases.
- P04.3 (changed; R04.5.3, R04.5.4) For any completed run, every lamp is lit and the `door-knock` cue plays exactly once if and only if the hotel count is above zero; else there is no door, no lamp and no cue, and "Nobody answers" is shown.
- P04.4 (R04.6.1) For any sequence of result frames with overlapping hotels, the list contains each hotel id exactly once and preserves first-arrival order within the current sort.
- P04.5 (R04.3.1, R04.3.4) For any sequence of room, adult and child edits, the resulting rooms always satisfy the limits, and lowering the room count never alters remaining rooms.
- P04.6 (R04.S.2, stretch) For any date, `moonPhase` is in 0 to 1, and two dates one synodic month apart differ in phase by less than 0.001.
- P04.7 (new; R04.5.1, R04.5.8) For any sequence of result frames in one search, the lit lamp count never exceeds the number of results received, and equals it when the run is complete.
- P04.8 (new; R04.11.4) For any list of doors and any current door, `nextDoor` returns the next index or null at the far end, and `previousDoor` returns the previous index or null at the first door. Neither ever returns an index outside the list.
- P04.9 (new; R04.7.8, R04.7.9) For any run, the flat list and `toDoors` contain the same hotel ids in the same order, and neither contains a hotel the run did not return.
- P04.10 (new; R04.8.5) For any `SearchState`, the search request carries exactly the filter values of the state, and carries no `filter` field when the state has none.
- P04.11 (new; R04.11.16) For any list of doors and any current door, `visibleDoors` contains the current door, is contiguous, and holds at most `DOORS_BEHIND + 1 + DOORS_AHEAD` doors.
- P04.12 (new; R04.12.4) For any run and current door, holding and then restoring gives the same hotel ids in the same order and the same current door.

## Dependencies

- Brief 01 (routes, API client), brief 02 (wrappers, dial, `door-knock` cue), brief 03 (`/api/places`, `/api/search`, `/api/search/stream`, shared types). (changed: the cue was `desk-bell`.)
- Brief 05 consumes the navigation contract in R04.7.4.
- (new) Brief 05 also consumes the `DoorOpened` signal (R04.12.2) to start its walk-in (R05.9.1), and relies on the return of R04.12.4 for R05.9.3. Brief 05 owns both transitions.
- (new) Brief 02 must supply `RakedText`, `Tally`, the Progress wrapper, the fright level as a presentation flag, and the cue ids `door-knock`, `key-jingle`, `pen-scratch` and `ambient-hall`. Fright dial values are `lights-on`, `dusk` and `witching-hour`. Brief 02 is being revised at the same time; check these names against it before coding.

## Decisions already made (do not change)

- The VACANCY sign is driven by the real streaming search `progress`; NO VACANCY on empty results. Must-ship. (Amended 2026-11-19 by the owner: search progress is now shown by the lamps in the hall, one per result, with the same real streamed value behind it. The VACANCY sign is retired.)
- Search results are rendered with UI SDK components (Listbox or Buttons with distinct labels), never as bare clickable divs.
- Async buttons return their Promise from `onClick`.
- Errors show "The spirits are restless" with a live countdown for 429 `Retry-After`.
- Hotels only, English only, no accounts. Never claim a real named hotel is haunted; invented hotel names appear only in fixtures.
- Guest ghosts, moon almanac and fog map are stretch items S2, S3 and S4, in that order.
- (Added 2026-11-19 by the owner) The hall is the results view: a first-person corridor with one door per hotel, where walking is browsing. The flat list is always present with the same hotels and the same controls, and it is the visible presentation at Lights On.
- (Added 2026-11-19 by the owner) The search form is a door. The destination, the dates and the price ceiling are raked into it and guests are tally marks. Each raked value echoes an ordinary control that shows the same value in type.
- (Added 2026-11-19 by the owner) Filters are applied by the partner API, as before, so they search the whole inventory. A filtered search has fewer doors. There are no papered-over doors; that idea from the mockup was dropped.

## Open questions

- Which staging destinations reliably return refundable hotels, for the e2e and demo paths (plan section 9).
- Whether the partner accepts stays further out than 365 days or longer than 30 nights; R04.2.2 uses conservative limits (verify on the developer portal).
- (new) The mockup shows a guest rating filter, a breakfast filter and papered-over doors for filtered hotels. None of the three is in this brief. It keeps the three filters of R04.8.2, sent to the partner. `HotelSummary` has no board basis, so a breakfast filter has no data behind it.
- (new) How the hall stays on screen under the walk-in transition while the route changes (a shared layout, a view transition, or `WalkIn` drawing its own copy of the door). Brief 05 owns the transition; agree the mechanism before building either side.
- (new) R04.7.10 keeps focus visible by drawing the ring on the current door while the list has focus. Test it with a keyboard and a screen reader. If it does not hold up, show the list itself while it has focus.
- (new) Several Buttons have visible costume text and a different accessible name ("Knock" and "Search hotels"). Check this against WCAG 2.5.3 (label in name) for speech input. If it fails, show the plain meaning as small visible text inside the Button, as the mockup does.
- (new) What `RakedText` does with a space, a hyphen or another character it cannot draw (brief 02). Until that is settled, R04.1.7 passes the field text as it is.
- (new) The search lifetime behind R04.12.6 is the 15 minutes assumed by R05.7.1. Use one shared constant and verify the real value on the developer portal.
