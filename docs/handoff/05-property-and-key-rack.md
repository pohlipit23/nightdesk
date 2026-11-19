# 05 - Property and key rack

Revised 2026-11-19 by the owner for the design direction "The Residential Floor, raked" (see `.kiro/steering/night-desk-design.md` and the mockup at `docs/design/residential-floor-mockup.html`). The file name and every existing requirement ID are unchanged. Requirements whose text changed are marked (changed). Requirements added in this revision are marked (new).

## Goal

Build the hotel page (`/hotel/:id`): the inside of that hotel's door. Real content and photos, live room offers as keys beside totals raked into the wood, a "skeletons in the closet" breakdown that exposes every tax and fee, and "the curse clause" that turns cancellation terms into a readable timeline. The guest leaves this page by reserving one refundable offer. The costume here exists to make price and cancellation terms clearer than a normal booking site does.

## Out of scope

- Backend routes for content, images and offers (brief 03); components, dial and sound (brief 02), including the `RakedText` component that draws raked marks.
- The hall, its doors and the walk towards a door (brief 04). This brief owns only what happens from the moment a door is opened.
- Creating the stay, the ledger and the payment page (brief 06). This brief calls `POST /api/stays` through a small interface and navigates on success.
- Reviews text, maps, and any invented story about the property.

## Requirements

Kiro: read the bundled UI SDK docs for Carousel, Dialog, Tabs and Listbox before coding. Use only the wrappers in `src/components/`.

### Story 1 - Property page
As a guest, I want to know what this hotel is before I look at rooms.

- R05.1.1 WHEN `/hotel/:id` opens THE SYSTEM SHALL request property content, the first image page and (if search context is present) room offers in parallel, and render each section as soon as its own data arrives.
- R05.1.2 THE SYSTEM SHALL show the hotel name as the page `h1`, with stars, address, guest rating with review count, and check-in and check-out times when present.
- R05.1.3 (changed) THE SYSTEM SHALL show the available description sections as headed sections (only keys that have text, in the order Overview, Rooms, Dining, Location, Amenities), plus lists for amenities and policies, inside the panel of the "The house" tab (R05.3.10). Tabs now carry the house and the rooms, so the description no longer has Tabs of its own.
- R05.1.4 THE SYSTEM SHALL render all partner text as plain text and SHALL NOT add any invented statement about the property.
- R05.1.5 (changed) IF content fails to load but offers load THEN THE SYSTEM SHALL still show the room tabs and their rates under the hotel name taken from the navigation state, with a notice that details are unavailable.
- R05.1.6 IF the property is not found THEN THE SYSTEM SHALL show the not-found state with a link back to the results for the same search.

### Story 2 - Photo gallery
As a guest, I want to look through the photos without them getting in my way.

- R05.2.1 (changed) THE SYSTEM SHALL render the property's photos in a Carousel with the accessible name "Photos of <hotel name>", inside the "The house" panel, using the `md` size, lazy loading every image after the first.
- R05.2.2 THE SYSTEM SHALL set each image `alt` to its caption, or "Photo N of <hotel name>" when there is none.
- R05.2.3 WHEN the guest is within 3 photos of the end and `hasMore` is true THE SYSTEM SHALL load the next image page.
- R05.2.4 (changed) WHEN the guest activates a photo or its "Full size" Button THE SYSTEM SHALL open it at `lg` size in a Dialog that closes on Escape and returns focus to the control that opened it. The Dialog SHALL always show the whole photograph with no mask and no colour grade.
- R05.2.5 THE SYSTEM SHALL NOT autoplay the Carousel.
- R05.2.6 IF there are no photos or an image fails THEN THE SYSTEM SHALL show a neutral placeholder or skip the failed image, without an error message.
- R05.2.7 (new) WHEN a room group (R05.3.10) has images in `OfferRoom.images` THE SYSTEM SHALL render them in that group's panel in a Carousel named "Photos of <room name>", under the same rules as R05.2.2 to R05.2.6. IF it has none THEN the panel SHALL show no photo viewer and no placeholder.
- R05.2.8 (new) WHILE the fright dial is at Dusk or Witching Hour THE SYSTEM SHALL show the current photo through the four gashes in the door, graded like lamplight, as described in the steering file. THE SYSTEM SHALL NOT draw anything into or over a photograph.
- R05.2.9 (new) IF the installed Carousel exposes its current slide THEN THE SYSTEM SHALL show a strip of thumbnails that jump to a photo, each with the accessible name "Photograph N, <caption>". IF it does not THEN THE SYSTEM SHALL omit the strip and keep Previous and Next.

### Story 3 - Keys and raked totals
As a guest, I want to compare the rooms I can actually book.

- R05.3.1 (changed) THE SYSTEM SHALL render one key per offer. Offers SHALL be grouped by the rooms they contain (R05.3.10). Inside each group the keys SHALL be sorted by total price ascending, in a single-select Listbox with the accessible name "Rates for <room name>".
- R05.3.2 THE SYSTEM SHALL label each key in full text: room name, board basis, bed summary, refundable or non-refundable, total price with currency (example: "Garden Twin, breakfast included, 2 single beds, free cancellation until 29 Oct, 412 USD total").
- R05.3.3 (changed) WHEN an offer covers more than one room THE SYSTEM SHALL put it in a group of its own kind, list every room (by `idx`) on that group's tab and in each key's label, and show one total per key.
- R05.3.4 (changed) THE SYSTEM SHALL show non-refundable offers and offers whose free cancellation deadline has passed as visible but not selectable (`aria-disabled="true"`), each with the note "Night Desk only books free-cancellation rates during the demo period". Their total SHALL still be shown, drawn raked through.
- R05.3.5 WHEN the guest selects a key THE SYSTEM SHALL play the `key-jingle` cue once, show that offer's price breakdown and cancellation timeline, and enable the reserve Button.
- R05.3.6 (changed) IF the offers list is empty THEN THE SYSTEM SHALL show the themed line "Nothing is raked on this door" with "No rooms left for these dates" and a "Change dates" action, and no room tabs.
- R05.3.7 IF offers exist but none is selectable THEN THE SYSTEM SHALL say so plainly and offer "Back to results".
- R05.3.8 (changed) THE SYSTEM SHALL show at most 30 keys in total, with a "Show more rooms" Button for the rest. Inside one group THE SYSTEM SHALL draw at most 5 raked totals; further offers in that group SHALL appear in a typeset list under a "Show more rates" Button, with the same labels and the same selection behaviour.
- R05.3.9 (changed) THE SYSTEM SHALL NOT draw any door, key, hook or mark that implies a room, a rate or a count the data does not contain. Scenery on this page is `aria-hidden` and follows the scenery rules in the steering file.
- R05.3.10 (new) THE SYSTEM SHALL present the page in Tabs with the accessible name "The house and its rooms": first "The house" (content and photos), then one tab per room group. A room group is every offer whose rooms have the same `propertyRoomId` values in the same order. Groups SHALL be ordered by their lowest selectable total ascending, with groups that have no selectable offer last.
- R05.3.11 (new) THE SYSTEM SHALL label each room tab with the room name, the occupancy when present, and "from <lowest selectable total>". A group with no selectable offer SHALL say "no bookable rate" in place of the price.
- R05.3.12 (new) WHEN the page opens with offers THE SYSTEM SHALL select the first room tab that has a selectable offer, or "The house" when none has. THE SYSTEM SHALL NOT select any key on the guest's behalf.
- R05.3.13 (new) THE SYSTEM SHALL draw each key's total with the shared `RakedText` component, SHALL include the same formatted total as real text in the option, SHALL mark the drawing `aria-hidden`, and SHALL show the currency in type beside it.
- R05.3.14 (new) THE SYSTEM SHALL show, in type beside each key, the board basis, the bed summary, and either "Free to cancel until <deadline>" or "Non-refundable".
- R05.3.15 (new) WHEN a key is selected THE SYSTEM SHALL show that state in type ("in your hand") as well as by the colour of its mark.

### Story 4 - Skeletons in the closet
As a guest, I want every cost in the open before I commit.

- R05.4.1 THE SYSTEM SHALL always show the selected offer's total price for the whole stay, outside the closet, without any interaction.
- R05.4.2 THE SYSTEM SHALL provide a disclosure headed "Skeletons in the closet" with the plain subtitle "Taxes and fees", closed by default, operable by keyboard.
- R05.4.3 WHEN opened THE SYSTEM SHALL list "Room price before tax", "Taxes" and "Total charged now", where the first two sum exactly to the total.
- R05.4.4 IF the offer has no tax amount THEN THE SYSTEM SHALL show the total with the line "Taxes are included; the provider gave no breakdown" and no computed tax row.
- R05.4.5 THE SYSTEM SHALL list every property `fees` and `onsite_payments` entry under "Due at the hotel (not included in the total)", or "None reported" when both are empty.
- R05.4.6 THE SYSTEM SHALL format money with `Intl.NumberFormat` in the search currency and compute only in integer minor units.
- R05.4.7 THE SYSTEM SHALL show the average price per night as a secondary figure, labelled as an average.
- R05.4.8 (new) THE SYSTEM SHALL typeset the total of R05.4.1 and every line of the closet. None of them is raked.

### Story 5 - The curse clause
As a guest, I want to know exactly when cancelling stops being free and what it costs after.

- R05.5.1 THE SYSTEM SHALL render a section headed "The curse clause" with the plain subtitle "Cancellation terms" for the selected offer.
- R05.5.2 WHEN the offer has a free cancellation deadline THE SYSTEM SHALL show "Free to cancel until <date and time>" as the first step.
- R05.5.3 THE SYSTEM SHALL render each `cancellations[]` entry as a step in time order with its window and fee ("From <start> to <end>: <fee>").
- R05.5.4 THE SYSTEM SHALL render the timeline as an ordered list in the DOM; the drawn timeline is decoration over the same list.
- R05.5.5 THE SYSTEM SHALL display deadlines exactly as provided, with the time zone label the partner documents (verify on the developer portal), and SHALL NOT convert them silently.
- R05.5.6 IF an offer has neither a deadline nor cancellation entries THEN THE SYSTEM SHALL show "No cancellation terms were provided" and treat the offer as not selectable.

### Story 6 - Reserve
As a guest, I want one clear action to take the room.

- R05.6.1 THE SYSTEM SHALL render a Button with the visible text "Take this key" and the accessible name "Reserve this room", disabled until a selectable key is selected.
- R05.6.2 WHEN pressed THE SYSTEM SHALL call `createStay({propertyId, searchId, offerId, search})` (implemented by brief 06 as `POST /api/stays`) and return that Promise from `onClick`.
- R05.6.3 WHEN the stay is created THE SYSTEM SHALL navigate to `/ledger/:stayId`.
- R05.6.4 IF creation fails with `offer_unavailable` THEN THE SYSTEM SHALL reload offers, clear the selection and show "That key has just been taken" with the plain line "This room is no longer available".
- R05.6.5 IF creation fails with `search_expired` THEN THE SYSTEM SHALL apply the expiry handling in Story 7.
- R05.6.6 (new) THE SYSTEM SHALL keep the total and the reserve Button visible while the rates scroll: fixed at the foot of the rates column on wide screens and at the foot of the viewport on narrow ones.

### Story 7 - Offer expiry
As a guest, I want stale prices caught before I rely on them.

- R05.7.1 THE SYSTEM SHALL treat offers as expired when the rooms route answers 410 `search_expired` or when more than 15 minutes have passed since the search started (actual lifetime: verify on the developer portal).
- R05.7.2 WHEN offers expire THE SYSTEM SHALL disable every key and the reserve Button, clear the selection, and show "The night has moved on" with the plain line "These prices have expired".
- R05.7.3 WHEN the guest presses "Search again" THE SYSTEM SHALL run a new search for the same dates and party limited to this property (`locationType` `property_id`), then load fresh offers with the new `searchId` and update the URL.
- R05.7.4 IF the new search returns no offers THEN THE SYSTEM SHALL show the empty state of R05.3.6.
- R05.7.5 WHILE a refresh is running THE SYSTEM SHALL keep hotel content and photos visible.

### Story 8 - Arriving without a search
As a guest opening a shared hotel link, I want to check rates without going back to the front desk.

- R05.8.1 (changed) WHEN `/hotel/:id` opens without valid search parameters THE SYSTEM SHALL show content and photos in "The house", and in place of the room tabs a compact "Check rates" form (stay dates and guests, reusing the brief 04 fields).
- R05.8.2 (changed) WHEN that form is submitted THE SYSTEM SHALL run the property-limited search of R05.7.3 and show the room tabs.

### Story 9 - Walking in and out (new)
As a guest, I want opening a door to feel like going through it, and I want to get back to where I was.

- R05.9.1 (new) WHEN the guest opens a door in the hall THE SYSTEM SHALL start the requests of R05.1.1 at once and play the walk-in transition (the view turns to the door, the door swings in, the view pushes through) before showing this page. The transition SHALL take no longer than 1.6 s and SHALL NOT wait for data.
- R05.9.2 (new) WHEN this page is shown THE SYSTEM SHALL move focus to the `h1`.
- R05.9.3 (new) THE SYSTEM SHALL render a Button with the visible text "Back to the hall" and the accessible name "Back to results". WHEN it is pressed, or the browser goes back, THE SYSTEM SHALL return to the results for the same search at the door the guest came through, with focus on that door's control.
- R05.9.4 (new) WHILE `prefers-reduced-motion: reduce` applies or the fright dial is at Lights On THE SYSTEM SHALL replace both transitions with a cut.
- R05.9.5 (new) WHEN `/hotel/:id` is loaded directly THE SYSTEM SHALL show the page with no transition.

### Story 10 - Lights On (new)
As a guest who wants a plain booking page, I want the same information with the house switched off.

- R05.10.1 (new) WHILE the fright dial is at Lights On THE SYSTEM SHALL typeset every total, show photographs whole and ungraded in a plain Carousel, and render no scenery. Tabs, Listbox, closet, curse clause and reserve Button SHALL be the same components with the same data.
- R05.10.2 (new) WHEN the dial changes THE SYSTEM SHALL keep the selected tab, the selected key, the open or closed closet and the current photo.

## Design

### Files

```
src/features/property/PropertyPage.tsx, PropertyHeader.tsx, DescriptionSections.tsx, PhotoCarousel.tsx, PhotoGashes.tsx
src/features/property/RoomTabs.tsx, RoomRates.tsx, RateOption.tsx
src/features/property/ClosetBreakdown.tsx, CurseClause.tsx, ReserveBar.tsx, CheckRatesForm.tsx, WalkIn.tsx
src/features/property/usePropertyData.ts, useOffers.ts, offerRules.ts, roomGroups.ts, priceBreakdown.ts, cancellationTimeline.ts
src/lib/api/stays.ts            (createStay interface; real implementation arrives with brief 06)
```

Renamed from the first version of this brief: `DescriptionTabs` is now `DescriptionSections`, `KeyRack` is `RoomRates`, `KeyOption` is `RateOption`. `EmptyHooks` is gone. `PhotoGashes` only masks and grades the Carousel's current image; it holds no state. `RakedText` comes from `src/components/` (brief 02).

`ClosetBreakdown` and `CurseClause` take plain data props so brief 06 can reuse them on the payment page.

### Layout

Wide screens: a row of room plates (the Tabs list) across the top of the door. Under it two columns: the photographs on the left, the rates on the right, with the total and the reserve Button fixed at the foot of the right column.

Narrow screens: one column. Room plates, then the rates, then the photographs, with the total and the reserve Button fixed at the foot of the viewport. The rates come first so the page does not open on a photo with the prices below the fold.

### Data shapes

```ts
export interface OfferView {
  offer: Offer;                                   // from shared/, brief 03
  selectable: boolean;
  blockedReason: "non_refundable" | "deadline_passed" | "no_terms" | "expired" | null;
  label: string;                                  // full accessible label, R05.3.2
}
export interface RoomGroup {
  key: string;                                    // propertyRoomId values joined in room idx order
  name: string;                                   // room names joined with " and "
  rooms: OfferRoom[];                             // from the group's first offer
  images: string[];                               // union of rooms[].images, first room first, no duplicates
  offers: OfferView[];                            // total ascending
  fromTotal: Money | null;                        // lowest selectable total, null when none is selectable
}
export interface PriceBreakdown {
  beforeTax: Money | null; tax: Money | null; total: Money;     // beforeTax + tax = total when tax is present
  perNightAverage: Money; dueAtHotel: string[];
}
export interface TimelineStep { kind: "free" | "fee"; from: string | null; to: string | null; fee: Money | null; text: string }
export function toOfferView(offer: Offer, now: Date, searchStartedAt: number): OfferView;
export function groupOffers(views: OfferView[]): RoomGroup[];
export function breakDown(offer: Offer, property: PropertyContent | null, nights: number): PriceBreakdown;
export function toTimeline(offer: Offer): TimelineStep[];
export interface CreateStayInput { propertyId: string; searchId: string; offerId: string; search: { checkIn: string; checkOut: string; rooms: { adults: number; children: number[] }[]; currency: string } }
```

### Page flow

```mermaid
sequenceDiagram
  participant G as Guest
  participant S as SPA /hotel/:id
  participant W as Worker /api
  G->>S: open a door in the hall
  par content
    S->>W: GET /api/properties/:id
  and photos
    S->>W: GET /api/properties/:id/images
  and offers
    S->>W: GET /api/search/:searchId/rooms?propertyId=
  end
  S-->>G: walk-in transition, then the room door
  W-->>S: content, photos, offers (each renders on arrival)
  G->>S: choose a room plate, then a key
  S-->>G: key jingle, mark runs red, closet breakdown, curse clause
  G->>S: Take this key
  S->>W: POST /api/stays
  alt held
    W-->>S: 201 stayId
    S-->>G: navigate /ledger/:stayId
  else search_expired
    W-->>S: 410
    S-->>G: "The night has moved on", Search again
  end
```

### Error handling

| Condition | What the guest sees in costume | Plain meaning | Recovery |
|---|---|---|---|
| Content fails, offers load | Notice above the room plates | Hotel details are unavailable right now | Rates still work; "Try again" for details |
| Offers fail (5xx, timeout) | "Nothing answers behind this door" | Room prices could not be loaded | "Try again" reloads offers only |
| `search_expired` or 15 minute age | "The night has moved on" | These prices have expired | "Search again" (R05.7.3) |
| No offers | "Nothing is raked on this door" | No rooms left for these dates | "Change dates" |
| Offers but none selectable | Totals shown raked through, each with its reason | Only free-cancellation rates can be booked here | "Back to results" |
| `offer_unavailable` on reserve | "That key has just been taken" | This room is no longer available | Offers reload, pick another |
| `rate_limited` | "The spirits are restless" with countdown | Too many requests | Retry at zero |
| Property not found | "No such door on this floor" | Hotel not found | Link back to results |

## Non-functional

- Hotel name and first photo visible within 1.5 s on a cached property; offers render within 300 ms of their response.
- Only the first photo loads eagerly; later photos load on demand; no layout shift when photos arrive (reserve aspect ratio).
- One offers request per page load or refresh; no polling.
- Price, refundability and cancellation terms are available as text to assistive technology; all states pass axe with zero serious or critical violations, at every fright level.
- A raked total reserves its box before it is drawn, so drawing causes no layout shift, and drawing makes no network request.
- The walk-in transition runs on transforms and opacity only.

## Correctness properties

- P05.1 (R05.4.3, R05.4.6) For any offer with a tax amount, `beforeTax.amount + tax.amount = total.amount` exactly, all in the same currency and in integer minor units.
- P05.2 (R05.4.4) For any offer without a tax amount, the breakdown has no `beforeTax` and no `tax`, and `total` equals the offer total.
- P05.3 (R05.3.4, R05.5.6, R05.7.1) For any offer, clock and search start time, `selectable` is true if and only if the offer is refundable, its free cancellation deadline is in the future, terms exist and the search is not expired.
- P05.4 (changed; R05.3.1) For any list of offers, every offer appears in exactly one group, and inside each group the order is non-decreasing in total amount.
- P05.5 (R05.5.2, R05.5.3) For any offer, timeline steps are in non-decreasing time order, at most one step is of kind `free` and it comes first, and no fee exceeds the offer total.
- P05.6 (R05.3.2) For any offer, the accessible label contains the room name, the total amount and one of the words "free cancellation" or "non-refundable".
- P05.7 (new; R05.3.10) For any list of offers, two offers are in the same group if and only if their rooms have the same `propertyRoomId` values in the same order. Groups are ordered by `fromTotal` ascending with null last, and `fromTotal` equals the smallest total among the group's selectable offers.
- P05.8 (new; R05.3.13) For any offer, the text twin of its raked total equals the total as formatted by R05.4.6.

## Dependencies

- Brief 02 (wrappers, `key-jingle` cue), brief 03 (content, images, rooms routes and shared types), brief 04 (navigation contract, search fields, search hook).
- Brief 06 supplies the real `createStay`.
- (new) Brief 02 supplies `RakedText` (Story 8 there) and the presentation flag from `useFrightView` (R02.3.7), which is how this page tells Lights On from the full presentation. Brief 04 supplies the hall, the `DoorOpened` signal that starts R05.9.1 (R04.12.2), and the return to the same door for R05.9.3 (R04.12.4).

## Decisions already made (do not change)

- Key rack: each brass key is an offer, driven by live offers per property. Must-ship. (Amended 2026-11-19 by the owner: the keys now hang on the room door beside their raked totals, grouped by room, instead of on one rack. Each key is still exactly one offer.)
- "Skeletons in the closet" lists every tax and on-site fee from `price_info.tax_amount`, property `fees` and `onsite_payments`. Must-ship.
- "The curse clause" shows until when the stay can be cancelled for free and what it costs after, from `cancellations[]` and `free_cancellation_deadline`. Must-ship.
- Refundable offers only can be booked.
- Offers live only for minutes and are never cached.
- Never claim a real named hotel is haunted. The haunting lives in the frame (the desk, the staff, the UI).
- Room offers are rendered with UI SDK components, never as bare clickable divs; async buttons return their Promise.
- (Added 2026-11-19 by the owner) The room is the "raked" version: totals are drawn as claw marks, photographs show through gashes in the door, and everything else is typeset.
- (Added 2026-11-19 by the owner) Nothing is drawn into or over a hotel's photograph, and the whole photograph is always one action away.

## Open questions

- Exact shapes of property `fees` and `onsite_payments` (free text or structured), whether offers carry their own tax amount, the time zone of cancellation deadlines, and the real lifetime of a search: verify on the developer portal.
- Which staging destinations return refundable offers reliably (plan section 9).
- (new) Whether the installed Carousel exposes its current slide (R05.2.9), and whether the Tabs list can sit in a custom row without wrapper elements getting in the way. Read the bundled docs before building the layout.
- (new) Whether `OfferRoom.images` is filled often enough to be worth a viewer per room (R05.2.7). If it is usually empty, room panels open on the rates alone.
- (new) Whether `propertyRoomId` is always present. If it can be missing, group by room name and bed summary instead and say so in `docs/kiro-log.md`.
