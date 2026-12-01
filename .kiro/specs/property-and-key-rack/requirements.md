# Requirements Document

## Introduction

The property and key rack is the third scene of the stay in Night Desk: the room door at `/hotel/:id`, the inside of the door the guest opened in the hall. It shows the hotel's own content and photographs, with the photographs seen through four gashes in the door. Live room offers hang on the door as brass keys, grouped by room, each beside its total raked into the wood. "Skeletons in the closet" lists every tax and fee, "the curse clause" turns cancellation terms into a readable timeline, and one Button reserves one refundable offer. The costume exists to make price and cancellation terms clearer than a normal booking site does. At Lights On the same page is plain: whole ungraded photographs, typeset prices, no scenery.

Source brief: `docs/handoff/05-property-and-key-rack.md` (revised 2026-11-19). Requirement IDs `R05.x.y` and property IDs `P05.x` from the brief are kept. A brief requirement may be split over several criteria; each criterion carries the brief ID it comes from. The "(changed)" and "(new)" markers stay in the brief and are not repeated here. Properties P05.9 onwards are added by this spec.

Out of scope: backend routes for content, images and offers (partner-proxy spec); the shared components `RakedText`, `Tally`, the wrappers, the dial and the sound engine (design-system spec); the hall, its doors and the walk towards a door (front-desk-search spec); creating the stay, the ledger and the payment page (brief 06); reviews text, maps and any invented story about a property. This spec calls `createStay` through a small port and navigates on success.

Reconciliation with the code and specs as they stand on 2026-11-20 (these decisions bind the design):

- File names are kebab-case (`structure.md`, and the same choice the design-system and partner-proxy specs made). The brief's PascalCase names map one to one, for example `PropertyPage.tsx` to `index.tsx`, `RoomRates.tsx` to `room-rates.tsx`, `priceBreakdown.ts` to `price-breakdown.ts`.
- Features do not import from each other. `ClosetBreakdown` and `CurseClause` are reused by brief 06, so they live in `src/components/`, and the pure money, breakdown and timeline modules they render live in `shared/`. The brief's `src/lib/api/stays.ts` is owned by brief 06: this spec calls `createStay` from that file (through the `CreateStay` port type) and never writes its own.
- Search `location.type` is `place_id`, `city_code` or `airport_code` only. Partner-proxy R5.16 rejects `property_id` (owner rule), and the front-desk-search spec has no `property_id` path. R05.7.3 and R05.8.2 ask for a search limited to this property with `locationType` `property_id`. The property-limited search is therefore built behind one function, `runPropertySearch`, with a stopgap strategy that works with the current Worker (Requirement 7; design, Open questions OQ1).
- Search context (decided by the coordinator 2026-11-20, see Requirement 12): the hall navigates to `/hotel/:id?<exact /results query>` with the navigation state `HotelNavState` `{ v: 1, searchId, searchStartedAt, hotelName, doorIndex }`. This spec reads only through `src/lib/handoff/`: the search keys with `decodeSearch`, the navigation state with `readHotelNavState`, the way back with `resultsHref`, the signal with `onDoorOpened`. The `searchId` and start time never travel in the URL; there is no `sid` or `st` query parameter. When the navigation state is missing (new tab, shared link, direct load), the page falls back to its own Check rates form search (Requirement 8), prefilled from the decoded query.
- `searchId` is bound to the session by the Worker and is passed back exactly as received. A `searchId` from another session gets 410 `search_expired` from the rooms route.
- Property `fees` is `{ mandatory: string[], optional: string[] }` of plain-text lines (the Worker splits the partner's `<li>` HTML). `onsitePayments` is `{ currency, types }`, where `types` names payment methods (for example "Credit card"), not amounts. `CancellationStep.to` can be null.
- The search lifetime of 15 minutes is the constant `SEARCH_LIFETIME_MS` that the front-desk-search spec adds to `shared/`. This spec imports it and defines no second constant.
- The installed Carousel exposes its current page (`page`, `onPageChange`), so the thumbnail strip of R05.2.9 is built. The installed Listbox skips `disabled` items on arrow keys and sets `aria-disabled`; keys use `activation="manual"` so moving focus does not select.
- Where the approved mockup `docs/design/residential-floor-mockup.html` contradicts a requirement, the requirement wins. The deviations are listed in `design.md`, "Deviations from the mockup".

Constraints from workspace steering that apply to every requirement below:

- Only `src/lib/api/` calls `fetch`. Features call its typed functions.
- Only `RakedText` and `Tally` draw raked marks. No feature draws its own.
- Colours, spacing, radii, fonts and durations come from tokens. The token files are read-only.
- Partner text renders as text, never as HTML. Nothing invented is added to a hotel's text, and nothing is drawn into or over a hotel's photograph.
- Interactive controls are UI SDK components through the wrappers in `src/components/`. Async `onClick` handlers return their Promise.
- Tests run with `FIXTURE_MODE="true"`, an injected clock and seeded fast-check runs. No test calls the live partner API.
- Copy follows `copy-voice.md`: dry, exact, no exclamation marks, plain meaning always present, errors state the fact and then the next step.

## Glossary

- **Night_Desk**: The application. Always two words, capitalised.
- **Room_Door**: The page at `/hotel/:id`, presented as the inside of the hotel's door.
- **Search_Context**: The search that produced the offers: the Search_State fields decoded from the query string with `decodeSearch`, plus `searchId` and start time from the `HotelNavState` navigation state, or from this page's own Property_Search.
- **Search_Lifetime**: The constant `SEARCH_LIFETIME_MS` (15 minutes) from `shared/`.
- **Offer**: One room offer from `GET /api/search/:searchId/rooms`, shape `Offer` in `shared/schemas/offer.ts`.
- **Key**: The Listbox option that stands for exactly one Offer: a brass key beside its Raked_Total, with its labels in type.
- **Raked_Total**: An Offer total drawn with `RakedText`, marked `aria-hidden="true"`, with the same total as real text in the Key.
- **Selectable**: An Offer that can be reserved: refundable, with a free cancellation window that ends in the future, with cancellation terms, and not Expired. (Amended 2026-11-26, owner ruling of 2026-11-21: any rate the partner returns can be booked, refundable or not. Only an expired offer is blocked, and every key still shows its cancellation terms. This line is superseded.)
- **Blocked_Reason**: Why an Offer is not Selectable: `expired`, `no_terms`, `non_refundable`, `deadline_passed` or `no_free_window`.
- **Room_Group**: Every Offer whose rooms have the same `propertyRoomId` values in the same order.
- **Room_Tab**: The Tab for one Room_Group. Drawn as a brass room plate.
- **House_Tab**: The first Tab, "The house", holding hotel content and photographs.
- **Closet**: The disclosure headed "Skeletons in the closet" with the plain subtitle "Taxes and fees".
- **Curse_Clause**: The section headed "The curse clause" with the plain subtitle "Cancellation terms".
- **Timeline_Step**: One step of the Curse_Clause: the free step, or one fee window.
- **Reserve_Bar**: The bar holding the selected Offer's total, its plain line and the "Take this key" Button.
- **Photo_Viewer**: A Carousel of photographs with Previous, Next, a caption line, an optional thumbnail strip and a "Full size" Button.
- **Gashes**: The four claw gashes in the door through which the current photograph shows while the Presentation_Flag is `full`.
- **Image_Mosaic** (amended 2026-11-22, image mosaic): The House_Tab's first view of the hotel's photographs: one large tile and up to six small ones in an asymmetric grid, each tile a Button that opens the Full_Size_Dialog on its photograph.
- **Details_Box** (amended 2026-11-22, image mosaic): The short, named, focusable, scrolling region that holds the House_Tab's descriptions and lists.
- **Rooms_Wait** (amended 2026-11-22, hotel overview): What stands in the rooms' place beside the photographs on the House_Tab while the first offers load: the status line and, at full presentation, a shut door with lamplight under it.
- **Full_Size_Dialog**: The Dialog that shows one whole, ungraded photograph at `lg` size.
- **Walk_In**: The transition from the hall into the Room_Door: the turn to the door, then the door swinging in and the view pushing through.
- **Walk_Out**: The reverse of the push through, played when the guest presses "Back to the hall".
- **Expired**: The state of the offers after the rooms route answers 410 `search_expired`, or once the time since the search started exceeds the Search_Lifetime.
- **Property_Search**: A new search for the same dates and party whose purpose is fresh offers for this property only.
- **Create_Stay_Port**: The function `createStay(input)` supplied by brief 06 that calls `POST /api/stays`.
- **Presentation_Flag**: The `presentation` value (`plain` or `full`) from `useFrightView()` in `src/theme/fright.ts`. `plain` means Lights On.
- **Motion_Flag**: The `motion` value (`reduced` or `full`) from `useFrightView()`. `reduced` at Lights On or under `prefers-reduced-motion: reduce`. (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded. The operating system's reduced-motion setting is ignored; motion follows the level alone and only Lights On has the motion-free profile. See ui-redesign R07.1.3 and R07.1.5.)
- **Scenery_Flag**: The `scenery` value (`none`, `still` or `changing`) from `useFrightView()`.
- **Scenery**: Any picture on the Room_Door that carries no data. Follows the scenery rules in `night-desk-design.md`.

## Requirements

### Requirement 1: Property page

**User Story:** As a guest, I want to know what this hotel is before I look at rooms, so that I am sure I opened the right door.

#### Acceptance Criteria

1. WHEN `/hotel/:id` opens, THE Room_Door SHALL request property content, the first image page and, if a valid Search_Context is present, the room offers, all three at once without one waiting for another, and SHALL render each section as soon as its own response arrives. [R05.1.1]
2. WHEN `/hotel/:id` opens with a valid Search_Context, THE Room_Door SHALL send exactly one offers request for that page load, and SHALL NOT poll for offers. [R05.1.1]
3. THE Room_Door SHALL show the hotel name as the page `h1`, and SHALL show the star rating, the address, the guest rating with its review count, and the check-in and check-out times, each only when the content has it; a star rating of 0 and a review count of 0 count as not given. [R05.1.2] (amended 2026-11-21)
4. THE Room_Door SHALL show, inside the panel of the House_Tab, the description sections that have text as headed sections in the order Overview, Rooms, Dining, Location, Amenities, followed by any other description keys that have text, in the order received, and then lists for amenities and policies. [R05.1.3] (amended 2026-11-22, image mosaic): the sections and the lists sit together in one Details_Box, a region named "Hotel details" that takes keyboard focus (`tabindex="0"`), is at most 256 px high (it was as tall as its text) and scrolls inside that height, so all of the text can still be read. The House_Tab gives the photographs the wider column and the Details_Box the narrower one.
5. THE Room_Door SHALL NOT render the description sections in Tabs of their own. [R05.1.3]
6. THE Room_Door SHALL render every partner string (name, address, descriptions, amenities, policies, fees, captions, room names, board basis, beds) as plain text and never as HTML. [R05.1.4]
7. THE Room_Door SHALL NOT add any statement, caption, label, rating or count about the property that the partner data does not contain. [R05.1.4]
8. IF the content request fails and the offers request succeeds, THEN THE Room_Door SHALL show the room tabs and their rates under an `h1` holding the hotel name from the navigation state, with the notice "Hotel details are unavailable right now" and a "Try again" Button that repeats only the content request. [R05.1.5]
9. IF the content request fails and the navigation state holds no hotel name, THEN THE Room_Door SHALL use "Hotel details unavailable" as the `h1`. [R05.1.5]
10. IF the content request answers 404 `not_found`, THEN THE Room_Door SHALL show "No such door on this floor" with the plain line "Hotel not found" and a link "Back to results" to `/results` with the same Search_Context, or to `/` when there is no Search_Context. [R05.1.6]

### Requirement 2: Photo gallery

**User Story:** As a guest, I want to look through the photos without them getting in my way, so that I can judge the place for myself.

#### Acceptance Criteria

1. THE Room_Door SHALL render the property photographs inside the House_Tab panel in a Photo_Viewer built on the Carousel wrapper, with the accessible name "Photos of <hotel name>", using each image's `md` URL and loading every image after the first lazily. [R05.2.1] (amended 2026-11-22, image mosaic): the House_Tab's first view of the photographs is the Image_Mosaic of criteria 17 to 24; the Photo_Viewer of this criterion stays as the way to see every photograph, and room panels keep it as their only view.
2. THE Photo_Viewer SHALL set each image's `alt` to its caption, or to "Photo N of <hotel name>" when the image has no caption, where N counts from 1 in gallery order. [R05.2.2]
3. WHEN the current photograph is within 3 photographs of the last loaded one and the last image page answered `hasMore: true`, THE Photo_Viewer SHALL request the next image page once, and SHALL append its images in order without moving the current photograph. [R05.2.3]
4. WHEN the guest activates a photograph or its "Full size" Button, THE Room_Door SHALL open the Full_Size_Dialog showing that photograph at its `lg` URL (or `md` when there is no `lg`). [R05.2.4]
5. THE Full_Size_Dialog SHALL close on Escape and on its Close Button, and SHALL return focus to the control that opened it. [R05.2.4]
6. THE Full_Size_Dialog SHALL always show the whole photograph, with no mask, no colour grade and nothing drawn over it, at every fright level. [R05.2.4]
7. THE Photo_Viewer SHALL NOT rotate photographs on its own and SHALL render no play control. [R05.2.5]
8. IF the property has no photographs, THEN THE House_Tab SHALL show a neutral placeholder with empty `alt` text and no error message. [R05.2.6]
9. IF a photograph fails to load, THEN THE Photo_Viewer SHALL remove it from the gallery without an error message and SHALL keep the numbering of the remaining photographs contiguous. [R05.2.6]
10. WHEN a Room_Group has images in its rooms' `OfferRoom.images`, THE Room_Door SHALL render them in that Room_Tab's panel in a Photo_Viewer named "Photos of <room group name>", under criteria 2 and 4 to 9 of this requirement. [R05.2.7]
11. IF a Room_Group has no images, THEN its panel SHALL show no Photo_Viewer and no placeholder. [R05.2.7]
12. WHILE the Presentation_Flag is `full`, THE Photo_Viewer SHALL show the current photograph through the Gashes and graded with `filter: var(--nd-photo-grade)`. [R05.2.8]
13. THE Room_Door SHALL NOT draw anything into or over a photograph: the raw wood edge of the Gashes SHALL sit behind the photograph, and every control, caption and Scenery SHALL sit outside the photograph's box. [R05.2.8]
14. THE Photo_Viewer SHALL show a strip of thumbnails, each a Button with the accessible name "Photograph N, <caption>" (or "Photograph N" when there is no caption) and `aria-pressed` true on the current one, that shows its photograph when pressed. [R05.2.9]
15. IF the installed Carousel does not expose its current page, THEN THE Photo_Viewer SHALL omit the thumbnail strip and keep Previous and Next. [R05.2.9]
16. THE Photo_Viewer SHALL show under the photograph a caption line with "Photograph N" and the caption in plain type, adding "of M" only once the last image page has answered `hasMore: false`, where M is the number of photographs loaded. [R05.2.6]
17. (amended 2026-11-22, image mosaic) THE House_Tab SHALL show the hotel's photographs as an Image_Mosaic: for N loaded photographs, `min(N, 7)` tiles in gallery order, the first large and the rest small, with one grid area per tile and no tile without a photograph, so a hotel with fewer than 7 photographs gets a smaller mosaic and never an empty frame. [R05.2.10]
18. (amended 2026-11-22, image mosaic) THE Image_Mosaic SHALL use the same images as the Photo_Viewer, each at its `md` URL with the `alt` of criterion 2; the first tile SHALL load eagerly and the rest lazily; and every tile's box SHALL be set by the grid and its aspect ratios, never by the image, so no tile moves or resizes while photographs load. [R05.2.10]
19. (amended 2026-11-22, image mosaic) THE Image_Mosaic SHALL be a group named "Photographs of <hotel name>" whose tiles are Buttons named "Full size, <alt>", reached in gallery order by Tab; WHEN the guest presses a tile, THE Room_Door SHALL open the Full_Size_Dialog on that photograph under criteria 4 to 6, and SHALL set the current photograph of the Photo_Viewer to it. [R05.2.10]
20. (amended 2026-11-22, image mosaic) WHILE the viewport is 768 px wide or more, THE Image_Mosaic SHALL lay its tiles out in an asymmetric grid with the large tile two columns wide and two rows high where there are five or more tiles. WHILE it is narrower, THE Image_Mosaic SHALL show the large tile across the whole width and the rest two to a row, with an odd tile out taking a whole row. (Amended 2026-11-22, owner: the photographs first on a phone, compact) WHILE it is narrower, THE Image_Mosaic SHALL show the large tile across the whole width at 16:9 and the rest three to a row in short 4:3 tiles, a last row of one or two shared out across the width at the same height; this supersedes the two-to-a-row layout above. [R05.2.10]
21. (amended 2026-11-22, image mosaic) IF the property has more photographs than the Image_Mosaic shows, or a later image page, THEN THE House_Tab SHALL show a Button "Browse every photograph" with `aria-expanded` that opens the Photo_Viewer under the mosaic on every loaded photograph, under criteria 3 and 4 to 16; otherwise the Button SHALL not be shown. The open state SHALL be kept with the page state like the current photograph (R05.10.3). [R05.2.10]
22. (amended 2026-11-22, image mosaic) WHILE the Presentation_Flag is `full`, THE Image_Mosaic SHALL show each tile cut out of the door, with the raw wood edge as the tile's ground behind the photograph, the photograph's corners clipped over it, and `filter: var(--nd-photo-grade)` (deepened at Witching Hour by `witching-hour.css`). WHILE it is `plain`, THE Image_Mosaic SHALL show whole, ungraded rectangles with the same tiles, `alt` text and names. THE Image_Mosaic SHALL branch on the flag in one component, `PhotoMosaic`. [R05.2.10]
23. (amended 2026-11-22, image mosaic) THE Image_Mosaic SHALL start no animation of its own: its only transition is the grade's, whose duration is scaled to zero at Lights On and under reduced motion. Nothing SHALL be drawn into or over a tile's photograph (criterion 13). [R05.2.10]
24. (amended 2026-11-22, image mosaic) IF a photograph in the Image_Mosaic fails to load, THEN it SHALL be removed under criterion 9 and the mosaic SHALL close up on the photographs left. IF the property has no photographs, THEN the neutral placeholder of criterion 8 stands in place of the mosaic. [R05.2.10]
25. (amended 2026-11-22, hotel overview; supersedes the corner clip of criterion 22) WHILE the Presentation_Flag is `full`, THE Image_Mosaic SHALL show each photograph peeking through an opening in the surface over it, as the Photo_Viewer shows its photograph through the gashes: the photograph clipped to the opening (claw gashes for the large photograph and torn holes for the small ones, cut in the door; amended 2026-11-22, see criterion 28), the opening's rim drawn as a drop shadow of the clipped photograph. Nothing SHALL be drawn over a photograph, every opening SHALL stay inside its tile's box, and WHILE it is `plain` the photographs SHALL be whole. [R05.2.11]
26. (amended 2026-11-22, hotel overview) THE House_Tab SHALL show the rooms and their rates beside the Image_Mosaic (from 768 px; on a phone the photographs first, then the rooms, then the Details_Box, in the DOM as on screen; amended 2026-11-22, owner: it was the rooms first, which kept the photographs off the first screen) and the Details_Box under both: one entry per room plate shown, with its name, occupancy when known, its count of rates and its lowest Selectable total, and its first three rates cheapest first, each a Button that opens the room's plate with that Key in hand (a rate that cannot be taken is struck, with its reason, and is no Button), and a Button "Open this room" named "Open this room, <room>" that opens the plate. Every amount is whole units. (Amended 2026-11-22, owner: a long list pushed the content down) At every width THE House_Tab SHALL list only the first four rooms, then a Button whose visible text is costume words and the plain meaning in small type ("More behind this door View more rooms (<n> more)", and once open "Fold the rest away Show fewer rooms"), its accessible name the visible words, with `aria-expanded` and `aria-controls`, that shows the rest in place and folds them away again; WHEN it shows them, focus SHALL move to the first room it showed, and WHEN it folds them, focus SHALL stay on it. With four rooms or fewer there SHALL be no such Button. IF the room whose Key is in hand, or whose plate is open, lies past the first four, THEN the list SHALL be open. [R05.2.11]
27. (amended 2026-11-22, hotel overview) WHILE the first offers request (or the search by name before it) is in flight, THE House_Tab SHALL show the Rooms_Wait in the rooms' place: "Checking the rooms" and, when the search names them, "For <n> nights and <n> guests. The house and its photographs are here meanwhile."; at full presentation a shut door with lamplight in the gap under it that breathes slowly (never a flash) and, with full motion only, the shadow of two feet passing behind it (aria-hidden, transform and opacity only, paused while the document is hidden); at Lights On the two lines in a plain box. It SHALL show no skeleton Key and no room. WHEN the offers arrive, the rooms SHALL take the same place with a fade, with the house plate already up and the plate row as tall before as after, so the photographs, the plates and the text do not move and the page does not scroll. [R05.2.11]
28. (amended 2026-11-22, hotel overview; amended again 2026-11-22, owner pick) THE House_Tab SHALL be drawn as the claw-marked door: at Witching Hour the photographs cut through the wood (criterion 25), the rooms hung beside them as brass tags with their rates on fobs, claw marks raked into the door round them (aria-hidden scenery), and the Details_Box a parchment notice nailed under both; at Lights On the same composition with no tags, rotation, marks or openings. The owner picked this look on 2026-11-22 from the three offered for review (the claw-marked door, the papered wall and the night register, switchable with `?look=`); the other two looks, the `?look=` switch and its session memory were removed. [R05.2.11]

### Requirement 3: Keys and raked totals

**User Story:** As a guest, I want to compare the rooms I can actually book, so that I choose a rate knowing its price and terms.

#### Acceptance Criteria

1. THE Room_Door SHALL render exactly one Key per Offer and SHALL NOT render a Key, hook or mark that stands for no Offer. [R05.3.1]
2. THE Room_Door SHALL put each Room_Group's Keys in one single-select Listbox with the accessible name "Rates for <room group name>", sorted by total amount ascending, with ties kept in the order the offers arrived. [R05.3.1]
3. THE Room_Door SHALL give each Key a full-text accessible label made of the room group name, the board basis, the bed summary, the cancellation phrase and the total with its currency, separated by commas, leaving out each part the Offer does not have (example: "Garden Twin, breakfast included, 2 single beds, free cancellation until 29 Oct, 412 USD total"). The label is the Key's own visually hidden text, not an `aria-label`, so the accessible name contains the visible text (axe). [R05.3.2] (amended 2026-11-21)
4. THE cancellation phrase of criterion 3 SHALL be "free cancellation until <deadline>" for an Offer with a free cancellation window that ends in the future, "free cancellation ended <deadline>" when it has ended, "no free cancellation" for a refundable Offer without a free window, and "non-refundable" for an Offer that is not refundable. WHERE a cancellation entry with a fee certainly starts before the free deadline, or the deadline cannot be read, or its readings without an offset straddle now, the window is unconfirmed, and the phrase SHALL say which: "free cancellation deadline could not be read", "cancellation terms disagree about when free cancellation ends" or "free cancellation deadline has no time zone, so it may have passed". The Offer SHALL be marked `deadline_passed`. [R05.3.2] (amended 2026-11-21) (amended 2026-12-01, bugfix cancellation-unconfirmed: the phrase carries the reason; a fee entry with an offset that merely may start before a deadline without one is no longer a contradiction)
5. WHEN an Offer covers more than one room, THE Room_Door SHALL put it in a Room_Group of its own kind, SHALL list every room in `idx` order on that group's Room_Tab and in each Key's label, and SHALL show one total per Key. [R05.3.3]
6. IF an Offer is not Selectable, THEN THE Room_Door SHALL show its Key visible and priced but not selectable, with `aria-disabled="true"`, with its total drawn raked through (`RakedText` with `struck`), and with its Blocked_Reason in type. [R05.3.4]
7. WHERE the Blocked_Reason is `non_refundable`, `deadline_passed` or `no_free_window`, THE Key SHALL show the note "Night Desk only books free-cancellation rates during the demo period". [R05.3.4] (Amended 2026-11-26, owner ruling of 2026-11-21: any rate the partner returns can be booked, refundable or not. Only an expired offer is blocked, and every key still shows its cancellation terms. This line is superseded.)
8. WHEN the guest selects a Selectable Key, THE Room_Door SHALL play the `key-jingle` cue once, show that Offer's Closet and Curse_Clause, and enable the reserve Button. [R05.3.5]
9. THE Listbox SHALL use manual activation, so that arrow keys move focus without selecting and Space, Enter or a press selects. [R05.3.5]
10. IF the offers list is empty, THEN THE Room_Door SHALL show the line "Nothing is raked on this door" with the plain line "No rooms left for these dates" and a "Change dates" action that opens the Check_Rates form of Requirement 8 prefilled with the current dates and party, and SHALL render no Room_Tab. [R05.3.6]
11. IF offers exist but none is Selectable, THEN THE Room_Door SHALL say "None of these rates can be booked here. Night Desk only books free-cancellation rates during the demo period." in plain type, and SHALL offer a "Back to results" link. [R05.3.7]
12. THE Room_Door SHALL draw at most 5 Raked_Totals per Room_Group; further Offers of that group SHALL be options in the same Listbox under a "Show more rates" Button, with typeset totals, the same labels and the same selection behaviour. [R05.3.8]
13. THE Room_Door SHALL render at first the Room_Tabs of the longest run of Room_Groups, in tab order, whose drawn Keys (at most 5 each) add up to no more than 30, and at least one Room_Group; WHEN the guest presses "Show more rooms", THE Room_Door SHALL add the next such run and move focus to the first added Room_Tab. [R05.3.8]
14. THE Room_Door SHALL NOT show a count the data does not contain, such as rooms left, sold-out rooms or other guests looking. [R05.3.9]
15. THE Room_Door SHALL mark all Scenery `aria-hidden="true"`, keep it out of the tab order and out of every photograph's box, place it under content, and render none of it while the Presentation_Flag is `plain`. [R05.3.9]
16. THE Room_Door SHALL present the page in Tabs with the accessible name "The house and its rooms": first the House_Tab "The house" (plain line "Photographs and details", accessible name "The house, Photographs and details"), then one Room_Tab per Room_Group. [R05.3.10] (amended 2026-11-21)
17. THE Room_Door SHALL order Room_Groups by their lowest Selectable total ascending, and SHALL place groups with no Selectable Offer last, in order of their lowest total. [R05.3.10]
18. THE Room_Door SHALL label each Room_Tab with the room group name, the occupancy ("sleeps N") when every room in the group has one, and "from <lowest Selectable total>", or "no bookable rate" in place of the price when the group has no Selectable Offer. [R05.3.11]
19. (amended 2026-11-22, hotel overview: it was the first Room_Tab with a Selectable Offer, which moved the page off the overview the moment the offers arrived) WHEN the page opens, and when the offers arrive or reload, THE Room_Door SHALL keep the House_Tab (or the tab the guest chose) selected; no tab is chosen for the guest. [R05.3.12]
20. THE Room_Door SHALL NOT select any Key on the guest's behalf, on opening, on a tab change, after an offers reload or after a dial change. [R05.3.12]
21. WHILE the Presentation_Flag is `full`, THE Key SHALL draw its total with `RakedText`, marked `aria-hidden="true"`, SHALL hold the same formatted total as real text, and SHALL show the currency code in type beside the drawing. [R05.3.13]
22. THE Raked_Total SHALL draw only the whole major units of the total as digits; WHERE the total has a non-zero minor part, THE Key SHALL show that part in type beside the drawing, so that no drawn value can be read as a different amount. (amended 2026-11-22, whole-number prices): the Key shows no minor part at all. The total is typeset and drawn as the nearest whole major unit of the exact total, halves rounded up (USD 412.37 reads "USD 412", USD 412.50 reads "USD 413"), and the drawn digits equal the digits of the typeset whole total. [R05.3.13]
23. THE Key SHALL show in type the board basis, the bed summary, and either "Free to cancel until <deadline>" or "Non-refundable", or the Blocked_Reason line for other blocked Offers. WHERE the free window is unconfirmed, the line SHALL say why, in plain words and never themed: "The free cancellation deadline could not be read", "The cancellation terms disagree about when free cancellation ends" or "The free cancellation deadline has no time zone, so it may have passed". [R05.3.14] (amended 2026-12-01, bugfix cancellation-unconfirmed)
24. WHEN a Key is selected, THE Key SHALL show "in your hand" in type and SHALL draw its Raked_Total as chosen; an unselected Key SHALL show "total" in type. [R05.3.15]

### Requirement 4: Skeletons in the closet

**User Story:** As a guest, I want every cost in the open before I commit, so that the total holds no surprise.

#### Acceptance Criteria

1. WHILE a Key is selected, THE Reserve_Bar SHALL show that Offer's total for the whole stay in type, outside the Closet, without any interaction. [R05.4.1]
2. WHILE no Key is selected and a Selectable Offer exists, THE Reserve_Bar SHALL show "Rooms from <lowest Selectable total>" and the plain line "Choose a key to see its total". [R05.4.1]
3. THE Closet SHALL be a disclosure: a Button headed "Skeletons in the closet" with the plain subtitle "Taxes and fees", `aria-expanded` false by default, `aria-controls` naming the panel, and operable with Enter and Space. [R05.4.2]
4. WHEN the Closet is opened and the Offer has a tax amount, THE Closet SHALL list "Room price before tax", "Taxes" and "Total charged now", where the first two sum exactly to the third in integer minor units. [R05.4.3]
5. IF the Offer has no tax amount, THEN THE Closet SHALL show "Total charged now" with the line "Taxes are included; the provider gave no breakdown" and no computed tax row. [R05.4.4]
6. THE Closet SHALL list under "Due at the hotel (not included in the total)" every line of the property's `fees.mandatory`, then every line of `fees.optional` marked "Optional", and, when `onsitePayments.types` is not empty, the line "Payable at the hotel in <currency> by: <types joined by commas>" (without "in <currency>" when the currency is null). [R05.4.5]
7. IF `fees.mandatory`, `fees.optional` and `onsitePayments.types` are all empty, THEN THE Closet SHALL show "None reported" under that heading. [R05.4.5]
8. THE Room_Door SHALL format every amount with `Intl.NumberFormat` in the Offer's currency, and SHALL compute every amount in integer minor units, with the one rounding rule of the average in criterion 9. (amended 2026-11-22, whole-number prices): every amount on the Room_Door (plates, Keys, Reserve_Bar, Closet, Curse_Clause fee steps) is shown in whole major units (`formatMoney(amount, { whole: true })`), rounded to the nearest unit with halves up, for display only: the data and the API calls keep the exact minor units. The payment page keeps exact amounts. The Closet rounds the total and the taxes from their exact values and shows the room price as the shown total minus the shown taxes, so the three lines add up on screen. [R05.4.6]
9. THE Reserve_Bar SHALL show the average price per night as a secondary figure labelled "An average of <amount> per night", where the amount is the total divided by the nights of the stay, rounded half up to a whole minor unit. (amended 2026-11-22, whole-number prices): the Reserve_Bar shows the average in whole major units, rounded half up once from the exact total (`perNightAverageWhole`), never from the minor-unit average. The minor-unit average (`perNightAverage`) is still the one used by the payment page. [R05.4.7]
10. THE Room_Door SHALL typeset the total of criterion 1 and every line of the Closet, and SHALL draw none of them raked. [R05.4.8]
11. THE Closet SHALL keep its open or closed state when the guest selects another Key. [R05.4.2]
12. IF the due-at-hotel lines are unavailable (the content failed to load, or the `PriceBreakdown` passed in has `dueAtHotelUnavailable` true, as brief 06 passes when the stay could not read the property), THEN THE Closet SHALL show "Hotel fees could not be loaded. Ask the hotel before you travel." under that heading, and SHALL NOT show "None reported". [R05.4.5; requested by brief 06]

### Requirement 5: The curse clause

**User Story:** As a guest, I want to know exactly when cancelling stops being free and what it costs after, so that I know what I risk.

#### Acceptance Criteria

1. WHILE a Key is selected, THE Room_Door SHALL render the Curse_Clause headed "The curse clause" with the plain subtitle "Cancellation terms" for that Offer. [R05.5.1]
2. WHEN the Offer has a free cancellation window, THE Curse_Clause SHALL show "Free to cancel until <date and time>" as the first step, where the window ends at `freeCancellationDeadline`, or, when that is null, at the end of a cancellation entry with a zero fee that starts no later than any other entry. IF an entry with a fee certainly starts before that end, THEN the window is unconfirmed and THE Curse_Clause SHALL show no free step and a plain line above the steps: "These terms disagree: a fee starts before the free cancellation deadline. Ask the hotel which applies." IF the end cannot be read, THEN the free step shows it as sent and the same place carries "The free cancellation deadline could not be read. Ask the hotel before you rely on it." [R05.5.2] (amended 2026-11-21) (amended 2026-12-01, bugfix cancellation-unconfirmed: "certainly" replaces "may" for a mix of times with and without an offset, and the line is new; a deadline without an offset that straddles now has no line here because it needs a clock, and its free step already says "(time zone not given)")
3. THE Curse_Clause SHALL render each `cancellations[]` entry with a fee above zero as a step "From <start> to <end>: <fee>", or "From <start> until check-in: <fee>" when `to` is null, in order of start time, with ties ordered by end time and then by fee. [R05.5.3]
4. THE Curse_Clause SHALL fold every zero-fee entry into the free step and SHALL show at most one free step. [R05.5.3]
5. THE Curse_Clause SHALL render the steps as an ordered list (`ol`) in the DOM, and the drawn rail and dots SHALL be CSS decoration on that same list, with no content of their own. [R05.5.4]
6. THE Curse_Clause SHALL display each date and time with the digits the partner sent, with the time zone label from the timestamp's own offset ("UTC" for `Z`, "UTC+HH:MM" otherwise), and SHALL NOT convert a time to another zone. [R05.5.5]
7. IF a timestamp has no offset, THEN THE Curse_Clause SHALL show it with the label held in the single constant `UNZONED_LABEL` (built as "(time zone not given)", to be confirmed on the developer portal, OQ2) and SHALL NOT guess a zone. [R05.5.5] (amended 2026-11-21)
8. IF an Offer has neither a free cancellation deadline nor cancellation entries, THEN THE Room_Door SHALL show "No cancellation terms were provided" in place of the steps and SHALL treat the Offer as not Selectable with Blocked_Reason `no_terms`. [R05.5.6]
9. THE Curse_Clause SHALL typeset every step and SHALL draw nothing raked. [R05.5.4]

### Requirement 6: Reserve

**User Story:** As a guest, I want one clear action to take the room, so that I can move on to the guest details.

#### Acceptance Criteria

1. THE Reserve_Bar SHALL render a Button with the visible text "Take this key" and the accessible name "Take this key, reserve this room" (WCAG 2.5.3), disabled with `focusableWhenDisabled` and the reason "Choose a key first" shown as text until a Selectable Key is selected. [R05.6.1] (amended 2026-11-21)
2. WHEN the reserve Button is pressed, THE Room_Door SHALL call the Create_Stay_Port (`createStay` from `src/lib/api/stays.ts`, owned by brief 06) with `{ propertyId, searchId, offerId, search: { checkIn, checkOut, rooms, currency } }` taken from the route, the Search_Context and the selected Offer, where `currency` is always present (the decoded `cur`, else `DEFAULT_CURRENCY`), and SHALL return that Promise from `onClick`. [R05.6.2]
3. WHEN the stay is created, THE Room_Door SHALL navigate to `/ledger/:stayId`. [R05.6.3]
4. IF creation fails with `offer_unavailable`, THEN THE Room_Door SHALL clear the selection, reload the offers once, and show "That key has just been taken" with the plain line "This room is no longer available. Choose another key." [R05.6.4]
5. IF creation fails with `search_expired`, THEN THE Room_Door SHALL apply Requirement 7. [R05.6.5]
6. IF creation fails with `rate_limited`, THEN THE Room_Door SHALL show "The spirits are restless" with the live countdown of the shared error state, and SHALL keep the selection. [R05.6.5]
7. IF creation fails with any other code, THEN THE Room_Door SHALL keep the selection and show "The desk could not hold this room" with the plain line "Something went wrong while reserving. Try again." [R05.6.5]
8. WHILE the viewport is 768 px wide or more, THE Reserve_Bar SHALL stay visible at the foot of the rates column while the rates scroll. [R05.6.6]
9. WHILE the viewport is narrower than 768 px, THE Reserve_Bar SHALL stay visible at the foot of the viewport and SHALL NOT cover the last content of the page. [R05.6.6]
10. IF creation fails with `too_many_stays`, THEN THE Room_Door SHALL keep the selection and show "The desk can only hold three rooms for you" with the plain line "Wait until <time>, when a hold lapses.", where <time> is the local 24-hour clock time of now plus `retryAfter`. [R05.6.5; requested by brief 06, R06.2.6]

### Requirement 7: Offer expiry

**User Story:** As a guest, I want stale prices caught before I rely on them, so that I never reserve at a price that no longer exists.

#### Acceptance Criteria

1. THE Room_Door SHALL treat the offers as Expired WHEN the rooms route or the Create_Stay_Port answers 410 `search_expired`, or WHEN the time from the Search_Context start time to the injected clock's now exceeds the Search_Lifetime. [R05.7.1]
2. WHILE the page is open with unexpired offers, THE Room_Door SHALL mark them Expired at the moment the Search_Lifetime runs out, without a request. [R05.7.1]
3. WHEN the offers become Expired, THE Room_Door SHALL make every Key not Selectable, disable the reserve Button, clear the selection, and show "The night has moved on" with the plain line "These prices have expired" and a "Search again" Button. [R05.7.2]
4. WHEN the guest presses "Search again", THE Room_Door SHALL run a Property_Search for the same dates, party and currency, load fresh offers with the new `searchId`, and keep the new `searchId` and start time out of the URL: when a `HotelNavState` is present it SHALL replace that navigation state (same `hotelName` and `doorIndex`) without adding a history entry, otherwise it SHALL hold them in page memory only; it SHALL return the Promise from `onClick`. [R05.7.3]
5. THE Property_Search SHALL be the one function `runPropertySearch`, and SHALL resolve with a new `searchId` and start time only once the search result includes this property, or with "not found" when the search completes without it. [R05.7.3]
6. IF the Property_Search completes without this property or returns no offers, THEN THE Room_Door SHALL show the empty state of R05.3.6. [R05.7.4]
7. WHILE a refresh runs, THE Room_Door SHALL keep the hotel content, the photographs and the current photograph visible, and SHALL show "Checking the rooms" in a polite live region. [R05.7.5]

### Requirement 8: Arriving without a search

**User Story:** As a guest opening a shared hotel link, I want to check rates without going back to the front desk.

#### Acceptance Criteria

1. WHEN `/hotel/:id` opens without a valid Search_Context, THE Room_Door SHALL show content and photographs in the House_Tab and, in place of the Room_Tabs, a compact "Check rates" form with stay dates, rooms, adults and child ages. [R05.8.1]
2. THE Check_Rates form SHALL apply the same field rules, limits and messages as the front-desk-search dates and guests fields (R04.2 and R04.3), validated with `validateSearchRequest` from `shared/search-request-rules.ts`, and SHALL keep its submit Button disabled with the reason shown as text until every value is valid. [R05.8.1]
3. WHEN the Check_Rates form is submitted, THE Room_Door SHALL run the Property_Search of R05.7.3 with the entered values and the decoded currency (else `DEFAULT_CURRENCY`), write the search keys to the URL with `hotelHref` from `src/lib/handoff/` without adding a history entry, hold the new `searchId` and start time in page memory only (never in the URL, and never as a `HotelNavState`, so "Back to the hall" does not treat the page as reached from the hall), show the Room_Tabs, and return the Promise from `onClick`. [R05.8.2]
4. IF the Property_Search cannot be run for this property (design OQ1), THEN THE Room_Door SHALL say "This door cannot be searched on its own yet" with the plain line "Search for its city at the front desk" and a link to `/`. [R05.8.2]

### Requirement 9: Walking in and out

**User Story:** As a guest, I want opening a door to feel like going through it, and I want to get back to where I was.

#### Acceptance Criteria

1. WHEN a door is opened in the hall, THE Room_Door SHALL start the requests of R05.1.1 at once, before the route's code has loaded where the `DoorOpened` signal allows it, and SHALL play the Walk_In (the turn to the door, then the door swinging in and the view pushing through) before showing the page. [R05.9.1] (amended 2026-11-21, UI redesign): when a held hall exists the Walk_In is the hall's camera move (`.kiro/specs/ui-redesign/` R07.5); the overlay is the fallback.
2. THE Walk_In SHALL take no longer than 1.6 s from start to finish, SHALL NOT wait for any response, and SHALL animate `transform` and `opacity` only. [R05.9.1]
3. WHILE the Walk_In plays, THE Room_Door content under it SHALL be `inert`. [R05.9.1]
4. WHEN the page is shown, after the Walk_In or at once, THE Room_Door SHALL move focus to the `h1`. [R05.9.2]
5. THE Room_Door SHALL render a Button with the visible text "Back to the hall" and the accessible name "Back to the hall, back to results" (WCAG 2.5.3). [R05.9.3] (amended 2026-11-21)
6. WHEN "Back to the hall" is pressed and the page was reached from the hall in this history, THE Room_Door SHALL play the Walk_Out and then go back one history entry, so that the hall restores the same search at the door the guest came through with focus on that door's control (R04.12.4). [R05.9.3]
7. WHEN "Back to the hall" is pressed and the page was not reached from the hall, THE Room_Door SHALL navigate to `/results` with the Search_Context, or to `/` when there is none. [R05.9.3]
8. WHEN the browser goes back from the Room_Door, THE Room_Door SHALL leave with a cut. [R05.9.3]
9. WHILE the Motion_Flag is `reduced`, THE Room_Door SHALL replace the Walk_In and the Walk_Out with a cut. [R05.9.4]
10. WHEN `/hotel/:id` is loaded directly, reloaded or reached by history navigation, THE Room_Door SHALL show the page with no transition. [R05.9.5]

### Requirement 10: Lights On

**User Story:** As a guest who wants a plain booking page, I want the same information with the house switched off.

#### Acceptance Criteria

1. WHILE the Presentation_Flag is `plain`, THE Room_Door SHALL typeset every total, show photographs whole and ungraded in the Photo_Viewer, and render no Gashes and no Scenery. [R05.10.1]
2. WHILE the Presentation_Flag is `plain`, THE Room_Door SHALL use the same Tabs, Listbox, Closet, Curse_Clause and reserve Button with the same data, labels and accessible names as at the other levels. [R05.10.1]
3. WHEN the dial changes, THE Room_Door SHALL keep the selected tab, the selected Key, the open or closed Closet, the revealed groups and rates, and the current photograph of every Photo_Viewer, and SHALL send no request. [R05.10.2]
4. THE Room_Door SHALL branch on the Presentation_Flag in exactly one component per difference (the Key total, the Photo_Viewer frame, the Scenery layer) and SHALL take every duration from tokens. [R05.10.1]

### Requirement 11: Errors and loading

**User Story:** As a guest, I want every failure to tell me what happened and what to do, so that the door never leaves me stuck.

#### Acceptance Criteria

1. IF the offers request fails with `partner_timeout`, `partner_unavailable`, `partner_contract` or `internal`, THEN THE Room_Door SHALL show "Nothing answers behind this door" with the plain line "Room prices could not be loaded" and a "Try again" Button that repeats only the offers request. [R05.1.1]
2. IF any request on the Room_Door answers `rate_limited`, THEN THE Room_Door SHALL show the shared "The spirits are restless" state with its live countdown in the section that failed, and SHALL enable its retry at zero. [R05.1.1]
3. WHILE the offers request is in flight, THE Room_Door SHALL show "Checking the rooms" in type in place of the Room_Tabs, and SHALL show no skeleton Key. (amended 2026-11-22, hotel overview) On the House_Tab this is the Rooms_Wait of Requirement 2, criterion 27 (R05.2.11), in the rooms' place beside the photographs; the polite live region still announces the words. [R05.3.9]
4. WHILE the content request is in flight, THE Room_Door SHALL show the hotel name from the navigation state, when present, as the `h1`. [R05.1.5]
5. IF the Search_Context is present but invalid (bad dates, rooms or start time), THEN THE Room_Door SHALL treat it as absent under Requirement 8 and SHALL NOT send an offers request. [R05.8.1]

### Requirement 12: Interfaces with the hall and the ledger

**User Story:** As a developer, I want the hand-overs with the hall and the ledger stated once, so that three specs built in parallel fit together.

#### Acceptance Criteria

1. THE Room_Door SHALL read the search keys of the query string (`loc`, `lt`, `ln`, `in`, `out`, `rooms`, `sort`, `stars`, `pmax`, `name`, `cur`) only through `decodeSearch` from `src/lib/handoff/search-url.ts`, and SHALL NOT read or write a `sid` or `st` query parameter. [R05.7.3]
2. THE Room_Door SHALL read the `searchId`, start time, hotel name and door index only through `readHotelNavState(location.state)` from `src/lib/handoff/hotel-nav-state.ts`, SHALL treat the `searchId` as an opaque string passed back exactly as received, and IF that returns null THEN SHALL treat the Search_Context as absent under Requirement 8, with the Check_Rates form prefilled from the decoded query. [R05.7.3]
3. THE Room_Door SHALL treat a valid `HotelNavState` as "reached from the hall", SHALL build every link back to results with `resultsHref` from `src/lib/handoff/`, and SHALL work without a navigation state. [R05.1.5]
4. THE Room_Door SHALL call brief 06 only through `createStay` from `src/lib/api/stays.ts` (the Create_Stay_Port) and SHALL import nothing from `src/features/ledger/` or `src/features/payment/`. [R05.6.2]
5. THE Room_Door SHALL export `ClosetBreakdown` and `CurseClause` from `src/components/` with plain data props, so that brief 06 renders the same breakdown and timeline on the payment page. These files, `shared/money.ts`, `shared/offer-terms.ts`, `shared/price-breakdown.ts`, `shared/cancellation-timeline.ts` and `shared/partner-time.ts` are owned by this spec; brief 06 only consumes them. [R05.4.1]

## Non-functional requirements

1. WHEN property content is cached at the edge, THE Room_Door SHALL show the hotel name and the first photograph within 1.5 s of opening, and SHALL render offers within 300 ms of their response.
2. THE Room_Door SHALL load only the first photograph eagerly, load later photographs on demand, and reserve each photograph's aspect ratio so that arriving photographs cause no layout shift.
3. THE Room_Door SHALL send one offers request per page load or refresh and SHALL NOT poll.
4. THE Room_Door SHALL make price, refundability and cancellation terms available as text to assistive technology, and every state SHALL show zero serious or critical axe violations at every fright level.
5. THE Raked_Total SHALL reserve its box before it is drawn, cause no layout shift and make no network request.
6. THE Walk_In and Walk_Out SHALL animate `transform` and `opacity` only, and no full-viewport brightness change SHALL take less than half a second.
7. THE Room_Door SHALL put no guest detail and no session id in a URL beyond the Search_Context keys.
8. THE Room_Door SHALL keep the haunting from blocking, delaying or faking the booking: the reserve path SHALL be reachable by keyboard alone at every fright level.

## Correctness properties

The properties are verified with fast-check in `describe("properties")` blocks colocated with the pure modules, with at least 100 runs each and failing seeds saved as regression cases. A property keeps its brief ID. P05.9 onwards are added by this spec.

- P05.1 (R05.4.3, R05.4.6) FOR ALL Offers with a tax amount, `beforeTax.amount + tax.amount = total.amount` exactly, all three in the Offer's currency and in integer minor units.
- P05.2 (R05.4.4) FOR ALL Offers without a tax amount, the breakdown has no `beforeTax` and no `tax`, and `total` equals the Offer total.
- P05.3 (R05.3.4, R05.5.6, R05.7.1) FOR ALL Offers, clocks and search start times, `selectable` is true if and only if the Offer is refundable, its free cancellation window ends after now, it has cancellation terms and the search is not Expired; and `blockedReason` is null exactly when `selectable` is true. (Amended 2026-11-26, owner ruling of 2026-11-21: any rate the partner returns can be booked, refundable or not. Only an expired offer is blocked, and every key still shows its cancellation terms. This line is superseded.)
- P05.4 (R05.3.1) FOR ALL lists of Offers, every Offer appears in exactly one Room_Group, and inside each group the order is non-decreasing in total amount.
- P05.5 (R05.5.2, R05.5.3) FOR ALL Offers, Timeline_Steps are in non-decreasing order of start time, at most one step is of kind `free` and it comes first, and no fee exceeds the Offer total.
- P05.6 (R05.3.2) FOR ALL Offers, the accessible label contains the room group name, the formatted total and one of the phrases "free cancellation" or "non-refundable".
- P05.7 (R05.3.10) FOR ALL lists of Offers, two Offers are in the same group if and only if their rooms have the same `propertyRoomId` values in the same order; groups are ordered by `fromTotal` ascending with null last; and `fromTotal` equals the smallest total among the group's Selectable Offers.
- P05.8 (R05.3.13) FOR ALL Offers, the real text total in the Key equals `formatMoney(offer.total, { whole: true })` (amended 2026-11-22, whole-number prices), and the drawn digits equal the digits of that whole total (the nearest whole major unit, halves up).
- P05.9 (R05.3.1, R05.3.8, R05.3.9) FOR ALL lists of Offers and every sequence of "Show more rooms" and "Show more rates" presses, the Keys rendered are a subset of the Offers with one Key per Offer id (no Key without an Offer, no Offer twice), at most 5 Raked_Totals are drawn per group, the drawn Keys before any press number at most 30 unless the first group alone has more, and after enough presses every Offer has a Key.
- P05.10 (R05.3.12) FOR ALL lists of Offers, the initial tab is the House_Tab (amended 2026-11-22, hotel overview; it was the first Room_Tab with a Selectable Offer) and the initial selection is empty.
- P05.11 (R05.4.5) FOR ALL property contents, the "Due at the hotel" lines contain every `fees.mandatory` and `fees.optional` line exactly once in order, are never added to the total, and are "None reported" if and only if the content is present and the fees and payment types are all empty; with no content the breakdown is `dueAtHotelUnavailable` and never "None reported".
- P05.12 (R05.4.7) FOR ALL totals and night counts from 1 to 30, the average per night times the nights differs from the total by at most half the night count in minor units, and the average is never negative. (amended 2026-11-22, whole-number prices): this holds for `perNightAverage`; the whole-unit average of the Reserve_Bar (`perNightAverageWhole`) is within half a major unit of the exact total divided by the nights.
- P05.13 (R05.5.5) FOR ALL partner timestamps, the displayed date and time carry the same year, month, day, hour and minute digits as the raw string, and the label matches the raw offset.
- P05.14 (R05.7.1, R05.7.2) FOR ALL clocks and start times, the offers are Expired if and only if a 410 was seen or now minus the start time exceeds the Search_Lifetime, and while Expired no Offer is Selectable and the selection is empty.
- P05.15 (R05.7.3, R05.8.2) FOR ALL valid search states and `HotelNavState` values, `readSearchContext` on the `hotelHref` query and that navigation state returns the same search fields and the `searchId` byte for byte; FOR ALL query strings and any navigation state value, `readSearchContext` returns a context or null, never throws, and never takes a `searchId` from the query string.
- P05.16 (R05.10.2) FOR ALL page states and sequences of dial changes, the selected tab, the selected Key, the Closet state, the revealed groups and rates and the photo indexes are unchanged.
- P05.17 (R05.3.11) FOR ALL Room_Groups, the Room_Tab label contains "from" and `formatMoney(fromTotal)` if and only if `fromTotal` is not null, and "no bookable rate" otherwise.
- P05.18 (testing rule on raked marks; R05.3.13) FOR ALL Keys drawn with `RakedText`, the plain text of the drawing equals the value drawn and the drawing is `aria-hidden`.

## Dependencies

- Foundation spec: the route `/hotel/:id`, the typed API client (`apiFetch`, `ApiClientError`), the shared error state (`ApiErrorState`, `classifyApiError`, `useCountdown`), `useRouteAnnouncer`.
- Design-system spec: the wrappers (Tabs, Listbox, Carousel, Dialog, Button, Date Picker, Number Input, Field), `RakedText`, `CostumeHeading`, `useFrightView()`, `useSound()` and the cue `key-jingle`.
- Partner-proxy spec: `GET /api/properties/:id`, `GET /api/properties/:id/images`, `GET /api/search/:searchId/rooms`, `POST /api/search` and the schemas in `shared/schemas/`.
- Front-desk-search spec: `src/lib/handoff/` (`decodeSearch`, `HotelNavState`, `readHotelNavState`, `hotelHref`, `resultsHref`, `onDoorOpened`, `doorSideOf`; `DoorOpened` carries `currency`), `SEARCH_LIFETIME_MS` in `shared/search-lifetime.ts`, the held-run return (R04.12.4), and the search client in `src/lib/api/`.
- Guest-ledger-and-payment-page spec: `createStay` in `src/lib/api/stays.ts` (the Create_Stay_Port; its request is `CreateStayRequest`, the same shape as `CreateStayInput`), and the route `/ledger/:stayId`.

## Open items

- OQ1 (owner decision): the property-limited search. The brief asks for `locationType` `property_id`; partner-proxy R5.16 rejects it by owner rule. This spec keeps the destination stopgap of `design.md`. Only the owner can re-admit `property_id`; until then the stopgap stands and R05.8.4 covers hotels it cannot search.
- Decided by the coordinator 2026-11-20: the `searchId` and start time travel only in `HotelNavState`, never in the URL (former OQ3), and `DoorOpened` carries `currency` (former OQ4).
- The time zone of partner timestamps without an offset (`UNZONED_LABEL`), the real search lifetime, and whether offers carry their own tax amount: verify on the developer portal.
- Whether `propertyRoomId` is always present. If it can be missing, the group key falls back to room name and bed summary (design) and the fallback is logged in `docs/kiro-log.md`.
- Whether `OfferRoom.images` is filled often enough to be worth a viewer per room. If it is usually empty, room panels open on the rates alone (R05.2.7).
- The visible text "Take this key" with the accessible name "Reserve this room", and "Back to the hall" with "Back to results", may fail WCAG 2.5.3 (label in name) for speech input. If a check fails, the plain meaning is shown as small visible text inside the Button. Settled 2026-11-21 by the coordinator (owner review): every costume control's accessible name is its visible costume words followed by the plain meaning ("Take this key, reserve this room", "Back to the hall, back to results"); axe flagged the old names as a serious label-content-name-mismatch. R05.6.1 and R05.9.3 are amended.
- 2026-11-21: the implementation notes and the questions still open for the owner are listed in `design.md`, "Implementation notes (2026-11-21)" and its "Open for owner" heading.
- Copy: `copy-voice.md` gives the curse clause the subheading "Cancellation policy"; the brief gives "Cancellation terms". This spec follows the brief.
- Which staging destinations return refundable offers reliably, for the e2e and demo paths.
