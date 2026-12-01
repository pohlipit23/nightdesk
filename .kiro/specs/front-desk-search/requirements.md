# Requirements Document

## Introduction

Front desk search is the first two scenes of the stay in Night Desk: the search door at `/` and the hall at `/results`. The search door is a door, close up, at the mouth of the hall, where a guest chooses destination, dates, party, sort and filters, and sees destination and dates raked into the wood and the party drawn as tally marks (price ceiling dropped from the door; amended 2026-11-21, owner UAT). The hall is a first-person corridor with one door per live hotel, where the lamp over a door comes on when that result arrives and walking is browsing. The hall is one view of the results list. The flat list is always in the DOM, is the keyboard and screen reader path at every fright level, and is the whole presentation at Lights On. Search state lives in the URL, so a search can be shared and survives a reload. Opening a door hands over to the hotel page (brief 05) and returning restores the hall as the guest left it.

Source brief: `docs/handoff/04-front-desk-search.md`. Requirement IDs `R04.x.y` and property IDs `P04.x` from the brief are kept. A criterion marked (changed) or (new) in the brief keeps that history in the brief; this document does not repeat the markers.

Out of scope: backend routes (partner-proxy spec), the shared components `RakedText`, `Tally`, the Progress wrapper, the dial and the sound engine (design-system spec), the hotel page, key rack and price breakdown (brief 05, including the walk-in transition, R05.9.1), and a map of results except as the stretch in Requirement 14. Phase 2 features are not built here. Briefs 05 and 06 have their own specs (`property-and-key-rack`, `guest-ledger-and-payment-page`) and are not started by this spec.

Reconciliation with the code and specs as they stand on 2026-11-20 (these decisions bind the design):

- Search location types are `place_id`, `city_code` and `airport_code` only. The brief's `property_id` is dropped because partner-proxy R5.16 rejects it (owner rule). Hotels listed in the Destination suggestions are searched by their place id. This spec has no `property_id` path of any kind; the property-limited search of brief 05 (R05.7.3) is the 05 spec's, with its own stopgap.
- `GET /api/places` returns `{ places }` only, each with `id`, `name` and `locationType`. The brief's two labelled groups ("Places", "Hotels") are therefore built only from the groups the response supports. The grouping rule is in Requirement 1.
- `searchId` is bound to the session by the Worker. The SPA passes it back exactly as received.
- `filter.priceMax` is the whole-stay price for all rooms together, in major units of the search currency. (amended 2026-11-21, owner UAT) The search door no longer offers a price ceiling or a hotel name filter, so the SPA's door never sends `filter.priceMax` or `filter.name`. Both stay in the shared request schema and the Worker; `filter.name` is still sent by the 05 spec's property-limited search (05 OQ1 stopgap).
- A stream `results` frame carries `progress` only when the partner provides it. The stream `meta` frame carries `searchId`. `done` carries `totalCount`.
- `SoundCue` in `src/sound/sound-state.ts` currently lists `door-knock`, `key-jingle` and `pen-scratch`. The cue id `ambient-hall` named by the brief and `copy-voice.md` does not exist yet. This spec does not edit the sound engine. The ambient bed is a design-system dependency noted in Open items.
- The search lifetime of 15 minutes (plan section on offers living minutes, and R05.7.1) has no shared constant yet. This spec adds `SEARCH_LIFETIME_MS` in `shared/` and brief 05 reuses it.
- `src/features/search/index.tsx` and `src/features/search/results-page.tsx` exist as placeholders and are replaced. Routes are already registered by the foundation spec and are not changed.
- File names follow the kebab-case rule of `structure.md`. The brief's `hallGeometry.ts`, `doorSignal.ts`, `heldRun.ts`, `searchParams.ts` and `useHotelSearch.ts` are `hall-geometry.ts`, `door-signal.ts`, `held-run.ts`, `search-url.ts` and `use-hotel-search.ts`. Where a criterion below names `hallGeometry.ts`, it means `hall-geometry.ts`.
- Features do not import from each other, and brief 05 reads the door signal, the URL encoding and the navigation state. Those three modules therefore live in `src/lib/handoff/`, not in `src/features/search/`. This is a deviation from brief 04, which places the door signal and the URL encoding in `features/search`; the structure rule wins (coordinator 2026-11-20).
- The hand-over to brief 05 is decided (coordinator 2026-11-20): `/hotel/:id?<exact /results query>` with the navigation state `HotelNavState` `{ v: 1, searchId, searchStartedAt, hotelName, doorIndex }`. The `searchId` never goes in a URL. The Door_Signal also carries the search currency so brief 05 can request rooms before its route loads.
- The installed UI SDK Listbox separates the highlighted option from selection when `activation="manual"` is set, so the Hotel_List is a Listbox, not a list of Buttons (criterion 7.16 does not apply).
- `RakedText` drops characters it cannot draw (anything other than A to Z, 0 to 9, plus and space, after accents are removed) and reads motion from `useFrightView()`. Both open questions of the brief on `RakedText` are settled by the design-system code.
- The Date Picker counts both endpoints in `minDays` and `maxDays`, and `Tally` draws at most 20 marks (`MAX_TALLY_MARKS`) and shows the count in type above that. Criteria 2.2 and 3.9 state the resulting values.

Constraints from workspace steering that apply to every requirement below:

- Only `src/lib/api/` calls `fetch`. The SSE reader lives there; features use its typed functions.
- Features do not import from each other. `src/` never imports from `worker/`. Shared schemas come from `shared/`.
- Only `RakedText` and `Tally` draw raked marks. No feature draws its own. Claw marks on hall doors are Scenery drawn by `ClawMarks` (`src/components/claw-marks.tsx`), a primitive of the same family built only on `raked-drawing.tsx`.
- Colours, spacing, radii, fonts and durations come from tokens. The 3D geometry numbers are the one exception and live only in `hallGeometry.ts`.
- Partner text (hotel names, addresses) renders as text, never as HTML.
- Tests run with `FIXTURE_MODE="true"`, with an injected clock and seeded fast-check runs. No test calls the live partner API.
- Copy follows `copy-voice.md`: dry, exact, no exclamation marks, plain meaning always present, errors state the fact then the next step.

## Glossary

- **Night_Desk**: The application. Always two words, capitalised.
- **Search_Door**: The search form scene, presented as a door. Shown at `/` and, on request, in place on `/results`.
- **Hall**: The first-person corridor view of the current results, one Door per received hotel.
- **Door**: One hotel in the Hall, with a Blade_Sign and a Lamp. Numbered from 1 in result order for the guest and from 0 in code.
- **Blade_Sign**: The brass sign over a Door that shows hotel name, total for the whole stay and guest rating.
- **Lamp**: The light over a Door. One Lamp per received hotel. Lamps are the picture of search progress.
- **Current_Door**: The single Door the guest stands at. Exactly one exists while the Hall has Doors.
- **Hotel_List**: The UI SDK Listbox named "Hotels", one option per hotel. Always in the DOM. The visible presentation at Lights On.
- **Brass_Plate**: The Button at the top of `/results` that carries the search summary and the count and opens the Search_Door in place.
- **Status_Line**: The plain-type line that states the Current_Door, for example "Door 2 of 9. Hollow Pines Inn, from 412 USD, rated 8.6".
- **Live_Region**: The one polite live region that announces search start, completion, the Current_Door changes and a changed count.
- **Search_State**: The guest's search: location, check-in and check-out dates, rooms, optional sort, optional filter, optional currency.
- **Search_Key**: The string produced by `searchKey(state)`, the URL encoding of a Search_State with filters included.
- **Search_Run**: The record of one search: status, `searchId`, start time, progress, hotels, `totalCount`, `hasMore`, `ignoredFilters` and error.
- **Held_Run**: A Search_Run plus the Current_Door index, kept in memory under a Search_Key when a Door is opened.
- **Search_Lifetime**: The constant `SEARCH_LIFETIME_MS`, 15 minutes, after which a searchId and its prices are treated as expired.
- **Search_Stream_Client**: The code in `src/lib/api/` that reads `POST /api/search/stream` with fetch and a stream reader, and its polling fallback over `POST /api/search`.
- **SSE_Parser**: The function in `src/lib/api/sse.ts` that turns stream bytes into frames.
- **Raked_Echo**: A value drawn with `RakedText` or `Tally` beside or over an ordinary control. Marked `aria-hidden="true"`. The control keeps the same value in plain type.
- **Door_Signal**: The `DoorOpened` event emitted when a guest opens a Door, read by brief 05.
- **Fright_Level**: One of `lights-on`, `dusk`, `witching-hour`, set by the fright dial.
- **Presentation_Flag**: The `presentation` value (`plain` or `full`) from `useFrightView()` in `src/theme/fright.ts`.
- **Reduced_Motion**: The state where `prefers-reduced-motion: reduce` applies. The `motion` value of `useFrightView()` is `reduced`. (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded. The operating system's reduced-motion setting is ignored; motion follows the level alone and only Lights On has the motion-free profile. See ui-redesign R07.1.3 and R07.1.5.)
- **Hotel_Summary**: The normalized search result for one hotel, defined in `shared/schemas/search.ts`.
- **Api_Error**: The error body `{ code, message, retryAfter?, correlationId }` defined in `shared/errors.ts`.
- **Scenery**: Any picture in the Hall that carries no data. Follows the scenery rules in `night-desk-design.md`.

## Requirements

### Requirement 1: Destination

**User Story:** As a guest, I want to type a place and pick it from live suggestions, so that I search the right destination.

#### Acceptance Criteria

1. THE Search_Door SHALL render a Combobox with the plain label "Destination" under the costume line "Where", and the accessible name "Where, Destination" (visible costume word first, then the plain meaning, for WCAG 2.5.3). (amended 2026-11-21; owner review) [R04.1.1]
2. WHEN the guest has typed 3 or more characters and then typed nothing further for 250 ms, THE Search_Door SHALL call `GET /api/places` with the typed text, abort any earlier unfinished places request, and discard any response that belongs to an aborted request. [R04.1.2]
3. THE Search_Door SHALL list at most 8 places and at most 4 hotels (12 rows in total), in labelled groups "Places" and "Hotels" shown in that order, keep the order in which the response returned the rows within each group, and SHALL show a group only when the response contains rows for that group. The response lists destinations only, one row per city, as the easygds-demo-site search widget does: `GET /api/places` keeps a country, an airport, an `administrative_area_level_3` or `_4` area, or a `city` or `multi_city_vicinity` row (the partner has no types parameter, so the Worker filters on the row's `type`) and drops points of interest, stations, neighborhoods and high-level regions (a live hotel search on those found no hotels); drops a row whose own name does not match the typed text, such as a parent region that only contains it; merges a city, its vicinity and its airport (same city code, or the same full name and country) and a country that shares a name with a city of that country ("Singapore") into the one row the search should use (a city beats an airport and a country, then the partner's earlier row wins; an airport that joins no city is dropped unless nothing else is left); orders the rows by name equal to the text, then starting with it, then the partner's popularity (`popular_score`), then country, level 3, level 4, then the partner's order; cuts to 8 after that, so a city is never listed twice; and keeps the same name in different countries or regions ("London, Ohio" and "London, Kentucky") apart. The answer is cached under a versioned key. (amended 2026-11-22, autocomplete dedupe) [R04.1.3]
4. WHEN the guest selects a row, THE Search_Door SHALL store the row's `id`, `locationType` and display name as the search location, put the display name in the field, and close the list. [R04.1.4]
5. IF the places lookup returns no rows, THEN THE Search_Door SHALL show "No place by that name in our directory" inside the list and SHALL show no "Places" or "Hotels" group. [R04.1.5]
6. IF the places lookup fails for a reason other than being aborted by a newer request, THEN THE Search_Door SHALL show an inline error under the field with a message stating that the places lookup failed, SHALL show a "Try again" action that repeats the lookup with the text currently in the field, and SHALL keep the typed text and any stored search location. [R04.1.6]
7. WHILE the Fright_Level is not `lights-on` and the Destination field holds 1 to 12 characters, THE Search_Door SHALL draw that text above the field with `RakedText`, marked `aria-hidden="true"`, while the field keeps showing exactly what the guest typed in plain type. [R04.1.7]
8. IF the Destination field is empty or holds more than 12 characters, THEN THE Search_Door SHALL draw no Raked_Echo and show the field alone. [R04.1.7]
9. WHILE the Fright_Level is `lights-on`, THE Search_Door SHALL draw no Raked_Echo for Destination. [R04.13.1]
10. IF the guest has typed fewer than 3 characters, THEN THE Search_Door SHALL send no places request, abort any unfinished places request, and keep the list closed. [R04.1.2]
11. WHEN the guest changes the text in the Destination field after selecting a row, THE Search_Door SHALL clear the stored search location, so that a search cannot start until the guest selects a row again. [R04.1.4]
12. WHILE a places request has been in flight for 2 seconds (`PLACES_SLOW_MS`) without an answer, THE Search_Door SHALL change the list's status from "Looking up places" to "Still looking. The directory is slow tonight.", in the list's own polite status region, so that it is announced once per request; a newer text, a retry or an answer starts the wait again or ends it. (amended 2026-12-01) [R04.1.12]
13. WHEN a places request has been in flight for 12 seconds (`PLACES_CEILING_MS`) without an answer, THE Search_Door SHALL abort it, discard any later answer, and show the error and "Try again" of criterion 6, keeping the typed text and any stored search location. The number comes from the measurement of 2026-12-01 (task 8.1): a live `/api/places` answer took 70 to 900 ms on a cache miss and about 30 ms on a hit, while the first lookup of a browser waits for the Turnstile token, which took 4.1 s and 22 s on two fresh sessions and did not arrive within 60 s on a third. Twelve seconds is three times the typical first lookup; a retry joins the same session request, so the cut loses no work. (amended 2026-12-01) [R04.1.13]
14. THE slow status and the ceiling SHALL NOT delay an answer: an answer that arrives before the ceiling is shown as it is now, and no wait is added to a lookup that answers in under 2 seconds. (amended 2026-12-01) [R04.1.14]

### Requirement 2: Stay dates

**User Story:** As a guest, I want to choose check-in and check-out in one control that refuses impossible stays, so that I cannot search for a stay the partner will reject.

#### Acceptance Criteria

1. THE Search_Door SHALL render the Date Picker with `mode="range"`, the plain label "Stay dates" under the costume line "Arriving, leaving" (accessible name costume words first, then the plain label, for WCAG 2.5.3; amended 2026-11-21, owner review), `startName="checkin"` and `endName="checkout"`. [R04.2.1]
2. THE Search_Door SHALL set the Date Picker `min` to today in the guest's local date, `max` to today plus 365 days (inclusive), and `minDays` and `maxDays` so that a stay is 1 to 30 nights. The installed Date Picker counts both endpoints, so the props are `minDays={2}` and `maxDays={31}`. WHEN the guest's local date changes while the Search_Door is open, THE Search_Door SHALL recompute `min` and `max` from the new date within 60 seconds and SHALL keep any chosen dates that are still inside the new range. [R04.2.2]
3. WHILE the viewport is 768 px wide or more, THE Search_Door SHALL show 2 months side by side, and WHILE the viewport is narrower than 768 px, THE Search_Door SHALL show 1 month. WHEN the viewport width crosses 768 px, THE Search_Door SHALL switch the number of months shown without clearing the chosen dates. [R04.2.3]
4. WHEN both dates are valid, THE Search_Door SHALL show the night count, equal to the calendar-day difference between check-out and check-in, in plain type next to the field, for example "3 nights" and "1 night". IF either date is missing or invalid, THEN THE Search_Door SHALL show no night count. [R04.2.4]
5. IF a typed date is unparseable, is outside the allowed range, or gives a stay shorter than 1 night or longer than 30 nights, THEN THE Search_Door SHALL show a Field error that states the allowed range and the allowed stay length, SHALL keep the typed text in the field, and SHALL keep the search Button disabled until both dates are valid. [R04.2.5]
6. WHEN a check-in or check-out date is chosen, THE Search_Door SHALL draw its day and month, for example "12 DEC", beside the Date Picker with `RakedText`, marked `aria-hidden="true"`, while the Date Picker keeps the full date with the year in plain type. WHEN a chosen date is cleared or becomes invalid, THE Search_Door SHALL remove its drawn day and month. [R04.2.6]
7. WHILE the Fright_Level is `lights-on`, THE Search_Door SHALL draw no Raked_Echo for dates and SHALL still show the plain-type dates and night count. [R04.13.1]
8. WHEN the guest focuses or clicks the Check-in or Check-out input, THE Search_Door SHALL open the calendar of the Date Picker while focus stays in that input, so that the guest can type a date or pick one from the calendar. WHEN the guest presses Escape, THE Search_Door SHALL close the calendar and SHALL NOT reopen it until the guest clicks an input or focuses an input again. WHEN focus leaves the Stay dates field (Tab or Shift+Tab out of it), THE Search_Door SHALL close the calendar. Alt+Down Arrow in an input SHALL move focus into the open calendar, and choosing the check-out date, or finishing the range by typing it, SHALL close it. The open calendar SHALL NOT cover either date input. (amended 2026-11-21, owner UAT) [R04.2.8]

### Requirement 3: Guests and rooms

**User Story:** As a guest, I want to say who is travelling, room by room, so that the search matches my party.

#### Acceptance Criteria

1. THE Search_Door SHALL render a Number Input "Rooms" accepting whole numbers from 1 to 4 with a default of 1, and, for each room N from 1 to the Rooms value, a Number Input "Adults in room N" accepting whole numbers from 1 to 6 with a default of 2 and a Number Input "Children in room N" accepting whole numbers from 0 to 4 with a default of 0. [R04.3.1]
2. WHEN the children count of a room is set to a value above 0, THE Search_Door SHALL render, for each child M from 1 to that count, one required "Age of child M in room N" Number Input accepting whole numbers from 0 to 17, with no default value and empty until the guest enters an age. [R04.3.2]
3. IF an "Age of child M in room N" input is empty or holds a value outside 0 to 17, THEN THE Search_Door SHALL mark that input invalid with `data-invalid`, show an error message naming the input, and keep every other entered value unchanged. [R04.3.2]
4. IF a Number Input in this requirement receives a value that is not a whole number or lies outside its stated range, THEN THE Search_Door SHALL mark that input invalid with `data-invalid`, show an error message naming the input and its allowed range, and not use the value in the party summary or in a search request. [R04.3.1]
5. WHEN any value in the Rooms, Adults, Children or Age inputs changes, THE Search_Door SHALL update a one-line summary of the form "2 adults, 1 child, 1 room" within 100 ms, using the singular noun for a count of 1 and the plural noun otherwise, with totals for adults and children counted across all rooms. [R04.3.3]
6. WHEN the Rooms value is lowered, THE Search_Door SHALL remove the rooms numbered above the new value, including their adult, children and age inputs, and SHALL keep the adults count, children count and child ages of each remaining room unchanged. [R04.3.4]
7. WHEN the Rooms value is raised, THE Search_Door SHALL add rooms with the defaults of criterion 1 and SHALL keep the values of existing rooms unchanged. [R04.3.4]
8. WHEN the children count of a room is lowered, THE Search_Door SHALL remove the age inputs of the highest-numbered children and SHALL keep the ages of the remaining children unchanged. [R04.3.2]
9. WHILE the Fright_Level is not `lights-on`, THE Search_Door SHALL draw the party with `Tally`, one mark per guest across all rooms (adults plus children, 1 to 40 guests; above the 20 marks `Tally` can draw, `Tally` shows the count in type), marked `aria-hidden="true"`, with the summary of criterion 5 in plain type beside the Tally. [R04.3.5]
10. WHILE the Fright_Level is `lights-on`, THE Search_Door SHALL draw no Tally and SHALL show the summary of criterion 5 in plain type. [R04.13.1]

### Requirement 4: Submit and URL state

**User Story:** As a guest, I want my search in the address bar, so that I can reload or share it.

#### Acceptance Criteria

1. WHILE the destination is not chosen from the place suggestions, or the check-in date is before today, or the check-out date is not after the check-in date, or any child age is not a whole number from 0 to 17, THE Search_Door SHALL render a Button with the visible text "Knock" and the accessible name "Knock, search hotels" (amended 2026-11-21; owner review) that is disabled, with the reason for each failing field shown as text next to the Button. [R04.4.1]
2. WHEN the guest presses the enabled search Button, THE Search_Door SHALL navigate to `/results` with the query parameters `loc`, `lt`, `ln`, `in`, `out` and `rooms`, plus each of `sort`, `stars` and `cur` only if the guest has set it. The parameters `pmax` and `name` are no longer written; a link that still carries them (an older shared link) is read with them ignored as unknown parameters, so the search runs without them and the link is not refused. (amended 2026-11-21, owner UAT) [R04.4.2]
3. THE Search_Door SHALL encode rooms as the adult count, then, only if the room has children, a colon and the child ages joined by commas in the order entered, with rooms joined by underscores, so that `2_2:5,9` is two rooms with the second holding children aged 5 and 9. [R04.4.3]
4. WHEN `/results` is opened with valid parameters and no unexpired Held_Run exists for the same Search_Key, THE Hall SHALL start the search with no further input. [R04.4.4]
5. IF `/results` is opened with missing or invalid parameters, THEN THE Night_Desk SHALL redirect to `/` with every valid value prefilled, no invalid value prefilled, and an inline message that names each missing or invalid parameter. [R04.4.5]
6. WHEN the search Button is pressed, THE search Button `onClick` SHALL return a Promise that settles when the first results frame, an empty result or an error arrives, and that settles with the error outcome if none of these arrives within 30 seconds. [R04.4.6]
7. THE Brass_Plate SHALL be a Button with the accessible name "Change search and filters" at the top of `/results`, showing the search summary (place, dates, guests) and the count of Requirement 8 criterion 8 and 9 in plain type, with the summary and the count also set as the Button's description. [R04.4.7]
8. WHILE the Search_Door is shown from the Hall, THE Search_Door SHALL render one search Button only, the same as at `/`: the visible text "Knock" with the small plain text "Search hotels", the accessible name "Knock, search hotels", the primary variant, and disabled with its reasons under the rules of criterion 1. WHEN it is pressed and the search (destination, dates, party, sort and filters, compared by Search_Key) differs from the search shown in the Hall, it SHALL update the URL, run the new search and show the Hall, under the rule of criterion 6; WHEN it is pressed and the search is unchanged, the Hall SHALL return as R04.10.4 criterion 5 describes and start no search. (amended 2026-11-21; owner review) (amended 2026-11-22, owner ruling 2026-11-22: one button in place, same as the search door. It no longer reads "Knock again" and no longer re-runs an unchanged search; the notices' "Knock again" of criterion 9 still does.) [R04.4.8]
9. WHEN `/results` offers a "Search again" action (R04.6.3, R04.9.3, R04.12.5), THE Hall SHALL render it as a Button with the visible text "Knock again" and the accessible name "Knock again, search again". (amended 2026-11-21; owner review) [R04.4.9]
10. WHILE the Promise of criterion 6 is pending, THE Search_Door SHALL keep the search Button disabled so that one press starts exactly one search, and SHALL re-enable it when the Promise settles. [R04.4.6]

### Requirement 5: Lamps in the hall

**User Story:** As a guest, I want to see honest search progress, so that I know how much of the search has answered.

#### Acceptance Criteria

1. WHEN a Door's result arrives while a search is running, THE Hall SHALL light the Lamp over that Door within 100 ms, and the count of lit Lamps SHALL NOT exceed the count of results received at any moment. [R04.5.1]
2. THE Hall SHALL NOT reduce the count of lit Lamps during one search, including when results arrive out of order or are duplicated. [R04.5.2]
3. WHEN a search completes with at least one hotel, THE Hall SHALL show every Lamp lit steadily, with a count equal to the number of hotels found, and play the `door-knock` cue exactly once. [R04.5.3]
4. WHEN a search completes with zero hotels, THE Hall SHALL show the line "Nobody answers" together with the plain line "No hotels found for these dates.", draw 0 Doors and 0 Lamps, and play no cue. [R04.5.4]
5. THE Hall SHALL expose search progress as exactly one element with `role="progressbar"`, the accessible name "Search progress", `aria-valuemin` of 0, `aria-valuemax` of 100 and `aria-valuenow` equal to `round(progress * 100)`, where `progress` is the streamed value clamped to the range 0 to 1, and SHALL mark every Lamp `aria-hidden="true"`. [R04.5.5]
6. WHEN a search starts, THE Live_Region SHALL announce "Searching for hotels" exactly once. WHEN a search completes, THE Live_Region SHALL announce "N hotels found", where N is the number of hotels, or "No hotels found" if N is 0, exactly once. Between those two announcements THE Live_Region SHALL announce nothing except a Current_Door change (R04.11.9). [R04.5.6]
7. WHILE the Fright_Level is `lights-on` or Reduced_Motion applies, THE Hall SHALL switch each Lamp on without flicker and SHALL run no ambient flicker animation. [R04.5.7]
8. WHILE the Fright_Level is not `lights-on` and Reduced_Motion does not apply, THE Hall SHALL flash any single Lamp at most once in any 1000 ms window. [R04.5.7]
9. THE Hall SHALL take the lit Lamp count from the pure function `litLamps(received, previous)` in `lamps.ts`, which, for any `previous` not above `received` (within one search `received` never falls), returns a value that is at least `previous`, at most `received`, and at least 0, and for a `previous` above `received` returns `received`. [R04.5.8]
10. WHEN a search restarts, THE Hall SHALL put out all Lamps, and THE Hall SHALL NOT put out any Lamp at any other time (R04.8.3, R04.11.13). [R04.5.8]
11. IF a search ends in an error before it completes, THEN THE Hall SHALL keep the Lamps already lit, light no further Lamp, play no `door-knock` cue, and show an error indication to the guest. THE Live_Region SHALL announce that error exactly once instead of the completion announcement. [R04.5.6]

### Requirement 6: Streaming client

**User Story:** As a guest, I want results as soon as they exist, even if streaming is unavailable, so that I am never left waiting on a transport problem.

#### Acceptance Criteria

1. WHEN a `results` frame arrives on the search stream, THE Search_Stream_Client SHALL read `POST /api/search/stream` with fetch and a stream reader, append each hotel in the frame to the hotels already received in arrival order, and discard any hotel whose `id` matches a hotel already received. [R04.6.1]
2. IF the stream request fails before the first frame arrives (network error, a non-success response without an Api_Error body, or a response with no readable body), THEN THE Search_Stream_Client SHALL fall back to `POST /api/search` and repeat the same request every 2 seconds, measured from the start of one request to the start of the next, while the latest `progress` value is below 1. (amended 2026-11-21: 1.5 s tripped the `RL_SEARCH` limit of 6 per 10 s) [R04.6.2]
3. WHEN a fallback response reports `progress` of 1, THE Search_Stream_Client SHALL stop repeating the request and mark the search complete. [R04.6.2]
4. IF a fallback request fails, THEN THE Search_Stream_Client SHALL end the search with the resulting Api_Error and keep the hotels already received. [R04.6.2]
5. IF no `done` frame and no `progress` of 1 arrives within 45 seconds of the search start, THEN THE Hall SHALL abort the running request, keep the hotels already shown, and show a notice with a "Search again" action. [R04.6.3]
6. WHEN the guest activates the "Search again" action, THE Search_Stream_Client SHALL start a new search with the same request and discard the hotels from the timed-out search. [R04.6.3]
7. WHEN the guest leaves `/results` or changes the search, THE Search_Stream_Client SHALL abort the running request, cancel any pending fallback repeat, and ignore any frame or response that arrives after the abort. [R04.6.4]
8. THE Search_Stream_Client SHALL keep the `searchId` exactly as received, unmodified, and the search start time as a timestamp from the injected clock, available to brief 05 until a new search starts. [R04.6.5]
9. WHEN the stream sends a frame of type `error`, THE Search_Stream_Client SHALL end the search with that Api_Error, keep the hotels already received, and not start the fallback. [R04.6.1]
10. THE SSE_Parser SHALL produce the same sequence of frames from the same bytes however the bytes are split across reads, including splits inside a line, inside a multi-byte character, and between a carriage return and a line feed. [R04.6.1]
11. THE SSE_Parser SHALL ignore SSE comment lines, and SHALL ignore a frame that is not valid JSON or fails the `StreamFrameSchema` of `shared/schemas/search.ts`, continuing to parse later frames. [R04.6.1]
12. IF the stream request returns a non-success response with an Api_Error body (for example `rate_limited` or `invalid_request`), THEN THE Search_Stream_Client SHALL end the search with that Api_Error and SHALL NOT fall back to polling, so that the error states of Requirement 9 apply. [R04.6.2]

### Requirement 7: Results list

**User Story:** As a guest, I want to compare hotels on what matters and open one, so that I can choose with the full price and cancellation line in view.

#### Acceptance Criteria

1. THE Hall SHALL render hotels in a UI SDK Listbox with the accessible name "Hotels", one option per hotel, in the order given by the current sort. [R04.7.1]
2. THE Hotel_List SHALL give each option a full-text label containing the hotel name, stars, guest rating with review count, total price with currency and night count, and the cancellation line, for example "Hollow Pines Inn, 4 stars, rated 8.6 by 412 guests, USD 412 total for 3 nights, free cancellation until 29 Oct" (example amended 2026-11-21 to the built money format), and SHALL omit each part, with its separating comma, that the result does not have. [R04.7.2]
3. THE Hotel_List SHALL show for each hotel a lazy-loaded thumbnail with `alt` equal to the hotel name, the name, stars, guest rating with review count, the total price for the stay with the night count, and the cancellation line. [R04.7.3]
4. WHEN a hotel has a free-cancellation deadline in the future, THE Hotel_List SHALL show the cancellation line "Free cancellation until <date>". [R04.7.3]
5. IF a hotel has no free-cancellation deadline in the future, THEN THE Hotel_List SHALL show the cancellation line "See cancellation terms". [R04.7.3]
6. WHEN the guest activates an option by click, Enter or Space, THE Hall SHALL navigate to `/hotel/:id` carrying the search parameters, the `searchId` and the search start time. [R04.7.4]
7. WHEN the guest presses an arrow key in the Hotel_List, THE Hotel_List SHALL move the active option by one position in that direction, SHALL NOT navigate, and SHALL NOT wrap past the first or last option. [R04.7.4]
8. WHILE `hasMore` is true, THE Hotel_List SHALL show at most 20 hotels per page and a "Show more hotels" Button that requests the next page of 20 hotels, and the already shown hotels SHALL stay in place and in order. [R04.7.5]
9. IF the request for the next page fails, THEN THE Hotel_List SHALL keep the hotels already shown, show an error message indicating that more hotels could not be loaded, and keep the "Show more hotels" Button available for a retry. [R04.7.5]
10. WHILE hotels are still arriving, THE Hotel_List SHALL show at most 4 skeleton rows, each marked `aria-hidden="true"`, and SHALL remove them when the search completes. [R04.7.6]
11. IF a hotel has no thumbnail or the image fails to load, THEN THE Hotel_List SHALL show a neutral placeholder with empty `alt` text, keep the hotel name as the row's text, and keep the row activatable. [R04.7.7]
12. THE Hotel_List SHALL stay in the DOM and the accessibility tree at every Fright_Level, with the same hotels in the same order as the Doors of the Hall. [R04.7.8]
13. THE Hotel_List and the Hall SHALL show only the hotels the search returned, with no added, invented or padded entries and no count that the search result does not contain. [R04.7.9]
14. WHILE the Hall is the visible presentation, THE Hall SHALL keep the Current_Door and the active option of the Hotel_List the same hotel in both directions, so that changing either one changes the other before the next frame is drawn. [R04.7.10]
15. WHILE focus is inside the Hotel_List and the Hall is the visible presentation, THE Hall SHALL draw the focus ring on the Current_Door. [R04.7.10]
16. IF the installed UI SDK Listbox selects an option on arrow keys, THEN THE Hotel_List SHALL be a list of Buttons with the distinct labels "View rooms at <hotel name>", and "active option" in this document SHALL read "focused Button". [R04.7.4]

### Requirement 8: Sort and filters

**User Story:** As a guest, I want to narrow and order the list, so that I find the hotels that fit.

#### Acceptance Criteria

1. THE Search_Door SHALL render a Select "Sort by" with exactly five options in this order: Recommended, Price low to high, Price high to low, Stars, and Guest rating, mapped to `recommended`, `price_asc`, `price_desc`, `stars_desc` and `rating_desc`, with Recommended selected when the URL carries no sort value. [R04.8.1]
2. THE Search_Door SHALL render one filter, "Stars" (3, 4, 5 as checkboxes, none checked meaning no stars filter). Its label's accessible name begins with its visible costume line, "Have stars, Stars" (amended 2026-11-21; owner review, WCAG 2.5.3). The "Maximum total price" and "Hotel name contains" fields are removed from the Search_Door (amended 2026-11-21, owner UAT). [R04.8.2]
3. WHEN the sort changes or a Stars checkbox changes, THE Hall SHALL update the URL to carry the new values, restart the search from page 1 and put out every Lamp. (amended 2026-11-21, owner UAT: the 400 ms quiet period and Enter rule for typed price and name values are withdrawn with those fields) [R04.8.3]
4. IF the search response lists `ignoredFilters`, THEN THE Hall SHALL show a notice that names each ignored filter, and the notice SHALL stay until the next search restart. [R04.8.4]
5. THE Search_Stream_Client SHALL send the Stars filter of criterion 2 with the search request as `filter.stars`, and the Hall SHALL NOT filter received hotels in the browser. The search door's request carries no `filter.priceMax` and no `filter.name` (amended 2026-11-21, owner UAT); both keys stay in the shared request schema, and `filter.name` remains in use by the 05 spec's property-limited search. [R04.8.5]
6. WHILE at least one Stars checkbox is checked, THE Search_Door SHALL offer a "Clear filters" action beside the filters. (amended 2026-11-21, owner UAT) [R04.8.6]
7. WHEN the guest presses "Clear filters", THE Search_Door SHALL uncheck every Stars checkbox, leave the sort unchanged, and restart the search as in criterion 3. (amended 2026-11-21, owner UAT) [R04.8.6]
8. WHILE the search runs, THE Brass_Plate and the Search_Door SHALL state the count in plain type as "N hotels so far", where N is the number of hotels received. [R04.8.7]
9. WHEN the search is complete, THE Brass_Plate and the Search_Door SHALL state the count in plain type as "N hotels found", where N is the number of hotels received, and WHILE a filter is set the text in both states SHALL end with "with your filters". [R04.8.7]
10. THE Search_Door SHALL place the "Sort by" Select and the filters of criterion 2 on the Search_Door, as the same controls with the same labels, options and values at every Fright_Level, whether the guest arrives from the Hall or from the flat list. [R04.8.8]
11. Withdrawn (amended 2026-11-21, owner UAT): the Search_Door has no price ceiling, so no filter value is raked. THE Search_Door SHALL draw no Raked_Echo for any filter or for the sort. [R04.8.9]
12. Withdrawn (amended 2026-11-21, owner UAT): with the price and name fields removed, no filter can hold an invalid value; the Stars checkboxes and the Sort by Select only offer valid values. [R04.8.2]

### Requirement 9: Empty and error states

**User Story:** As a guest, I want every dead end to tell me plainly what to do next, so that I can recover without guessing.

#### Acceptance Criteria

1. WHEN a search completes with zero hotels, THE Hall SHALL show "Nobody answers" with the plain line "No hotels found for these dates." (or "No hotels match these dates and filters." when one or more filters are set) and the actions "Change dates", which opens the Search_Door with focus on "Stay dates", and "Clear filters" only when one or more filters are set. [R04.9.1]
2. IF the search fails with `rate_limited` and `retryAfter` is a whole number of seconds of 1 or more, THEN THE Hall SHALL show a countdown that decreases once per second from `retryAfter` to 0, SHALL retry the search automatically once when the countdown reaches 0, and SHALL show a Button for a further retry if that automatic retry fails. [R04.9.2]
3. IF the search fails with `rate_limited` and `retryAfter` is absent, not a whole number, or less than 1, THEN THE Hall SHALL show the rate-limited costume line and plain meaning of criterion 7 with a "Search again" Button and no countdown. [R04.9.2]
4. IF the search fails with a code other than `rate_limited` or `invalid_request`, THEN THE Hall SHALL show the costume line and the plain meaning from the error table of the brief with a "Search again" Button, SHALL keep the search parameters unchanged, and SHALL keep the Brass_Plate operable. [R04.9.3]
5. WHEN the guest presses "Clear filters" in the empty state of criterion 1, THE Hall SHALL behave as in R04.8.6. [R04.9.4]
6. IF the search fails with `invalid_request`, THEN THE Night_Desk SHALL redirect to `/` with the invalid field marked, under the rule of R04.4.5. [R04.9.3]
7. WHEN a search fails, THE Hall SHALL show the costume line and plain meaning for the failure code as follows. [R04.9.3]
   - `partner_unavailable` and `partner_contract`: "The switchboard is silent" with "The booking system is not reachable".
   - `partner_timeout`, which applies when the search has run for 45 seconds without completing: "The line went quiet" with "The search took too long".
   - `invalid_request`: "The desk cannot read that" with "A search detail is not valid".
   - `rate_limited`: "The spirits are restless" with "Too many searches right now".

### Requirement 10: The search door

**User Story:** As a guest, I want the search form to be the first door of the house without it getting harder to fill in, so that the costume never slows the search.

#### Acceptance Criteria

1. THE Search_Door SHALL present the form of Requirements 1 to 4 as one door, close up, at the mouth of the Hall, with the fields, rules, validation, URL state and submit behaviour of those requirements unchanged. [R04.10.1]
2. THE Search_Door SHALL draw every raked value and tally with `RakedText` and `Tally` from `src/components/`, laid over or beside an ordinary control that keeps its own text, role and keyboard behaviour, and SHALL NOT rake a label, an error message, a count, the night count or the party summary. [R04.10.2]
3. WHEN the guest presses the Brass_Plate, THE Hall SHALL, within 300 ms of the press, show the Search_Door in place on `/results` without leaving the route, with the current destination, dates, party, sort and filters filled in, keep the current results and any running search unchanged, and move focus to the heading of the Search_Door. [R04.10.3]
4. WHILE the Search_Door is shown from the Hall, THE Search_Door SHALL render no Button beside Knock: the "Walk the hall" Button is removed, and Knock with the search unchanged (R04.4.8) is the Button that returns to the Hall. (amended 2026-11-21; owner review) (amended 2026-11-22, owner ruling 2026-11-22: one button in place, same as the search door) [R04.10.4]
5. WHEN the guest presses Knock with the search unchanged (R04.4.8), or presses Escape while no popup or list inside the Search_Door is open, THE Hall SHALL, within 300 ms, hide the Search_Door and show the Hall again, start no search, discard unsent changes to destination, dates and party so that each returns to the value it had when the Search_Door was opened, keep the sort and filters as last set, and move focus to the Brass_Plate. [R04.10.4]
6. WHEN the guest presses Escape while a popup or list inside the Search_Door is open, THE Search_Door SHALL close only that popup or list, keep the Search_Door shown, and keep the guest's unsent changes. [R04.10.4]
7. WHILE the Search_Door is shown from the Hall, THE Search_Door SHALL show the count of R04.8.7, and WHEN that count changes, THE Live_Region SHALL announce the new count once, within 1 second of the change, and SHALL NOT announce the count that was present when the Search_Door was opened. [R04.10.5]
8. THE Search_Door SHALL draw each field control (the Destination combobox, the Check-in and Check-out inputs, the Guests number inputs and the Sort by Select) as a clearly bounded box on the door: a dark well background and a brass border with at least 3:1 contrast against the well and the door wood, with every colour and size from tokens, and a hit area at least `--nd-target-min` plus `--nd-space-2` (52 px) tall, while keeping the Night Desk look. (amended 2026-11-21, owner UAT) [R04.10.6]

### Requirement 11: The hall

**User Story:** As a guest, I want to walk past the hotels one door at a time and open the one I like, so that browsing results is a place I move through.

#### Acceptance Criteria

1. THE Hall SHALL render the results as a first-person corridor built with CSS 3D transforms, with one Door per received hotel in the order of R04.7.1, alternating left and right with the first Door on the left. [R04.11.1]
2. THE Hall SHALL hang a Blade_Sign over each Door that shows in plain type the hotel name, "from <total>" for the whole stay formatted with `Intl.NumberFormat` in the search currency, and "rated <overall>" when the result has a guest rating, and SHALL show only fields the result has. [R04.11.2]
3. THE Hall SHALL keep exactly one Current_Door while the Hall has one or more Doors, and SHALL keep none while the Hall has zero Doors. [R04.11.3]
4. THE Hall SHALL render three Buttons: "Walk on" with the accessible name "Walk on, next hotel", "Step back" with "Step back, previous hotel" and "Open the door" with "Open the door, view this hotel". (amended 2026-11-21; owner review) [R04.11.4]
5. THE Hall SHALL disable "Walk on" while the Current_Door is the last Door and no further Door can be shown, disable "Step back" while the Current_Door is Door 1, and disable all three Buttons while the Hall has zero Doors, and SHALL show the reason for each disabled Button as visible text next to it. (amended 2026-12-01) The reason for zero Doors depends on the search: while the search runs (status `idle` or `searching`) it is "The hotels are still answering."; once the search is over with no hotels (status `complete` or `empty`) it is the plain line of the existing no-results notice ("No hotels found for these dates.", or "No hotels match these dates and filters." for a filtered search); once it stopped, timed out or failed with no hotels it is "The search ended before any hotel answered." "No doors yet." is no longer shown. The three Buttons stay in place, disabled and focusable, from the first paint of the Hall: a Button that appeared with the first Door would change the tab order under a guest who had already reached the bar, and the reason is a description, not live text, so the Live_Region still announces only what criterion 10 and R04.5.6 allow. [R04.11.4]
6. WHEN the guest clicks or taps the scene, THE Hall SHALL open the Current_Door if the click is on it, make a Door other than the Current_Door the Current_Door if the click is on that Door, and walk on if the click is anywhere else, and these pointer targets SHALL stay out of the tab order. [R04.11.5]
7. WHILE the viewport is narrower than 768 px, THE Hall SHALL make the whole side of the view that the Current_Door is on one tap target that opens that Door, with a visible brass tag "Open door N" where N is the Door number of criterion 12. [R04.11.6]
8. WHILE focus is on the scene or on one of the three Buttons, THE Hall SHALL walk on at Arrow Up and step back at Arrow Down, and SHALL leave the Current_Door unchanged when there is no Door to walk to in that direction. [R04.11.7]
9. THE Hall SHALL show the Status_Line in plain type as "Door N of M. <name>, from <total>, rated <rating>", leaving the rating part out when the result has none, and "Searching for hotels" before the first result arrives, where M is the number of Doors in the Hall. [R04.11.8]
10. WHEN the Current_Door changes, THE Live_Region SHALL announce the Status_Line once for that change, and WHEN a result arrives without changing the Current_Door, THE Live_Region SHALL make no announcement. [R04.11.9]
11. THE Hall SHALL draw a Door only for a hotel in the current results, and SHALL NOT draw a Door that is papered over, boarded, dimmed or otherwise marked as hidden, sold out or unavailable. [R04.11.10]
12. THE Hall SHALL number Doors from 1 in result order in the Status_Line and on the tap tag, and SHALL use the same Door as a 0-based index in the Door_Signal. [R04.11.11]
13. WHILE `hasMore` is true and no Door ahead can be walked to, THE Hall SHALL show the "Show more hotels" Button of R04.7.5 beside the three Buttons, and new Doors SHALL join the far end of the Hall without changing the Current_Door. [R04.11.12]
14. WHEN the search restarts, THE Hall SHALL remove all Doors and make the first Door of the new results the Current_Door once it arrives, with the view at the mouth of the Hall in the meantime. [R04.11.13]
15. THE Hall SHALL NOT draw a Door, a Blade_Sign or a Lamp for a hotel that has not arrived, and all other pictures that carry no data SHALL be Scenery. [R04.11.14]
16. THE Hall SHALL keep the 3D geometry numbers (segment depth, wall height, perspective, doors drawn ahead and behind) as named constants in `hallGeometry.ts` and nowhere else, with colours, spacing, radii, fonts and durations from tokens. [R04.11.15]
17. THE Hall SHALL draw only the Doors from `DOORS_BEHIND` (1) behind the Current_Door to `DOORS_AHEAD` (8) ahead of the Current_Door, and the Hotel_List SHALL NOT be limited this way. (amended 2026-11-21, owner UAT) At Witching Hour, once the figure has come nearer, the Hall SHALL draw no Door beyond it, so fewer than `DOORS_AHEAD` may be drawn. [R04.11.16]
18. WHEN the Hall is first shown for a search, THE Hall SHALL move focus to the `h1` of `/results` once, and SHALL NOT move focus again when further results arrive. [R04.11.17]
19. WHEN the guest presses a Button, clicks or taps the scene, or presses Arrow Up or Arrow Down, and the Current_Door is to change, THE Hall SHALL start the step down the hall, or apply the new Current_Door at once under reduced motion, within 100 ms of the input. [R04.11.4]
20. WHEN the first results of a search arrive, THE Hall SHALL make the first Door the Current_Door. [R04.11.3]
21. WHERE the mock places scratched tallies on the hall walls, THE Hall SHALL draw them only with `Tally`, bound to the number of nights of the stay (1 to `MAX_TALLY_MARKS`), marked `aria-hidden="true"`, with the night count present as plain text in each Hotel_List option label, and SHALL draw no wall tally when the night count is above `MAX_TALLY_MARKS`. (coordinator 2026-11-20)
22. THE Hall SHALL draw any light at the mouth of the Hall as a fixture visibly different in form from a Lamp, outside the row of Lamps, marked `aria-hidden="true"`, and SHALL NOT count it in the lit Lamp count or in the progress value. (coordinator 2026-11-20)

### Requirement 12: Opening a door and coming back

**User Story:** As a guest, I want to go through a door and find the hall as I left it when I come back, so that comparing hotels does not cost me my place.

#### Acceptance Criteria

1. THE Hall SHALL route every way of opening a hotel (an option, the "Open the door" Button, a click on the Current_Door, and the side tap target) through one function. WHILE the search is running and its `searchId` has not yet arrived, that function SHALL open no hotel. (amended 2026-11-21) [R04.12.1]
2. WHEN the guest opens a Door, THE Hall SHALL, in this order and without awaiting any network response, animation or sound, (a) emit the Door_Signal with the property id, the search id, the hotel name, the door index and the search currency, (b) start navigation to `/hotel/:id` with the state of R04.7.4 plus the hotel name and the door index, and (c) hand the picture over to the walk-in transition of brief 05 (R05.9.1). [R04.12.2]
3. WHEN a Door has been opened, THE Hall SHALL ignore keyboard, pointer and touch input for walking and for opening any Door until `/results` is shown again for the same search or the guest leaves the Hall. [R04.12.3]
4. WHEN the guest opens a Door, THE Hall SHALL hold the Search_Run (hotels, `searchId`, start time, progress, `hasMore`) and the Current_Door index in memory under the Search_Key, replacing any Held_Run already held under that Search_Key. [R04.12.4]
5. WHEN `/results` is opened again for the same search and a Held_Run exists whose age is not more than the Search_Lifetime, THE Hall SHALL restore the same hotels in the same order at the same Door without a search request and SHALL move focus to that Door's option in the Hotel_List. [R04.12.4]
6. WHEN `/results` is opened again for a search whose Held_Run is held and the search was still running when the Door was opened, THE Hall SHALL show the hotels received so far, SHALL NOT resume the search, and SHALL show "The rest of the hall is dark" with the plain line "The search stopped when you opened a door" and a "Search again" action. [R04.12.5]
7. IF the Held_Run is older than the Search_Lifetime, THEN THE Hall SHALL discard the Held_Run, show "The night has moved on" with the plain line "These prices have expired. Searching again.", start the search as in R04.4.4, and move focus to the `h1`. [R04.12.6]
8. WHEN the Hall is restored at a held Door, THE Hall SHALL show the Door with a cut and SHALL NOT replay a walk from the first Door. [R04.12.7]
9. WHEN a Held_Run is restored, THE Hall SHALL show the Hall within 300 ms of `/results` being opened, with zero search requests sent. [R04.12.4]
10. IF `/results` is opened for a search and no Held_Run exists under its Search_Key (for example after the page was reloaded or the Held_Run was replaced by another search), THEN THE Hall SHALL treat it as a new search and start it as in R04.4.4, without showing the expiry message of criterion 7. [R04.12.4]
11. WHEN the guest returns to `/results` with the browser's Back button, from the hotel page or from the ledger further on, THE Night_Desk SHALL show the presentation of the current Fright_Level: at Dusk and Witching Hour the Hall visible with the Hotel_List visually hidden (still in the DOM), and at Lights On the Hotel_List as the visible presentation with no Hall. (amended 2026-11-21, owner UAT) [R04.12.8]

### Requirement 13: Lights On and reduced motion

**User Story:** As a guest who wants a plain results page, I want the same search with the house switched off, so that I can search in a plain list.

#### Acceptance Criteria

1. WHILE the Fright_Level is `lights-on`, THE Night_Desk SHALL NOT render the Hall, SHALL show the Hotel_List as the visible presentation with a plain Progress bar for R04.5.5, SHALL show every search value typeset as plain text with no raked mark and no tally, and SHALL show no Scenery. [R04.13.1]
2. WHILE Reduced_Motion applies and the Fright_Level is `dusk` or `witching-hour`, THE Night_Desk SHALL keep the Hall visible, replace walking with an instant cut (0 ms transition), switch each Lamp on in a single frame with no flicker, show each raked mark fully drawn without stroke-by-stroke animation, and run no ambient animation (zero running CSS animations and zero running Web Animations on Scenery and ambient elements). [R04.13.2]
3. WHEN the Fright_Level changes, THE Night_Desk SHALL keep the results, the Current_Door, the active option, the sort, the filters and the form values unchanged, and SHALL NOT send a search request. [R04.13.3]
4. IF the Fright_Level changes while a search is in progress, THEN THE Night_Desk SHALL continue the same search without restarting it and SHALL show the Progress bar or Lamps of the new presentation with the count of results received so far. [R04.13.3]
5. THE Night_Desk SHALL choose between the Hall and the visible Hotel_List in one place, from the Presentation_Flag, and motion differences SHALL come from tokens and not from a branch on the Fright_Level. [R04.13.4]

### Requirement 14: Stretch items

**User Story:** As a guest, I want extra detail in the search door, so that the search feels finished.

#### Acceptance Criteria

1. WHERE guest ghosts are built, THE Search_Door SHALL show next to the guests control one sheet ghost per adult and one ghost per child, with each child ghost drawn at 75% of the height of an adult ghost, grouped by room. [R04.S.1]
2. WHERE guest ghosts are built, THE Search_Door SHALL render the ghosts as `aria-hidden` Scenery driven by the same guest state as the guests control, so that the ghost count per room equals the adult count plus the child count in that room. [R04.S.1]
3. WHERE guest ghosts are built, WHILE the Fright_Level is `lights-on`, THE Search_Door SHALL render zero ghosts. [R04.S.1]
4. WHERE the moon almanac is built, THE Search_Door SHALL show a moon phase for each night in the Date Picker calendar, taken from the pure function `moonPhase(date): number`. The function SHALL return a value from 0 inclusive to 1 exclusive for any valid date, using a synodic month of 29.530588853 days from a fixed reference new moon. [R04.S.2]
5. WHERE the moon almanac is built, THE Search_Door SHALL mark Oct 31 and every Friday the 13th in the Date Picker calendar, and SHALL show a text legend that names each phase symbol and each mark used in the displayed calendar. [R04.S.2]
6. WHERE the fog map is built, THE Search_Door SHALL plot on a parchment-styled map every result that has coordinates, and SHALL omit from the map, without error, any result that has none. [R04.S.3]
7. WHERE the fog map is built, WHILE a search is in progress, THE Search_Door SHALL lift a fog overlay in step with `progress`, so that overlay coverage is 100% at `progress` 0, 0% at `progress` 1, and never increases while `progress` is non-decreasing. [R04.S.3]
8. WHERE the fog map is built, THE Search_Door SHALL keep the Hotel_List as the primary view, so that all results remain available in the Hotel_List and every control is operable with the map absent. [R04.S.3]
9. THE Search_Door SHALL start no stretch item until briefs 05 and 06 are done, and SHALL build the items in the order guest ghosts, moon almanac, fog map. [R04.S.1]

## Non-functional requirements

1. WHEN a hotel's frame arrives, THE Hall SHALL show that hotel within 500 ms, and typing in Destination SHALL show input delay under 100 ms while suggestions load.
2. THE Search_Door SHALL have at most 1 places request in flight and at most 1 search in flight per page.
3. WHILE 200 hotels are loaded, THE Hotel_List SHALL append a result in under 16 ms per frame, and virtualization SHALL be added only if that limit is missed.
4. THE Night_Desk SHALL support a full keyboard path from Destination to opening a hotel, and every state of `/` and `/results` SHALL show zero serious or critical axe violations at every Fright_Level, with the Hall shown at Dusk and with the Hotel_List shown at Lights On.
5. THE Hall SHALL stay usable on a mid-range phone by drawing only the Doors of R04.11.16 and animating transforms and opacity only.
6. THE Raked_Echo SHALL reserve its box before drawing, cause no layout shift and make no network request.
7. THE Night_Desk SHALL log no search request or response body that contains guest details, and SHALL put no session id or guest detail in a URL beyond the Search_State parameters.
8. THE Night_Desk SHALL render hotel names, addresses and every other partner text as text and never as HTML.
9. THE Hall SHALL keep the haunting from blocking, delaying or faking the search, so that a guest in a hurry completes the search at least as fast as on a plain booking site.

## Correctness properties

The properties are verified with fast-check in `describe("properties")` blocks colocated with the pure modules, with seeds recorded as regression cases. A property keeps its brief ID.

- P04.1 (R04.4.2 to R04.4.5) FOR ALL valid Search_State values, `decode(encode(state))` equals `state`. FOR ALL query strings, `decode` returns either a valid state or a list of invalid fields and never throws.
- P04.2 (R04.5.1, R04.5.2) FOR ALL sequences of result frames in one search, the lit Lamp count never decreases.
- P04.3 (R04.5.3, R04.5.4) FOR ALL completed runs, every Lamp is lit and the `door-knock` cue plays exactly once if and only if the hotel count is above zero, and otherwise there is no Door, no Lamp, no cue and "Nobody answers" is shown.
- P04.4 (R04.6.1) FOR ALL sequences of result frames with overlapping hotels, the list contains each hotel id exactly once and preserves first-arrival order within the current sort.
- P04.5 (R04.3.1, R04.3.4) FOR ALL sequences of room, adult and child edits, the resulting rooms satisfy the limits, and lowering the room count never alters remaining rooms.
- P04.6 (R04.S.2, stretch) FOR ALL dates, `moonPhase` is in 0 to 1, and two dates one synodic month apart differ in phase by less than 0.001.
- P04.7 (R04.5.1, R04.5.8) FOR ALL sequences of result frames in one search, the lit Lamp count never exceeds the number of results received and equals it when the run is complete.
- P04.8 (R04.11.4) FOR ALL lists of Doors and every current Door, `nextDoor` returns the next index or null at the far end, `previousDoor` returns the previous index or null at the first Door, and neither returns an index outside the list.
- P04.9 (R04.7.8, R04.7.9) FOR ALL runs, the flat list and `toDoors` contain the same hotel ids in the same order, and neither contains a hotel the run did not return.
- P04.10 (R04.8.5) FOR ALL Search_State values, the search request carries exactly the filter values of the state (the Stars filter, the only filter a Search_State holds since the amendment of 2026-11-21, owner UAT) and carries no `filter` field when the state has none.
- P04.11 (R04.11.16) FOR ALL lists of Doors and every current Door, `visibleDoors` contains the Current_Door, is contiguous and holds at most `DOORS_BEHIND + 1 + DOORS_AHEAD` Doors.
- P04.12 (R04.12.4) FOR ALL runs and current Doors, holding and then restoring gives the same hotel ids in the same order and the same Current_Door.
- P04.13 (R04.6.1) FOR ALL sequences of valid stream frames, serializing the frames to SSE text, splitting the bytes at any boundaries and parsing yields the original frames in order (round trip).
- P04.14 (R04.7.2, R04.11.2) FOR ALL Hotel_Summary values, the option label and the Blade_Sign text contain only fields present in the result, and the total in each equals the result's total formatted in its currency.
- P04.15 (testing rule on raked marks; R04.1.7, R04.2.6, R04.3.5; R04.8.9 withdrawn 2026-11-21, owner UAT, so the price ceiling is no longer one of the values) FOR ALL values drawn by `RakedText` or `Tally` on the Search_Door, the plain text of the matching control in the DOM equals the value drawn, and the drawing is `aria-hidden`.
- P04.16 (testing rule on dates; R04.2.4) FOR ALL pairs of dates and every time zone of the injected clock, the night count equals the calendar-day difference between check-out and check-in, with "night" for 1 and "nights" otherwise.
- P04.17 (testing rule on dates and occupancy; R04.4.1, R04.2.5, R04.3.2) FOR ALL form states, the search Button is enabled if and only if the destination is chosen, the dates pass `validateSearchRequest` for the guest's local today and every child age is a whole number from 0 to 17, and every search request the client builds has check-out after check-in.
- P04.19 (R04.1.12, R04.1.13) FOR ALL sequences of typed texts, answer delays and retries of the places lookup, the status is `loading` with the slow line exactly while the current request has waited 2 seconds or more and less than 12 seconds without an answer, the status is `error` once it has waited 12 seconds, at most one request is in flight, and no answer for an aborted request is shown. (amended 2026-12-01)
- P04.20 (R04.11.4, R04.11.3) FOR ALL search statuses, door counts and current doors, an enabled "Open the door" exists if and only if a real Door is current, the three Buttons are always rendered, every disabled Button is described by exactly one visible reason, and that reason is "The hotels are still answering." exactly while the search runs with no current Door. (amended 2026-12-01)
- P04.18 (scenery rule; R04.11.14) FOR ALL door counts, current Doors and Witching Hour creep steps, the figure at the end of the Hall stands beyond the last drawn Door, so that Scenery never covers a Door, a Blade_Sign or a Lamp. (amended 2026-11-21, owner UAT) The drawn Doors stop short of the figure, so the figure may come nearer than the eighth Door ahead, also at the first Door.

## Dependencies

- Foundation spec: routes `/` and `/results`, the typed API client (`apiFetch`, `ApiClientError`), the Shell header slots, the test stack and CI.
- Design-system spec: the themed wrappers in `src/components/` (Combobox, Date Picker, Number Input, Select, Listbox, Progress, Field, Button, Dialog), `RakedText` (`text`, `height`, `chosen`, `struck`), `Tally` (`count`, `height`), `useFrightView()` and `useFrightLevel()`, the `use-sound` cue API and the cue `door-knock`.
- Partner-proxy spec: `GET /api/places`, `POST /api/search`, `POST /api/search/stream`, and the schemas in `shared/schemas/` (`PlacesResponseSchema`, `SearchRequestShape`, `HotelSummarySchema`, `SearchPageSchema`, `StreamFrameSchema`) and `shared/search-request-rules.ts`.
- Brief 05 consumes the navigation state of R04.7.4, the Door_Signal and the return of R04.12.4, and owns the walk-in transition and the "Back to the hall" return.

## Open items

- The cue id `ambient-hall` is named by the brief but is not in `SoundCue`. The design-system spec must add the cue before the Hall plays an ambient bed. This spec adds no ambient sound until it exists.
- The visible text "Knock" with the accessible name "Search hotels" may fail WCAG 2.5.3 (label in name) for speech input. If a check fails, the plain meaning is shown as small visible text inside the Button. Settled 2026-11-21 (coordinator, pending owner review): axe reported `label-content-name-mismatch` (serious), so every costume control's accessible name is the visible costume words followed by the plain meaning ("Knock, search hotels", "Where, Destination", "Walk on, next hotel"); see R04.1.1, R04.4.1, R04.4.8, R04.4.9, R04.10.4 and R04.11.4.
- Settled 2026-11-20: `RakedText` has no motion flag prop and does not need one; it reads motion from `useFrightView()` (`arrive` only when motion is full), which satisfies R04.13.2.
- R04.7.10 draws the focus ring on the Current_Door while the Hotel_List has focus. Test it with a keyboard and a screen reader. If it does not hold up, the Hotel_List is shown while it has focus.
- Settled 2026-11-20: `RakedText` draws spaces and drops a hyphen or any other character it cannot draw, in the drawing only. R04.1.7 passes the field text as it is, and the field keeps every character.
- The Date Picker reports a range value only when both ends are valid, so the check-in echo of criterion 2.6 may appear only once the check-out is chosen. Check whether the installed SDK exposes the pending start date.
- The Search_Lifetime of 15 minutes is an assumption. Verify the real value on the developer portal.
- Which staging destinations reliably return refundable hotels, for the e2e and demo paths.
- Settled by the 05 spec: the walk-in draws its own copy of the door over the room door page, so the Hall does not stay on screen during the route change and draws nothing after the Door_Signal beyond `data-opening` on the opened leaf.
- Owner review (coordinator 2026-11-20, mock fidelity): the restored figure eyes at Witching Hour, the raked "COME IN" on the search door, the claw marks on door leaves, the slump by door 6, the wall tallies bound to the nights of the stay and the fixture at the mouth of the Hall. Each is listed in the design under "Scenery plan" and "Deviations from the mock".
