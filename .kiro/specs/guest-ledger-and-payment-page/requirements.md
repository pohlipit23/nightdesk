# Requirements Document

## Introduction

The guest ledger and payment page carry a chosen room from "reserved" to "ready to pay". This spec adds the `StaySession` Durable Object that owns one stay's state machine, the `/api/stays*` routes, the supplier hold (the partner cart), the guest ledger built from the partner's dynamic field list, prebook with honest price-change handling ("The price has shifted"), and the payment page with its full summary. The "Pay the ferryman" control is present but inactive behind a `PaymentProvider` interface that phase 2 fills in.

Source brief: `docs/handoff/06-guest-ledger-and-payment-page.md`. Requirement IDs `R06.x.y` and property IDs `P06.x` from the brief are kept, and each acceptance criterion below carries its brief ID in square brackets. The text of each brief criterion is kept; where the code, the master plan or the public developer portal forces a reading, a "Reconciliation" note under the requirement says how the criterion is read. Criteria this spec adds are numbered `R06.10.y` and later and are marked (added).

Owner decision for this spec (2026-11-20): phase 1 scope only. The payment page shows the full price breakdown and the Pay control is present, with `data-agent-confirm`, but inactive. No WowPay or Stripe integration. The phase 2 states are declared now and unreachable.

Owner decision at UAT (amended 2026-11-21, owner UAT): "Ensure only minimal fields for the hotel checkout. No billing fields. Title, name, email. No DOB required." The ledger asks for one lead guest block of four lines (title, given name, family name, email) and nothing else. Title and names go to the lead traveler and to the booking contact, the email to the contact. Every other traveler is sent with `type`, `room` and `age` (when known) only. No placeholder or dummy values are sent for anything. Evidence that this is enough for a hotel-only cart (coordinator review of the partner's own source, read-only, 2026-11-21): the traveler input requires only `type` and the contact request has no required properties; the engine's traveler save checks only the type mix and, for carts with a non-hotel product, child birthdays (hotel-only carts are exempt); contact, prebook and book validate no fields, and a missing phone is allowed; the "mandatory" flags of `GET /shopping/options` are advisory (address, city, postcode and the hotel title flag come from stale legacy tenant conditions, the newer importance settings mark them not required for hotels, and the top-level `importance` is never lowered); traveler keys outside the cart's question set are dropped or refused, so only keys the options list as enabled are sent. Per `security.md` ("Private sources"), the private file paths and line numbers of that source are not reproduced in this public repository; the coordinator holds them. The requirements touched carry "(amended 2026-11-21, owner UAT)".

Out of scope: taking payment, the book call, confirmation, cancel, Night Audit, booking limits per email (phase 2); the price breakdown and cancellation timeline components themselves (brief 05, reused here); accounts, saved guests, or any storage of guest details in the browser; the `POST /api/stays` caller on the hotel page and its error display (brief 05, R05.6.x).

Reconciliation with the code, specs and developer portal as they stand on 2026-11-20 (these bind the design):

- `worker/stay/StaySession.ts` is an empty `DurableObject<Env>` class. `wrangler.jsonc` already binds it as `STAY_SESSION` with migration `v1` `new_sqlite_classes: ["StaySession"]`.
- `PartnerClient` has no shopping methods. `PartnerCallContext` already carries `shoppingId` and `vertical`, and the live client already sends `X-Shopping-Id` and `X-Vertical` when they are set (partner-proxy R1.13).
- `shared/errors.ts` already lists `invalid_state`, `too_many_stays` and `offer_unavailable`. `ApiError` has no `fields` map yet, and `errorResponse` in `worker/lib/errors.ts` accepts no 409 or 410 status. This spec adds both.
- The developer portal (`https://developers.altovo.io`, OpenAPI at `/openapi.json`) states: the cart call and the prebook call default to the `flight` vertical unless `hotel` is sent; the cart response carries `shopping.expire_at`, `product.price_info.total_amount`, `old_amount` and `price_changed`; `GET /shopping/options` returns `key`, `group`, `enabled`, `importance`, `data_type`, `translation_label` and `product_condition` but no label text, option lists or length limits; `POST /shopping/travelers` appends unless `renew: true` is sent; the hotel prebook response defines `error_items` but no documented total. These facts are read by the criteria marked (added).
- `ClosetBreakdown` and `CurseClause` do not exist yet (brief 05). Structure steering says features do not import from each other, so this spec expects brief 05 to place them where the payment page can import them (see design, "Interfaces with other specs").
- `src/app/routes.tsx` already lazy-loads `/ledger/:stayId` and `/payment/:stayId` from `src/features/ledger` and `src/features/payment`, which are placeholders. Routes are not changed.
- The sound cue `pen-scratch` exists in `src/sound/`. The engine's own gap is 300 ms; the 500 ms limit of R06.4.4 is applied by the ledger.
- Brief file names are PascalCase. Structure steering requires kebab-case files with PascalCase components, so `LedgerPage.tsx` becomes `ledger-page.tsx` exporting `LedgerPage`, and so on.

Constraints from workspace steering that apply to every requirement below:

- Only `worker/partner/` knows partner paths, headers and response shapes. The state machine in `worker/stay/machine.ts` is pure, with no I/O.
- Only `src/lib/api/` calls `fetch` in the SPA. Features do not import from each other.
- Ledger and payment pages are typeset: nothing on them is raked. They use parchment and ink surfaces from the tokens and no hall imagery.
- Guest details are never logged, cached, put in a URL or written to browser storage. Stay responses carry `Cache-Control: no-store`.
- Copy follows `copy-voice.md`: dry, exact, no exclamation marks, the plain meaning always present, errors state the fact then the next step. Money, dates and policy terms are never themed.
- Tests run with `FIXTURE_MODE="true"`, with an injected clock and seeded fast-check runs. No test calls the live partner API.

## Glossary

- **Stay**: One guest's attempt to book one offer, from the moment a key is taken until it is ready for payment, lapses or fails. Identified by a random UUID `stayId`.
- **Stay_Session**: The `StaySession` Durable Object that holds one Stay's record in SQLite storage and serializes its mutating calls.
- **Stay_Registry**: The `StayRegistry` Durable Object, one per browser session, that counts that session's open Stays (added by this spec).
- **Machine**: The pure function `transition(record, event, options)` in `worker/stay/machine.ts`.
- **Stay_State**: One of `created`, `held`, `travelers_saved`, `contact_saved`, `prebooked`, `ready_for_payment`, `price_changed`, `expired`, `failed`, and the phase 2 states `paying`, `booking`, `confirmed`, `payment_failed`, `booking_failed`, `cancelled`.
- **Main_Path**: The ordered states `created`, `held`, `travelers_saved`, `contact_saved`, `prebooked`, `ready_for_payment`.
- **Side_State**: `price_changed`, `expired` or `failed`.
- **Hold**: The supplier hold placed by the partner cart call `POST /shopping/{property_id}`.
- **Shopping_Id**: The partner cart id returned by the cart call. Stored only in the Stay_Session.
- **Field_Def**: A normalized guest field from `GET /shopping/options`: `key`, `label`, `scope`, `required`, `type`, optional `options`, `maxLength`, `description`.
- **Stay_View**: The browser-facing shape of a Stay defined in `shared/schemas/stay.ts`.
- **Acknowledged_Total**: The last total the guest has seen and accepted.
- **Ledger**: The guest details form at `/ledger/:stayId`, with travelers and contact sections.
- **Payment_Page**: The summary page at `/payment/:stayId`.
- **Price_Shift_Dialog**: The Alert Dialog titled "The price has shifted".
- **Lapse_Page**: The page shown in place for a Stay in `expired` or `failed`.
- **Payment_Provider**: The interface with `id`, `isAvailable()` and `begin(stay)` that phase 2 implements.
- **Session_Id**: The `sid` value set by the session guard from the signed `nd_session` cookie.
- **Fixture_Mode**: The state where `FIXTURE_MODE` is `"true"` and every partner call is served from `fixtures/partner/`.
- **Pen_Gate**: The pure gate that decides whether the `pen-scratch` cue may play.

## Requirements

### Requirement 1: StaySession and its state machine

**User Story:** As the operator, I want one consistent owner for each stay, so that steps cannot run out of order or twice.

#### Acceptance Criteria

1. THE SYSTEM SHALL create one `StaySession` Durable Object per stay, addressed by a random UUID `stayId`, persisting its record in the object's SQLite storage. [R06.1.1]
2. THE SYSTEM SHALL allow only the transitions `created -> held -> travelers_saved -> contact_saved -> prebooked -> ready_for_payment`, plus the side states `price_changed`, `expired` and `failed`, exactly as drawn in the Design section. [R06.1.2]
3. THE SYSTEM SHALL bind each stay to the session id that created it; IF another session requests it THEN THE SYSTEM SHALL respond 404 `not_found`. [R06.1.3]
4. IF a route is called in a state that does not allow it THEN THE SYSTEM SHALL respond 409 with code `invalid_state` and the current state in the message, and make no partner call. [R06.1.4]
5. THE SYSTEM SHALL process the mutating calls of one stay strictly one at a time; WHEN a call repeats a step that already succeeded with the same input THE SYSTEM SHALL return the current view without a new partner call. [R06.1.5]
6. WHEN 30 minutes have passed since the hold was created (actual hold lifetime: verify on the developer portal) and the stay is not in a phase 2 state THE SYSTEM SHALL move it to `expired` through a Durable Object alarm. [R06.1.6]
7. WHEN 24 hours have passed since creation THE SYSTEM SHALL delete all traveler and contact data from the object. [R06.1.7]
8. THE SYSTEM SHALL declare the phase 2 states (`paying`, `booking`, `confirmed`, `payment_failed`, `booking_failed`, `cancelled`) in the state type and reject every transition into them in phase 1. [R06.1.8]

Reconciliation: the hold lifetime for R06.1.6 is read from the cart response (R06.10.2); 30 minutes is the fallback. For R06.1.7 the object deletes its whole record at 24 hours, which includes all traveler and contact data; a later read answers 404 `not_found`. The "explicit restart" of the plan's invariant is a new Stay ("Start again with this hotel", R06.8.7); a Stay never moves back along the Main_Path.

### Requirement 2: Create the stay (supplier hold)

**User Story:** As a guest, I want the room held for me the moment I take the key.

#### Acceptance Criteria

1. WHEN `POST /api/stays` receives `{propertyId, searchId, offerId, search}` THE SYSTEM SHALL re-fetch the offers for that search and property on the server and take price, refundability and cancellation terms from that response, not from the browser. [R06.2.1]
2. IF the offer is absent THEN THE SYSTEM SHALL respond 409 `offer_unavailable`; IF the search has expired THEN 410 `search_expired`; IF the offer is not refundable THEN 400 `invalid_request`. [R06.2.2] (amended 2026-11-21: an offer whose rooms cannot seat the searched party also answers 409 `offer_unavailable`, an offer whose free-cancellation window has closed also answers 400 `invalid_request`, and a `search` that does not repeat the dates, party and currency bound into the `searchId` answers 410 `search_expired`, all before any hold) (Amended 2026-11-26, owner ruling of 2026-11-21: any rate the partner returns can be booked, refundable or not. Only an expired offer is blocked, and every key still shows its cancellation terms. This line is superseded.)
3. WHEN the offer is valid THE SYSTEM SHALL call `POST /shopping/{property_id}` with `{vertical: "hotel", searchId, meta: {offer_id}}`, store the returned `shoppingId` in the stay, move to `held` and respond 201 with the `StayView`. [R06.2.3]
4. THE SYSTEM SHALL send the stored `shoppingId` as `X-Shopping-Id` on every later partner call for that stay and SHALL NOT send it to the browser. [R06.2.4]
5. IF the cart response reports a changed price (`price_changed` flag, or a total different from the offer total) THEN THE SYSTEM SHALL record the old and new totals and enter `price_changed`. [R06.2.5]
6. IF a session already has 3 stays that are not `expired` or `failed` THEN THE SYSTEM SHALL respond 429 with code `too_many_stays` and create no hold. [R06.2.6]
7. IF the cart call fails or times out (20 seconds) THEN THE SYSTEM SHALL mark the stay `failed` and respond with the mapped error; it SHALL NOT retry the call. [R06.2.7]

Reconciliation: `searchId` arrives in the session-bound form issued by partner-proxy and is unbound with the Session_Id before any partner call; a value that does not unbind answers 410 `search_expired`. A stay counts as open for R06.2.6 until its hold expiry time passes or it enters `expired` or `failed`. A stay created and then failed under R06.2.7 is not open when the partner definitely refused the hold; when the outcome is unknown (timeout, network, 5xx) a supplier hold may exist, so its slot stays counted for up to 24 hours (amended 2026-11-21). A reservation whose create has not reported back counts for 10 minutes.

### Requirement 3: Read the stay and its fields

**User Story:** As a guest, I want to reload any step and find my stay as I left it.

#### Acceptance Criteria

1. WHEN `GET /api/stays/:id` is called THE SYSTEM SHALL return the `StayView`: state, hotel and offer summary, totals, cancellation terms, saved travelers and contact, any pending price change, and `expiresAt`. [R06.3.1]
2. WHEN `GET /api/stays/:id/fields` is called THE SYSTEM SHALL fetch `GET /shopping/options` for the groups `travelers` and `booking-contacts`, normalize them to `FieldDef[]`, store them in the stay and return them; later calls return the stored list. [R06.3.2]
3. THE SYSTEM SHALL mark a field required when the partner marks it mandatory for hotels (`importance` and `product_condition.products.hotel`; exact rule: verify on the developer portal). [R06.3.3]
4. THE SYSTEM SHALL map unknown partner field types to a text field and keep the partner key unchanged. [R06.3.4]
5. WHEN the SPA opens `/ledger/:stayId` or `/payment/:stayId` THE SYSTEM SHALL route by state: ledger for `held`, `travelers_saved`, `contact_saved`; payment page for `ready_for_payment`; the price dialog for `price_changed`; a lapse page for `expired` and `failed`. [R06.3.5]

Reconciliation: the portal rule for R06.3.3 is that a field is required when it is enabled and its hotel condition (`product_condition.products.hotel`) is enabled with `importance: "mandatory"`, falling back to the field's own `importance` when no hotel condition is given. Fields that are not enabled are dropped. Because the partner sends no label text, the label comes from a fixed table of known keys, then `translation_label`, then the key in words (R06.10.5). `GET /api/stays/:id/fields` is allowed in `held`, `travelers_saved`, `contact_saved` and `price_changed`. For R06.3.5 (2026-11-21), the payment route shows a stay in a phase 2 state the plain failure page with "Try again", never a Pay control, until phase 2 gives those states their own pages. Title options are only the values the partner lists; with none listed the fallback is Mr, Ms, Mrs, Dr. For R06.3.3 (amended 2026-11-21, owner UAT): `FieldDef.required` still mirrors the partner's flag, but the flag is advisory (see the owner decision above) and nothing enforces it. Night Desk itself requires the four lead lines (R06.4.1). The stored field list is read only to learn which of `title`, `first_name` (or `given_name`), `last_name` (or `family_name`) and the contact email key the partner lists as enabled. A key it does not list is left out, not refused, and the other fields it returns are never rendered.

### Requirement 4: The guest ledger

**User Story:** As a guest, I want to sign in once, with only the fields this booking needs.

#### Acceptance Criteria

1. THE SYSTEM SHALL render one group per room ("Room N - <room name>") with one traveler block per adult and child from the search, the first adult of room 1 marked "Lead guest". [R06.4.1] (amended 2026-11-21, owner UAT: the ledger renders one "Lead guest" block, which is also the booking contact, with exactly four required inputs: title (a Select of the partner's titles), given name, family name and email, each only when the partner lists an enabled key for it. The party is listed room by room ("Room N - <room name>") as read-only lines, "Lead guest", "Adult 2", "Child 1, age 7", with no inputs. No phone, country, address, city, postcode, date of birth, nationality or loyalty input is shown.)
2. THE SYSTEM SHALL render each field with the Field wrapper: visible label, required marker, description when given, and the correct `autocomplete` token (`given-name`, `family-name`, `email`, `tel`, `country`, `street-address`, `postal-code`). [R06.4.2]
3. THE SYSTEM SHALL validate on blur and on submit: required fields non-empty; names 1 to 60 characters; email in a valid address format and 254 characters or fewer; phone 7 to 15 digits with an optional leading plus; child age equal to the age given in the search. [R06.4.3]
4. WHEN a field changes from invalid or empty to valid THE SYSTEM SHALL play the `pen-scratch` cue, at most once per field and at most once per 500 ms overall. [R06.4.4]
5. THE SYSTEM SHALL state every error in plain words under its field ("Enter a valid email address") and move focus to the first invalid field on submit. [R06.4.5]
6. WHEN the guest saves the travelers section THE SYSTEM SHALL call `PUT /api/stays/:id/travelers`; WHEN the guest saves the contact section THE SYSTEM SHALL call `PUT /api/stays/:id/contact`. [R06.4.6] (amended 2026-11-21, owner UAT: with one block there are no separate save buttons; "Continue to payment" checks the four lines, then calls `PUT /api/stays/:id/travelers` and `PUT /api/stays/:id/contact`, each only when its part is unsaved or changed, in that order, then prebooks, R06.6.6)
7. THE SYSTEM SHALL show, next to the contact email, the notice "Your booking confirmation will be sent to this address by the booking provider". [R06.4.7]
8. THE SYSTEM SHALL keep unsaved ledger values in memory only and SHALL NOT write guest details to localStorage, sessionStorage or the URL. [R06.4.8]
9. THE SYSTEM SHALL keep the stay summary (hotel, dates, room, total, hold expiry time) visible beside the ledger at all times. [R06.4.9]

Reconciliation: "once per field" in R06.4.4 means once per field per Ledger page load. The cue still obeys the sound engine's mute and level rules. The child age of R06.4.3 is prefilled from the search and shown read-only; validation still checks it on both sides. The contact section is enabled once the travelers section has been saved (the server allows contact only from `travelers_saved`). (amended 2026-11-21, owner UAT: the contact is part of the lead block, and the order travelers then contact is kept inside Continue to payment. A partner refusal that names a detail the ledger does not ask for, for example the fixture's refused `postcode`, cannot be put right by the guest: it shows as a note on the block, "The booking system did not accept this booking's details. Try again, or choose another room.", and takes focus. Each field is a box ruled in brass on the parchment with a taller hit area, owner words "keep the theme, clearer boxes".)

### Requirement 5: Saving travelers and contact

**User Story:** As the operator, I want the server to be the final check on guest data.

#### Acceptance Criteria

1. WHEN `PUT /api/stays/:id/travelers` is called in `held`, `travelers_saved` or `contact_saved` THE SYSTEM SHALL validate against the stored `FieldDef[]`, check that the travelers per room match the search occupancy, set each traveler's `room` to the matching offer `rooms[].idx`, and call `POST /shopping/travelers`. [R06.5.1]
2. WHEN that call succeeds from `held` THE SYSTEM SHALL move to `travelers_saved`; from a later state it SHALL keep the state. [R06.5.2]
3. WHEN `PUT /api/stays/:id/contact` is called in `travelers_saved` or `contact_saved` THE SYSTEM SHALL validate, call `POST /shopping/contact` and move to (or stay in) `contact_saved`. [R06.5.3]
4. IF server validation fails THEN THE SYSTEM SHALL respond 400 `invalid_request` with a `fields` map of field key to plain message, and make no partner call. [R06.5.4]
5. IF the partner rejects a value THEN THE SYSTEM SHALL map the rejection to the matching field key where it can, else to a form-level message, and keep the state unchanged. [R06.5.5]
6. THE SYSTEM SHALL send the partner only keys present in the stored field list. [R06.5.6]

Reconciliation (amended 2026-11-21, owner UAT): R06.5.1 and R06.5.3 validate only the lead lines: the lead traveler (the first adult of the first booked room) must carry title, given name and family name under the keys the partner lists, the contact must carry title, given name, family name and email the same way, all required whatever the partner's `importance`. Any other key, and any value on a non-lead traveler, answers 400 `invalid_request` with "This detail is not asked for on this booking." under its key, so for R06.5.6 the partner receives the lead traveler's `type`, `room`, `title`, `first_name`, `last_name`, every other traveler's `type`, `room` and `age` (when known), and the contact's `title`, `first_name`, `last_name` and email, and nothing else. A key is sent only when it has a value.

Reconciliation: the `fields` map keys are `t<index>.<key>` for travelers (index in request order) and `c.<key>` for contact, so one key names exactly one input. A partner rejection is matched to a field only by a partner-supplied field key in the error `context`; partner message text is never shown. `PUT /api/stays/:id/travelers` and `PUT /api/stays/:id/contact` require the field list to have been stored by `GET /api/stays/:id/fields`; without it they answer 409 `invalid_state`.

### Requirement 6: Prebook

**User Story:** As a guest, I want price and availability confirmed before I am asked to pay.

#### Acceptance Criteria

1. WHEN `POST /api/stays/:id/prebook` is called in `contact_saved` THE SYSTEM SHALL call `POST /shopping/prebook` with `X-Vertical: hotel` and a 30 second timeout. [R06.6.1]
2. IF the response has a non-empty `error_items` THEN THE SYSTEM SHALL move to `failed` with reason `room_unavailable`. [R06.6.2]
3. WHEN the response has no error items and the confirmed total equals the last total the guest has seen THE SYSTEM SHALL move through `prebooked` to `ready_for_payment`. [R06.6.3]
4. IF the confirmed total differs from the last total the guest has seen THEN THE SYSTEM SHALL move to `price_changed`, recording both totals and `resumeTo: "ready_for_payment"`. [R06.6.4]
5. IF the prebook call times out or returns a 5xx THEN THE SYSTEM SHALL keep the stay in `contact_saved` and respond with the mapped error, so the guest can try again. [R06.6.5]
6. WHEN the guest presses "Continue to payment" on the ledger THE SYSTEM SHALL save any unsaved section, call prebook, and navigate to `/payment/:stayId` on `ready_for_payment`. [R06.6.6]

Reconciliation: the hotel prebook response on the portal documents no total. The confirmed total is read from the response when present (R06.10.10); when absent it is the stay's current total, so no price change is raised by prebook.

### Requirement 7: The price has shifted

**User Story:** As a guest, I want to be told, and to agree, before I pay a price different from the one I chose.

#### Acceptance Criteria

1. WHILE a stay is in `price_changed` THE SYSTEM SHALL show an Alert Dialog titled "The price has shifted" with the plain subtitle "The price changed since you chose this room", the old total, the new total and the difference with its direction. [R06.7.1]
2. THE SYSTEM SHALL offer exactly two actions: "Accept new price" and "Choose another room"; Escape SHALL close the dialog and leave a banner with the same two actions, with every forward action disabled until one is chosen. [R06.7.2]
3. WHEN the guest accepts THE SYSTEM SHALL call `POST /api/stays/:id/acknowledge-price` with the new total; IF it equals the recorded new total THEN THE SYSTEM SHALL record the acknowledgement and move to the recorded `resumeTo` state. [R06.7.3]
4. IF the acknowledged total does not equal the recorded new total THEN THE SYSTEM SHALL respond 409 `invalid_state` and stay in `price_changed`. [R06.7.4]
5. WHEN the guest chooses another room THE SYSTEM SHALL navigate back to the hotel page with the search parameters and leave the stay to expire. [R06.7.5]
6. THE SYSTEM SHALL treat price decreases the same way, with the difference shown as a saving. [R06.7.6]

Reconciliation: `POST /api/stays/:id/acknowledge-price` is in the master plan's route table (section 5) and in `api-contract.md`, so the brief's open question about it is closed. Totals are compared as `Money` in integer minor units with equal currency.

### Requirement 8: Payment page

**User Story:** As a guest, I want one last complete picture of what I am about to buy.

#### Acceptance Criteria

1. WHEN `/payment/:stayId` opens for a stay in `ready_for_payment` THE SYSTEM SHALL show: hotel name, dates and night count, rooms and guests, room name and board per room, the total, the `ClosetBreakdown`, the `CurseClause`, the lead guest name and the contact email. [R06.8.1] (amended 2026-11-21: the `ClosetBreakdown` starts open and can be closed, owner decision "full breakdown on the page"; the contact email is `StayView.contactEmail`, resolved by the Worker from the contact field typed email, else keyed as email, and always one of the saved contact values)
2. THE SYSTEM SHALL show the hold expiry as a clock time ("Held until 21:40") and switch to the lapse page when it passes. [R06.8.2]
3. THE SYSTEM SHALL render a Button with the visible text "Pay the ferryman", the accessible name "Pay the ferryman, pay <total> and book", and the attribute `data-agent-confirm="Charges the card and books the room"`. [R06.8.3] (amended 2026-11-21: coordinator decision on WCAG 2.5.3, a costume control's accessible name starts with its visible words, then the plain meaning; the brief's name was "Pay <total> and book")
4. WHILE the active `PaymentProvider` reports `isAvailable() = false` THE SYSTEM SHALL render that Button with `aria-disabled="true"` and the visible note "Card payment opens in the next release", and pressing it SHALL do nothing else. [R06.8.4]
5. THE SYSTEM SHALL ship a `NoopPaymentProvider` whose `isAvailable()` returns false, selected through one factory function, so phase 2 can add a provider without touching the page. [R06.8.5]
6. THE SYSTEM SHALL show a notice area above the Button for the phase 2 judge text (test card, staging notice), rendered from a single constant. [R06.8.6]
7. THE SYSTEM SHALL provide "Change guest details" as a link that explains details are locked after the price check and offers "Start again with this hotel". [R06.8.7]

Reconciliation: in phase 1 the judge-notice constant is an empty string and the notice area renders nothing visible when it is empty. "Start again with this hotel" navigates to the hotel page with the stay's search parameters, as in R06.7.5; the current stay is left to expire. The total in the accessible name is formatted with `Intl.NumberFormat` in the stay currency, for example "Pay the ferryman, pay EUR 188 and book" (the exact output of the shared `formatMoney`). The R06.8.4 note is the sentence "Card payment opens in the next release" inside the fuller line "The ferryman takes no fares yet. Card payment opens in the next release. Nothing is charged and nothing is booked." The page is rendered inside the stay gate with `expect="payment"` (the interim gate was removed, 2026-11-21).

### Requirement 9: Lapse and privacy

**User Story:** As a guest, I want a clear way forward when a hold ends, and my details handled with care.

#### Acceptance Criteria

1. WHEN a stay is `expired` THE SYSTEM SHALL show "The hold has lapsed" with the plain line "Your room is no longer held" and a "Search again" action that reopens the hotel page with the same search. [R06.9.1]
2. WHEN a stay is `failed` with reason `room_unavailable` THE SYSTEM SHALL show "This room slipped away" with "The room is no longer available" and the same action. [R06.9.2]
3. THE SYSTEM SHALL never write traveler or contact values to logs, error messages or analytics. [R06.9.3]

Reconciliation: a stay that is `failed` with reason `hold_failed` cannot be reached by URL in normal use (create answers with an error and no navigation happens); if it is opened it shows the R06.9.2 page with the plain line "The room could not be held".

### Requirement 10: Partner protocol and fixture mode (added)

**User Story:** As the operator, I want the stay flow to follow the partner contract as published and to run end to end without the partner.

#### Acceptance Criteria

1. THE SYSTEM SHALL send `X-Vertical: hotel` (and `vertical: "hotel"` in the cart body) on every shopping call, because the portal documents `flight` as the default vertical. [R06.10.1] (added)
2. WHEN the cart response carries `shopping.expire_at` THE SYSTEM SHALL use it as `expiresAt`, clamped to between 1 minute and 24 hours after the hold was placed; WHEN it is absent or unparseable THE SYSTEM SHALL use 30 minutes after the hold was placed. [R06.10.2] (added)
3. IF a shopping call after the cart answers that the cart no longer exists (partner 404) THEN THE SYSTEM SHALL move the stay to `expired` and respond 409 `invalid_state` with a message naming the state `expired`, so the SPA reloads the stay and shows the lapse page. [R06.10.3] (added)
4. WHEN travelers are sent to the partner THE SYSTEM SHALL send `renew: true`, so a second save replaces the travelers instead of appending to them. [R06.10.4] (added)
5. THE SYSTEM SHALL build each `FieldDef` label from a fixed table of known partner keys, else from the partner's `translation_label` as plain text, else from the key with underscores as spaces, and SHALL build `type`, `options`, `maxLength` and `autocomplete` from the same table, defaulting to `text`. [R06.10.5] (added)
6. WHEN a stay is created THE SYSTEM SHALL record the hotel name and the "due at the hotel" lines from property content read through the existing property cache, and IF that read fails THEN THE SYSTEM SHALL still create the stay with the hotel name `null` and the due-at-hotel lines marked unavailable. [R06.10.6] (added)
7. THE `StayView` SHALL also carry the search's session-bound `searchId` and currency and the hotel's due-at-hotel lines, so the SPA can rebuild the hotel page link and the closet without another call. The link carries only the search keys (dates, rooms, currency); a `searchId` never goes into a URL (front-desk-search hand-over, coordinator 2026-11-20). [R06.10.7] (added)
8. WHEN `too_many_stays` is returned THE SYSTEM SHALL include `retryAfter`, the whole seconds until the earliest open hold lapses (1 to 3600), and a `Retry-After` header with the same value. [R06.10.8] (added)
9. WHILE Fixture_Mode is on THE SYSTEM SHALL serve every shopping call from hand-written fixtures and SHALL support the whole stay flow, plus the scenarios cart price change, prebook price rise, prebook price fall, prebook error items, prebook timeout, partner rate limit and partner rejection of a contact value, each selected by a reserved fixture offer. [R06.10.9] (added)
10. IF the prebook response carries no total THEN THE SYSTEM SHALL treat the confirmed total as the stay's current total. [R06.10.10] (added)
11. WHEN any stay route responds THE SYSTEM SHALL set `Cache-Control: no-store`. [R06.10.11] (added)
12. IF a stay route meets a partner `429` THEN THE SYSTEM SHALL respond `rate_limited` with `retryAfter`, keep the stay state unchanged (except on create, where R06.2.7 applies), and the SPA SHALL show "The spirits are restless" with a live countdown and a "Try again" action that is enabled at zero. [R06.10.12] (added)
13. THE `ApiError` type SHALL gain an optional `fields` map of field key to plain message, at most 50 entries, each message 1 to 200 characters, never containing the rejected value. [R06.10.13] (added)
14. WHEN a stay is created THE SYSTEM SHALL store only a SHA-256 digest of the Session_Id in the Stay_Session, and compare digests for R06.1.3. [R06.10.14] (added)

### Requirement 11: Non-functional

**User Story:** As the operator, I want the stay routes fast, frugal with the shared partner limit, and usable by everyone.

#### Acceptance Criteria

1. THE SYSTEM SHALL add under 30 ms of Worker and Durable Object time to each stay route on top of the partner call. [R06.11.1] (brief, Non-functional)
2. THE SYSTEM SHALL make at most one partner call per stay route, except create (offers re-fetch plus cart, plus a property content read on a cache miss under R06.10.6) and fields (two option groups). [R06.11.2] (brief, Non-functional)
3. THE SYSTEM SHALL keep guest details only in memory in the browser and in the stay's Durable Object, for at most 24 hours. [R06.11.3] (brief, Non-functional)
4. THE Ledger, Price_Shift_Dialog, Payment_Page and Lapse_Page SHALL be fully operable by keyboard and screen reader, with errors linked to their fields, and SHALL pass axe with zero serious or critical violations in every state at every fright level. [R06.11.4] (brief, Non-functional)

## Decisions already made (do not change)

Kept verbatim from the brief:

- One Durable Object per stay (`StaySession`, SQLite-backed) holds the booking state machine, with the phase 1 states, side states and phase 2 states named in the master plan.
- Creating a cart places a supplier hold. `shoppingId` goes on every later call as `X-Shopping-Id`. Each traveler needs a `room` matching the offer's `rooms[].idx`. Prebook sends `X-Vertical: hotel` and must not continue if `error_items` is non-empty.
- The guest ledger's required columns come from the API (`/shopping/options`). Must-ship. (amended 2026-11-21, owner UAT: superseded by the owner's minimal-fields decision; the options list now only says which of the four lead keys are enabled, R06.3.3 and R06.4.1)
- "The price has shifted" forces the guest to acknowledge a changed price; an acknowledged price is the price charged. Must-ship.
- Refundable offers only. Real bookings will use the email address the guest enters. (Amended 2026-11-26, owner ruling of 2026-11-21: any rate the partner returns can be booked, refundable or not. Only an expired offer is blocked, and every key still shows its cancellation terms. This line is superseded.)
- Payment is WowPay hosted checkout in sandbox mode, arriving in phase 2; fallback is Stripe test mode. In phase 1 the Pay control is present but inactive, and it carries `data-agent-confirm`.
- The book call is not idempotent and can take up to 240 seconds; the state machine is designed for it now.

## Open questions

- Hold lifetime: the portal gives `shopping.expire_at` but no number. R06.10.2 uses it with a 30 minute fallback. Staging check 2026-11-21: `expire_at` is present, written with microseconds, about 20 minutes after the cart. Closed.
- Hotel prebook total: not documented for hotels (R06.10.10). Staging check 2026-11-21: staging returns no total, so R06.10.10 applies and prebook raises no price change on staging. Closed.
- Whether prebook is safe to repeat: not documented for hotels. The design never repeats it automatically; the guest's "Try again" after a timeout is the only repeat.
- Child traveler fields (`product_condition.travelers`): child travelers get the same fields as adults; the design applies the travelers list to every traveler, with no child-only exemptions. Decided by coordinator 2026-11-20, owner may revise. Revised (amended 2026-11-21, owner UAT): only the lead guest writes anything; every other adult and child is sent with `type`, `room` and `age` (when known) and no names. The owner confirmed names are not mandatory for the other guests. Closed.
- Non-lead guests without names (added 2026-11-21, owner UAT): in the partner's hotel product the other guests reach the supplier gateway with `title` and `last_name` null. The external gateway may refuse that after the balance debit, so the first live staging book must confirm it is accepted. Open, see design "Open for owner".
- `title` values (no option list on the portal): the fixed list Mr, Ms, Mrs, Mx, Dr, and the partner may reject; the staging check of task 5 records what it accepts. Decided by coordinator 2026-11-20, owner may revise. Updated 2026-11-21: staging lists 5 values, so the ledger offers only the partner-listed values (fallback Mr, Ms, Mrs, Dr; Mx removed). Open for owner: the partner's real key for the list and the 5 staging values.
- Failed hold with unknown outcome (added 2026-11-21): its registry slot stays counted for up to 24 hours. Coordinator default, owner may revise.
- Guest detail retention: traveler and contact data are kept in the stay's Durable Object for at most 24 hours from creation, then the record is deleted (R06.1.7, R06.11.3). Decided by coordinator 2026-11-20, owner may revise.
- Open stays and creation cap: at most 3 open stays per session (R06.2.6); no separate per-hour cap on stays created per session beyond `RL_GENERAL`, although security steering asks for one. Decided by coordinator 2026-11-20, owner may revise.
- WowPay design document, webhook ownership and sandbox test card (plan section 9), needed before a real `PaymentProvider`.
