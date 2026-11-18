# 05 - Property and key rack

## Goal

Build the hotel page (`/hotel/:id`): real content and photos, live room offers hung on a key rack, a "skeletons in the closet" breakdown that exposes every tax and fee, and "the curse clause" that turns cancellation terms into a readable timeline. The guest leaves this page by reserving one refundable offer. The costume here exists to make price and cancellation terms clearer than a normal booking site does.

## Out of scope

- Backend routes for content, images and offers (brief 03); components, dial and sound (brief 02).
- Creating the stay, the ledger and the payment page (brief 06). This brief calls `POST /api/stays` through a small interface and navigates on success.
- Reviews text, maps, and any invented story about the property.

## Requirements

Kiro: read the bundled UI SDK docs for Carousel, Dialog, Tabs and Listbox before coding. Use only the wrappers in `src/components/`.

### Story 1 - Property page
As a guest, I want to know what this hotel is before I look at rooms.

- R05.1.1 WHEN `/hotel/:id` opens THE SYSTEM SHALL request property content, the first image page and (if search context is present) room offers in parallel, and render each section as soon as its own data arrives.
- R05.1.2 THE SYSTEM SHALL show the hotel name as the page `h1`, with stars, address, guest rating with review count, and check-in and check-out times when present.
- R05.1.3 THE SYSTEM SHALL show the available description sections in Tabs (only keys that have text, in the order Overview, Rooms, Dining, Location, Amenities), plus lists for amenities and policies.
- R05.1.4 THE SYSTEM SHALL render all partner text as plain text and SHALL NOT add any invented statement about the property.
- R05.1.5 IF content fails to load but offers load THEN THE SYSTEM SHALL still show the key rack under the hotel name taken from the navigation state, with a notice that details are unavailable.
- R05.1.6 IF the property is not found THEN THE SYSTEM SHALL show the not-found state with a link back to the results for the same search.

### Story 2 - Photo gallery
As a guest, I want to look through the photos without them getting in my way.

- R05.2.1 THE SYSTEM SHALL render photos in a Carousel with the accessible name "Photos of <hotel name>", using the `md` size, lazy loading every image after the first.
- R05.2.2 THE SYSTEM SHALL set each image `alt` to its caption, or "Photo N of <hotel name>" when there is none.
- R05.2.3 WHEN the guest is within 3 photos of the end and `hasMore` is true THE SYSTEM SHALL load the next image page.
- R05.2.4 WHEN the guest activates a photo THE SYSTEM SHALL open it at `lg` size in a Dialog that closes on Escape and returns focus to the photo.
- R05.2.5 THE SYSTEM SHALL NOT autoplay the Carousel.
- R05.2.6 IF there are no photos or an image fails THEN THE SYSTEM SHALL show a neutral placeholder or skip the failed image, without an error message.

### Story 3 - Key rack
As a guest, I want to compare the rooms I can actually book.

- R05.3.1 THE SYSTEM SHALL render one key per offer, sorted by total price ascending, inside a single-select Listbox with the accessible name "Rooms and rates".
- R05.3.2 THE SYSTEM SHALL label each key in full text: room name, board basis, bed summary, refundable or non-refundable, total price with currency (example: "Garden Twin, breakfast included, 2 single beds, free cancellation until 29 Oct, 412 USD total").
- R05.3.3 WHEN an offer covers more than one room THE SYSTEM SHALL list every room (by `idx`) under one key with one total.
- R05.3.4 THE SYSTEM SHALL show non-refundable offers and offers whose free cancellation deadline has passed as visible but not selectable (`aria-disabled="true"`), each with the note "Night Desk only books free-cancellation rates during the demo period".
- R05.3.5 WHEN the guest selects a key THE SYSTEM SHALL play the `key-jingle` cue once, show that offer's price breakdown and cancellation timeline, and enable the reserve Button.
- R05.3.6 IF the offers list is empty THEN THE SYSTEM SHALL show a rack of empty hooks with "No rooms left for these dates" and a "Change dates" action.
- R05.3.7 IF offers exist but none is selectable THEN THE SYSTEM SHALL say so plainly and offer "Back to results".
- R05.3.8 THE SYSTEM SHALL show at most 30 keys, with a "Show more rooms" Button for the rest.
- R05.3.9 THE SYSTEM SHALL draw empty hooks only as `aria-hidden` decoration or for the empty state, and SHALL NOT imply any count of sold rooms that the data does not contain.

### Story 4 - Skeletons in the closet
As a guest, I want every cost in the open before I commit.

- R05.4.1 THE SYSTEM SHALL always show the selected offer's total price for the whole stay, outside the closet, without any interaction.
- R05.4.2 THE SYSTEM SHALL provide a disclosure headed "Skeletons in the closet" with the plain subtitle "Taxes and fees", closed by default, operable by keyboard.
- R05.4.3 WHEN opened THE SYSTEM SHALL list "Room price before tax", "Taxes" and "Total charged now", where the first two sum exactly to the total.
- R05.4.4 IF the offer has no tax amount THEN THE SYSTEM SHALL show the total with the line "Taxes are included; the provider gave no breakdown" and no computed tax row.
- R05.4.5 THE SYSTEM SHALL list every property `fees` and `onsite_payments` entry under "Due at the hotel (not included in the total)", or "None reported" when both are empty.
- R05.4.6 THE SYSTEM SHALL format money with `Intl.NumberFormat` in the search currency and compute only in integer minor units.
- R05.4.7 THE SYSTEM SHALL show the average price per night as a secondary figure, labelled as an average.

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

### Story 7 - Offer expiry
As a guest, I want stale prices caught before I rely on them.

- R05.7.1 THE SYSTEM SHALL treat offers as expired when the rooms route answers 410 `search_expired` or when more than 15 minutes have passed since the search started (actual lifetime: verify on the developer portal).
- R05.7.2 WHEN offers expire THE SYSTEM SHALL disable every key and the reserve Button, clear the selection, and show "The night has moved on" with the plain line "These prices have expired".
- R05.7.3 WHEN the guest presses "Search again" THE SYSTEM SHALL run a new search for the same dates and party limited to this property (`locationType` `property_id`), then load fresh offers with the new `searchId` and update the URL.
- R05.7.4 IF the new search returns no offers THEN THE SYSTEM SHALL show the empty state of R05.3.6.
- R05.7.5 WHILE a refresh is running THE SYSTEM SHALL keep hotel content and photos visible.

### Story 8 - Arriving without a search
As a guest opening a shared hotel link, I want to check rates without going back to the front desk.

- R05.8.1 WHEN `/hotel/:id` opens without valid search parameters THE SYSTEM SHALL show content and photos, and in place of the key rack a compact "Check rates" form (stay dates and guests, reusing the brief 04 fields).
- R05.8.2 WHEN that form is submitted THE SYSTEM SHALL run the property-limited search of R05.7.3 and show the key rack.

## Design

### Files

```
src/features/property/PropertyPage.tsx, PropertyHeader.tsx, DescriptionTabs.tsx, PhotoCarousel.tsx
src/features/property/KeyRack.tsx, KeyOption.tsx, EmptyHooks.tsx
src/features/property/ClosetBreakdown.tsx, CurseClause.tsx, ReserveBar.tsx, CheckRatesForm.tsx
src/features/property/usePropertyData.ts, useOffers.ts, offerRules.ts, priceBreakdown.ts, cancellationTimeline.ts
src/lib/api/stays.ts            (createStay interface; real implementation arrives with brief 06)
```

`ClosetBreakdown` and `CurseClause` take plain data props so brief 06 can reuse them on the payment page.

### Data shapes

```ts
export interface OfferView {
  offer: Offer;                                   // from shared/, brief 03
  selectable: boolean;
  blockedReason: "non_refundable" | "deadline_passed" | "no_terms" | "expired" | null;
  label: string;                                  // full accessible label, R05.3.2
}
export interface PriceBreakdown {
  beforeTax: Money | null; tax: Money | null; total: Money;     // beforeTax + tax = total when tax is present
  perNightAverage: Money; dueAtHotel: string[];
}
export interface TimelineStep { kind: "free" | "fee"; from: string | null; to: string | null; fee: Money | null; text: string }
export function toOfferView(offer: Offer, now: Date, searchStartedAt: number): OfferView;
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
  G->>S: open hotel from results
  par content
    S->>W: GET /api/properties/:id
  and photos
    S->>W: GET /api/properties/:id/images
  and offers
    S->>W: GET /api/search/:searchId/rooms?propertyId=
  end
  W-->>S: content, photos, offers (each renders on arrival)
  G->>S: select a key
  S-->>G: key jingle, closet breakdown, curse clause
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
| Content fails, offers load | Notice above the rack | Hotel details are unavailable right now | Rack still works; "Try again" for details |
| Offers fail (5xx, timeout) | "The key cabinet is stuck" | Room prices could not be loaded | "Try again" reloads offers only |
| `search_expired` or 15 minute age | "The night has moved on" | These prices have expired | "Search again" (R05.7.3) |
| No offers | Rack of empty hooks | No rooms left for these dates | "Change dates" |
| Offers but none selectable | Keys shown greyed with reason | Only free-cancellation rates can be booked here | "Back to results" |
| `offer_unavailable` on reserve | "That key has just been taken" | This room is no longer available | Offers reload, pick another |
| `rate_limited` | "The spirits are restless" with countdown | Too many requests | Retry at zero |
| Property not found | "No such door on this floor" | Hotel not found | Link back to results |

## Non-functional

- Hotel name and first photo visible within 1.5 s on a cached property; offers render within 300 ms of their response.
- Only the first photo loads eagerly; later photos load on demand; no layout shift when photos arrive (reserve aspect ratio).
- One offers request per page load or refresh; no polling.
- Price, refundability and cancellation terms are available as text to assistive technology; all states pass axe with zero serious or critical violations.

## Correctness properties

- P05.1 (R05.4.3, R05.4.6) For any offer with a tax amount, `beforeTax.amount + tax.amount = total.amount` exactly, all in the same currency and in integer minor units.
- P05.2 (R05.4.4) For any offer without a tax amount, the breakdown has no `beforeTax` and no `tax`, and `total` equals the offer total.
- P05.3 (R05.3.4, R05.5.6, R05.7.1) For any offer, clock and search start time, `selectable` is true if and only if the offer is refundable, its free cancellation deadline is in the future, terms exist and the search is not expired.
- P05.4 (R05.3.1) For any list of offers, the rack order is non-decreasing in total amount and contains every offer exactly once.
- P05.5 (R05.5.2, R05.5.3) For any offer, timeline steps are in non-decreasing time order, at most one step is of kind `free` and it comes first, and no fee exceeds the offer total.
- P05.6 (R05.3.2) For any offer, the accessible label contains the room name, the total amount and one of the words "free cancellation" or "non-refundable".

## Dependencies

- Brief 02 (wrappers, `key-jingle` cue), brief 03 (content, images, rooms routes and shared types), brief 04 (navigation contract, search fields, search hook).
- Brief 06 supplies the real `createStay`.

## Decisions already made (do not change)

- Key rack: each brass key is an offer, driven by live offers per property. Must-ship.
- "Skeletons in the closet" lists every tax and on-site fee from `price_info.tax_amount`, property `fees` and `onsite_payments`. Must-ship.
- "The curse clause" shows until when the stay can be cancelled for free and what it costs after, from `cancellations[]` and `free_cancellation_deadline`. Must-ship.
- Refundable offers only can be booked.
- Offers live only for minutes and are never cached.
- Never claim a real named hotel is haunted. The haunting lives in the frame (the desk, the staff, the UI).
- Room offers are rendered with UI SDK components, never as bare clickable divs; async buttons return their Promise.

## Open questions

- Exact shapes of property `fees` and `onsite_payments` (free text or structured), whether offers carry their own tax amount, the time zone of cancellation deadlines, and the real lifetime of a search: verify on the developer portal.
- Which staging destinations return refundable offers reliably (plan section 9).
