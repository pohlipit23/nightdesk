# 06 - Guest ledger and payment page

## Goal

Carry a chosen room from "reserved" to "ready to pay". This brief adds the `StaySession` Durable Object that owns one stay's state machine, the `/api/stays*` routes, the cart hold, the guest ledger form built from the partner's dynamic field list, prebook with honest price-change handling, and the payment page with its full summary. The "Pay the ferryman" control is present but inactive behind a `PaymentProvider` interface that phase 2 fills in.

## Out of scope

- Taking payment, the book call, confirmation, cancel, Night Audit, booking limits per email (phase 2). Phase 2 states are reserved in the type but unreachable.
- The price breakdown and cancellation timeline components themselves (brief 05, reused here).
- Accounts, saved guests, or any storage of guest details in the browser.

## Requirements

Partner shapes for cart, options, travelers, contact and prebook: verify on the developer portal before coding. Kiro: read the bundled UI SDK docs for Field, Input, Select, Alert Dialog and Button first.

### Story 1 - StaySession and its state machine
As the operator, I want one consistent owner for each stay so steps cannot run out of order or twice.

- R06.1.1 THE SYSTEM SHALL create one `StaySession` Durable Object per stay, addressed by a random UUID `stayId`, persisting its record in the object's SQLite storage.
- R06.1.2 THE SYSTEM SHALL allow only the transitions `created -> held -> travelers_saved -> contact_saved -> prebooked -> ready_for_payment`, plus the side states `price_changed`, `expired` and `failed`, exactly as drawn in the Design section.
- R06.1.3 THE SYSTEM SHALL bind each stay to the session id that created it; IF another session requests it THEN THE SYSTEM SHALL respond 404 `not_found`.
- R06.1.4 IF a route is called in a state that does not allow it THEN THE SYSTEM SHALL respond 409 with code `invalid_state` and the current state in the message, and make no partner call.
- R06.1.5 THE SYSTEM SHALL process the mutating calls of one stay strictly one at a time; WHEN a call repeats a step that already succeeded with the same input THE SYSTEM SHALL return the current view without a new partner call.
- R06.1.6 WHEN 30 minutes have passed since the hold was created (actual hold lifetime: verify on the developer portal) and the stay is not in a phase 2 state THE SYSTEM SHALL move it to `expired` through a Durable Object alarm.
- R06.1.7 WHEN 24 hours have passed since creation THE SYSTEM SHALL delete all traveler and contact data from the object.
- R06.1.8 THE SYSTEM SHALL declare the phase 2 states (`paying`, `booking`, `confirmed`, `payment_failed`, `booking_failed`, `cancelled`) in the state type and reject every transition into them in phase 1.

### Story 2 - Create the stay (supplier hold)
As a guest, I want the room held for me the moment I take the key.

- R06.2.1 WHEN `POST /api/stays` receives `{propertyId, searchId, offerId, search}` THE SYSTEM SHALL re-fetch the offers for that search and property on the server and take price, refundability and cancellation terms from that response, not from the browser.
- R06.2.2 IF the offer is absent THEN THE SYSTEM SHALL respond 409 `offer_unavailable`; IF the search has expired THEN 410 `search_expired`; IF the offer is not refundable THEN 400 `invalid_request`.
- R06.2.3 WHEN the offer is valid THE SYSTEM SHALL call `POST /shopping/{property_id}` with `{vertical: "hotel", searchId, meta: {offer_id}}`, store the returned `shoppingId` in the stay, move to `held` and respond 201 with the `StayView`.
- R06.2.4 THE SYSTEM SHALL send the stored `shoppingId` as `X-Shopping-Id` on every later partner call for that stay and SHALL NOT send it to the browser.
- R06.2.5 IF the cart response reports a changed price (`price_changed` flag, or a total different from the offer total) THEN THE SYSTEM SHALL record the old and new totals and enter `price_changed`.
- R06.2.6 IF a session already has 3 stays that are not `expired` or `failed` THEN THE SYSTEM SHALL respond 429 with code `too_many_stays` and create no hold.
- R06.2.7 IF the cart call fails or times out (20 seconds) THEN THE SYSTEM SHALL mark the stay `failed` and respond with the mapped error; it SHALL NOT retry the call.

### Story 3 - Read the stay and its fields
As a guest, I want to reload any step and find my stay as I left it.

- R06.3.1 WHEN `GET /api/stays/:id` is called THE SYSTEM SHALL return the `StayView`: state, hotel and offer summary, totals, cancellation terms, saved travelers and contact, any pending price change, and `expiresAt`.
- R06.3.2 WHEN `GET /api/stays/:id/fields` is called THE SYSTEM SHALL fetch `GET /shopping/options` for the groups `travelers` and `booking-contacts`, normalize them to `FieldDef[]`, store them in the stay and return them; later calls return the stored list.
- R06.3.3 THE SYSTEM SHALL mark a field required when the partner marks it mandatory for hotels (`importance` and `product_condition.products.hotel`; exact rule: verify on the developer portal).
- R06.3.4 THE SYSTEM SHALL map unknown partner field types to a text field and keep the partner key unchanged.
- R06.3.5 WHEN the SPA opens `/ledger/:stayId` or `/payment/:stayId` THE SYSTEM SHALL route by state: ledger for `held`, `travelers_saved`, `contact_saved`; payment page for `ready_for_payment`; the price dialog for `price_changed`; a lapse page for `expired` and `failed`.

### Story 4 - The guest ledger
As a guest, I want to sign in once, with only the fields this booking needs.

- R06.4.1 THE SYSTEM SHALL render one group per room ("Room N - <room name>") with one traveler block per adult and child from the search, the first adult of room 1 marked "Lead guest".
- R06.4.2 THE SYSTEM SHALL render each field with the Field wrapper: visible label, required marker, description when given, and the correct `autocomplete` token (`given-name`, `family-name`, `email`, `tel`, `country`, `street-address`, `postal-code`).
- R06.4.3 THE SYSTEM SHALL validate on blur and on submit: required fields non-empty; names 1 to 60 characters; email in a valid address format and 254 characters or fewer; phone 7 to 15 digits with an optional leading plus; child age equal to the age given in the search.
- R06.4.4 WHEN a field changes from invalid or empty to valid THE SYSTEM SHALL play the `pen-scratch` cue, at most once per field and at most once per 500 ms overall.
- R06.4.5 THE SYSTEM SHALL state every error in plain words under its field ("Enter a valid email address") and move focus to the first invalid field on submit.
- R06.4.6 WHEN the guest saves the travelers section THE SYSTEM SHALL call `PUT /api/stays/:id/travelers`; WHEN the guest saves the contact section THE SYSTEM SHALL call `PUT /api/stays/:id/contact`.
- R06.4.7 THE SYSTEM SHALL show, next to the contact email, the notice "Your booking confirmation will be sent to this address by the booking provider".
- R06.4.8 THE SYSTEM SHALL keep unsaved ledger values in memory only and SHALL NOT write guest details to localStorage, sessionStorage or the URL.
- R06.4.9 THE SYSTEM SHALL keep the stay summary (hotel, dates, room, total, hold expiry time) visible beside the ledger at all times.

### Story 5 - Saving travelers and contact
As the operator, I want the server to be the final check on guest data.

- R06.5.1 WHEN `PUT /api/stays/:id/travelers` is called in `held`, `travelers_saved` or `contact_saved` THE SYSTEM SHALL validate against the stored `FieldDef[]`, check that the travelers per room match the search occupancy, set each traveler's `room` to the matching offer `rooms[].idx`, and call `POST /shopping/travelers`.
- R06.5.2 WHEN that call succeeds from `held` THE SYSTEM SHALL move to `travelers_saved`; from a later state it SHALL keep the state.
- R06.5.3 WHEN `PUT /api/stays/:id/contact` is called in `travelers_saved` or `contact_saved` THE SYSTEM SHALL validate, call `POST /shopping/contact` and move to (or stay in) `contact_saved`.
- R06.5.4 IF server validation fails THEN THE SYSTEM SHALL respond 400 `invalid_request` with a `fields` map of field key to plain message, and make no partner call.
- R06.5.5 IF the partner rejects a value THEN THE SYSTEM SHALL map the rejection to the matching field key where it can, else to a form-level message, and keep the state unchanged.
- R06.5.6 THE SYSTEM SHALL send the partner only keys present in the stored field list.

### Story 6 - Prebook
As a guest, I want price and availability confirmed before I am asked to pay.

- R06.6.1 WHEN `POST /api/stays/:id/prebook` is called in `contact_saved` THE SYSTEM SHALL call `POST /shopping/prebook` with `X-Vertical: hotel` and a 30 second timeout.
- R06.6.2 IF the response has a non-empty `error_items` THEN THE SYSTEM SHALL move to `failed` with reason `room_unavailable`.
- R06.6.3 WHEN the response has no error items and the confirmed total equals the last total the guest has seen THE SYSTEM SHALL move through `prebooked` to `ready_for_payment`.
- R06.6.4 IF the confirmed total differs from the last total the guest has seen THEN THE SYSTEM SHALL move to `price_changed`, recording both totals and `resumeTo: "ready_for_payment"`.
- R06.6.5 IF the prebook call times out or returns a 5xx THEN THE SYSTEM SHALL keep the stay in `contact_saved` and respond with the mapped error, so the guest can try again.
- R06.6.6 WHEN the guest presses "Continue to payment" on the ledger THE SYSTEM SHALL save any unsaved section, call prebook, and navigate to `/payment/:stayId` on `ready_for_payment`.

### Story 7 - The price has shifted
As a guest, I want to be told, and to agree, before I pay a price different from the one I chose.

- R06.7.1 WHILE a stay is in `price_changed` THE SYSTEM SHALL show an Alert Dialog titled "The price has shifted" with the plain subtitle "The price changed since you chose this room", the old total, the new total and the difference with its direction.
- R06.7.2 THE SYSTEM SHALL offer exactly two actions: "Accept new price" and "Choose another room"; Escape SHALL close the dialog and leave a banner with the same two actions, with every forward action disabled until one is chosen.
- R06.7.3 WHEN the guest accepts THE SYSTEM SHALL call `POST /api/stays/:id/acknowledge-price` with the new total; IF it equals the recorded new total THEN THE SYSTEM SHALL record the acknowledgement and move to the recorded `resumeTo` state.
- R06.7.4 IF the acknowledged total does not equal the recorded new total THEN THE SYSTEM SHALL respond 409 `invalid_state` and stay in `price_changed`.
- R06.7.5 WHEN the guest chooses another room THE SYSTEM SHALL navigate back to the hotel page with the search parameters and leave the stay to expire.
- R06.7.6 THE SYSTEM SHALL treat price decreases the same way, with the difference shown as a saving.

### Story 8 - Payment page
As a guest, I want one last complete picture of what I am about to buy.

- R06.8.1 WHEN `/payment/:stayId` opens for a stay in `ready_for_payment` THE SYSTEM SHALL show: hotel name, dates and night count, rooms and guests, room name and board per room, the total, the `ClosetBreakdown`, the `CurseClause`, the lead guest name and the contact email.
- R06.8.2 THE SYSTEM SHALL show the hold expiry as a clock time ("Held until 21:40") and switch to the lapse page when it passes.
- R06.8.3 THE SYSTEM SHALL render a Button with the visible text "Pay the ferryman", the accessible name "Pay <total> and book", and the attribute `data-agent-confirm="Charges the card and books the room"`.
- R06.8.4 WHILE the active `PaymentProvider` reports `isAvailable() = false` THE SYSTEM SHALL render that Button with `aria-disabled="true"` and the visible note "Card payment opens in the next release", and pressing it SHALL do nothing else.
- R06.8.5 THE SYSTEM SHALL ship a `NoopPaymentProvider` whose `isAvailable()` returns false, selected through one factory function, so phase 2 can add a provider without touching the page.
- R06.8.6 THE SYSTEM SHALL show a notice area above the Button for the phase 2 judge text (test card, staging notice), rendered from a single constant.
- R06.8.7 THE SYSTEM SHALL provide "Change guest details" as a link that explains details are locked after the price check and offers "Start again with this hotel".

### Story 9 - Lapse and privacy
As a guest, I want a clear way forward when a hold ends, and my details handled with care.

- R06.9.1 WHEN a stay is `expired` THE SYSTEM SHALL show "The hold has lapsed" with the plain line "Your room is no longer held" and a "Search again" action that reopens the hotel page with the same search.
- R06.9.2 WHEN a stay is `failed` with reason `room_unavailable` THE SYSTEM SHALL show "This room slipped away" with "The room is no longer available" and the same action.
- R06.9.3 THE SYSTEM SHALL never write traveler or contact values to logs, error messages or analytics.

## Design

### Files

```
worker/stay/StaySession.ts, machine.ts (pure transition function), store.ts, fields.ts, validate.ts
worker/routes/stays.ts
shared/schemas/stay.ts
src/features/ledger/LedgerPage.tsx, TravelerBlock.tsx, ContactBlock.tsx, LedgerField.tsx, StaySummary.tsx, useStay.ts
src/features/ledger/PriceShiftDialog.tsx, LapsePage.tsx
src/features/payment/PaymentPage.tsx, PayButton.tsx, paymentProvider.ts, NoopPaymentProvider.ts
src/lib/api/stays.ts
```

`machine.ts` exports a pure `transition(state, event) -> state | error` with no I/O, so it can be tested with model-based property tests. The Durable Object calls the partner, then applies the event.

### Data shapes

```ts
export type StayState =
  | "created" | "held" | "travelers_saved" | "contact_saved" | "prebooked" | "ready_for_payment"
  | "price_changed" | "expired" | "failed"
  | "paying" | "booking" | "confirmed" | "payment_failed" | "booking_failed" | "cancelled";   // phase 2, unreachable now
export interface FieldDef { key: string; label: string; scope: "traveler" | "contact"; required: boolean;
  type: "text" | "email" | "tel" | "select" | "date" | "number"; options?: { value: string; label: string }[]; maxLength?: number; description?: string }
export interface Traveler { room: number; type: "adult" | "child"; age?: number; values: Record<string, string> }   // room = offer rooms[].idx
export interface Contact { values: Record<string, string> }
export interface PriceChange { previous: Money; current: Money; resumeTo: "held" | "ready_for_payment" }
export interface StayView {
  stayId: string; state: StayState; expiresAt: string;
  hotel: { id: string; name: string }; search: { checkIn: string; checkOut: string; nights: number; rooms: { adults: number; children: number[] }[] };
  offer: Offer; total: Money; acknowledgedTotal: Money;
  travelers: Traveler[] | null; contact: Contact | null; priceChange: PriceChange | null; failure: "room_unavailable" | "hold_failed" | null;
}
export type PaymentStart = { kind: "redirect"; url: string } | { kind: "form"; action: string; method: "GET" | "POST"; fields: Record<string, string> } | { kind: "unavailable" };
export interface PaymentProvider { id: string; isAvailable(): boolean; begin(stay: StayView): Promise<PaymentStart> }
```

### State machine

```mermaid
stateDiagram-v2
  [*] --> created: POST /api/stays
  created --> held: cart hold placed
  created --> failed: hold failed
  held --> travelers_saved: travelers accepted
  travelers_saved --> contact_saved: contact accepted
  contact_saved --> prebooked: prebook ok, no error items
  prebooked --> ready_for_payment: total equals acknowledged total
  held --> price_changed: cart reports new price
  contact_saved --> price_changed: prebook total differs
  price_changed --> held: acknowledged (resume after cart)
  price_changed --> ready_for_payment: acknowledged (resume after prebook)
  contact_saved --> failed: prebook error items
  held --> expired: alarm
  travelers_saved --> expired: alarm
  contact_saved --> expired: alarm
  price_changed --> expired: alarm
  ready_for_payment --> expired: alarm
  ready_for_payment --> [*]: phase 2 continues to paying
```

### Error handling

| Condition | What the guest sees in costume | Plain meaning | Recovery |
|---|---|---|---|
| `offer_unavailable` on create | "That key has just been taken" | This room is no longer available | Back on the hotel page, offers reload |
| `search_expired` on create | "The night has moved on" | These prices have expired | "Search again" on the hotel page |
| `too_many_stays` | "The desk can only hold three rooms for you" | Too many held rooms in this session | Wait for a hold to lapse (time shown) |
| Field validation (400 with `fields`) | Ink blots on the marked lines | Each message names the fix | Focus first invalid field |
| Partner rejects a value | Form-level note or field error | The booking system did not accept a detail | Correct and save again |
| Prebook timeout or 5xx | "The line went quiet" | The price check did not finish | "Try again"; state unchanged |
| Prebook `error_items` | "This room slipped away" | The room is no longer available | "Search again" for this hotel |
| Price differs | "The price has shifted" dialog | The price changed | Accept new price, or choose another room |
| Hold alarm fired | "The hold has lapsed" | Your room is no longer held | "Search again" for this hotel |
| Stay of another session, or unknown id | "No such door on this floor" | Not found | Link to the front desk |
| `invalid_state` | Page reloads to the correct step | The stay was already past this step | Automatic redirect by state |

## Non-functional

- Each stay route adds under 30 ms of Worker and Durable Object time on top of the partner call.
- At most one partner call per stay route, except create (offers re-fetch plus cart) and fields (two option groups).
- Guest details exist only in memory in the browser and in the stay's Durable Object, for at most 24 hours.
- Ledger is fully operable by keyboard and screen reader; errors are linked to their fields; all states pass axe with zero serious or critical violations.

## Correctness properties

- P06.1 (R06.1.2, R06.1.8) For any sequence of events applied to `transition`, every resulting state is a phase 1 state, and every step taken is an edge of the diagram.
- P06.2 (R06.1.2) For any event sequence, the stay never returns to an earlier main-path state; the only non-forward moves are into `price_changed`, `expired` or `failed`, and out of `price_changed` to its recorded `resumeTo`.
- P06.3 (R06.5.1 to R06.5.3, R06.6.1) For any event sequence, `prebooked` is reached only if travelers and contact have both been accepted before it.
- P06.4 (R06.6.2, R06.6.3) For any prebook result, `ready_for_payment` is reached only when `error_items` is empty.
- P06.5 (R06.6.4, R06.7.3, R06.7.4) For any sequence of price changes and acknowledgements, in `ready_for_payment` the `total` equals `acknowledgedTotal`, which equals the last partner-confirmed total.
- P06.6 (R06.1.5) For any step repeated with identical input after success, the partner is called once and both responses carry the same view.
- P06.7 (R06.5.1) For any search occupancy and offer rooms, accepted travelers have a `room` in the offer's `idx` set and per-room adult and child counts equal to the search.
- P06.8 (R06.1.3) For any pair of distinct session ids, a stay created by one is never readable or writable by the other.
- P06.9 (R06.4.3, R06.5.4) For any field list and input, client validation and server validation agree on validity.

## Dependencies

- Brief 01 (Durable Object binding, session id, error envelope), brief 02 (wrappers, `pen-scratch` cue), brief 03 (`PartnerClient`, rooms route logic, shared `Offer` and `Money` types), brief 05 (`createStay` caller, `ClosetBreakdown`, `CurseClause`).
- Phase 2 payment and booking build directly on `StaySession` and `PaymentProvider`.

## Decisions already made (do not change)

- One Durable Object per stay (`StaySession`, SQLite-backed) holds the booking state machine, with the phase 1 states, side states and phase 2 states named in the master plan.
- Creating a cart places a supplier hold. `shoppingId` goes on every later call as `X-Shopping-Id`. Each traveler needs a `room` matching the offer's `rooms[].idx`. Prebook sends `X-Vertical: hotel` and must not continue if `error_items` is non-empty.
- The guest ledger's required columns come from the API (`/shopping/options`). Must-ship.
- "The price has shifted" forces the guest to acknowledge a changed price; an acknowledged price is the price charged. Must-ship.
- Refundable offers only. Real bookings will use the email address the guest enters.
- Payment is WowPay hosted checkout in sandbox mode, arriving in phase 2; fallback is Stripe test mode. In phase 1 the Pay control is present but inactive, and it carries `data-agent-confirm`.
- The book call is not idempotent and can take up to 240 seconds; the state machine is designed for it now.

## Open questions

- `POST /api/stays/:id/acknowledge-price` is not in the master plan's route table; it was added here because acknowledgement needs its own call. Confirm with the owner.
- Real hold lifetime (30 minutes assumed), the exact required-field rule, and whether prebook is safe to repeat: verify on the developer portal.
- Storing guest details in the Durable Object for up to 24 hours (so a reload keeps the ledger) and the limit of 3 open stays per session were decided in this brief; confirm with the owner.
- WowPay design document, webhook ownership and sandbox test card, needed before the `PaymentProvider` can be implemented (plan section 9).
