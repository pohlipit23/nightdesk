# Implementation Plan: Guest Ledger and Payment Page

## Overview

The implementation is TypeScript in strict mode across `shared/`, `worker/` and `src/`. It builds contracts first (lane 0), then three lanes that can run in parallel in separate git worktrees: the backend (state machine, service, Durable Object, partner shopping calls, fixtures), the ledger with the shared stay UI, and the payment page. A final integration task runs the end-to-end suite once every lane has merged.

Conventions that apply to every task:

- Files use kebab-case names, one React component per file named in PascalCase. Tests are colocated, and property tests sit in a `describe("properties")` block in the same file.
- Every property test uses fast-check with at least 100 runs, carries the tag comment `// Feature: guest-ledger-and-payment-page, Property N: <title>`, and has its identifier (for example `P06.2`) in the test title. Failing seeds are saved as regression `examples`.
- Tests run with `FIXTURE_MODE="true"`. Clock, timers, UUIDs and digests are injected in pure modules. No test calls the network or the live partner API.
- A task is done only when its tests pass and `npm run typecheck` is clean. Failing tests are never deleted, skipped or weakened.
- Partner shapes (cart, options, travelers, contact, prebook) are re-checked on `https://developers.altovo.io/openapi.json` while writing `worker/partner/shopping.ts` and the fixtures. Fixtures are hand-written with invented data.
- Before writing Durable Object storage, alarms, RPC or the Workers tests, check the Cloudflare docs MCP for the current SQLite-backed storage API and test helpers. Before writing ledger and dialog UI, read the bundled UI SDK docs for Field, Input, Select, Alert Dialog and Button.
- No raw colour, size, duration or font value in CSS: tokens from `src/theme/tokens.css` only. A missing token goes to `docs/handoff/token-requests.md` with a `TODO(token)` comment.
- Guest values are never logged, put in an error message, a URL or browser storage. Plain hyphens only in copy and docs.
- Out of scope: payment, booking, confirmation, cancel, Night Audit (phase 2). No WowPay or Stripe code.

## Tasks

- [x] 1. Lane 0: shared contracts (lands first)
  - [x] 1.1 Create the stay schemas and types
    - Create `shared/schemas/stay.ts` with `PHASE_1_STATES`, `PHASE_2_STATES`, `StayState`, `FieldDef` (with `autocomplete`), `Traveler`, `Contact`, `PriceChange`, `StayView` (with `search.searchId`, `search.currency`, `dueAtHotel`, nullable `hotel.name`), and the request schemas `CreateStayRequest`, `StayIdParam`, `SaveTravelersRequest`, `SaveContactRequest`, `AcknowledgePriceRequest`, `FieldsResponse` as `z.strictObject`s with the limits in the design.
    - Derive every type with `z.infer`. Check that `CreateStayRequest` matches brief 05's `CreateStayInput` exactly.
    - _Requirements: R06.1.8, R06.2.1, R06.3.1, R06.3.2, R06.10.7_

  - [x] 1.2 Add field errors to the shared error contract
    - Add optional `fields: Record<string, string>` to `ApiError` in `shared/errors.ts` and to `ApiErrorSchema` in `shared/schemas/errors-body.ts` (at most 50 entries, keys `^(t\d+|c)\.[a-z][a-z0-9_]{0,63}$`, messages 1 to 200 characters).
    - _Requirements: R06.5.4, R06.10.13_

  - [x] 1.3 Implement money helpers
    - Create `shared/stay-money.ts` with `moneyEquals` and `moneyDiff`. Import `formatMoney` from `shared/money.ts`, which the property-and-key-rack spec owns; if it has not landed, use a local `Intl.NumberFormat` stand-in marked `TODO(05)`.
    - _Requirements: R06.7.1, R06.7.6, R06.8.3_

  - [x]* 1.4 Write property test for money difference
    - **Property 18: Price difference has the right direction and amount (P06.18)**
    - In `shared/stay-money.test.ts`. Generate pairs of non-negative integer amounts in one supported currency.
    - **Validates: Requirements R06.7.1, R06.7.6**

  - [x] 1.5 Implement the shared field rules
    - Create `shared/stay-rules.ts` with `validateValue`, `validateTravelers`, `validateContact`, `expectedTravelers`, `autocompleteFor` and the message table from the design. Messages are built from labels and rules only.
    - _Requirements: R06.4.2, R06.4.3, R06.4.5, R06.5.1, R06.5.4, R06.9.3_

  - [x]* 1.6 Write property test for client and server agreement
    - **Property 9: Client validation and server validation agree on validity (P06.9)**
    - In `shared/stay-rules.test.ts`. Generate field lists (every type, required or not, with and without `maxLength`) and inputs around each boundary (empty, 60 and 61 characters, 254 and 255 character emails, 6, 7, 15 and 16 digit phones, wrong child ages). Run the ledger path (`validateValue` per field) and the server path (`validateTravelers`, `validateContact`) and compare.
    - **Validates: Requirements R06.4.3, R06.5.4**

  - [x]* 1.7 Write property test for value-free messages
    - **Property 13 (message part): Validation messages never contain a submitted value (P06.13)**
    - In `shared/stay-rules.test.ts`. Generate long random values that fail each rule and assert no 3-character substring of a value appears in any message.
    - **Validates: Requirements R06.9.3**

  - [x] 1.8 Widen the Worker error helpers and declare the RPC interfaces
    - In `worker/lib/errors.ts`, allow statuses 409 and 410 in `errorResponse` and pass an optional `fields` map through.
    - Create `worker/stay/api.ts` with `StaySessionApi`, `StayRegistryApi`, `CreateStayCommand` and `StayResult` from the design.
    - _Requirements: R06.1.4, R06.2.2, R06.5.4_

  - [x] 1.9 Implement the stay registry
    - Create `worker/stay/registry-core.ts` (pure `reserve`, `setExpiry`, `close`, prune) and `worker/stay/StayRegistry.ts` (Durable Object wrapper, SQLite storage, one entry list).
    - Add the `STAY_REGISTRY` binding and migration `v2` `new_sqlite_classes: ["StayRegistry"]` to `wrangler.jsonc`, add `STAY_REGISTRY` to `Env` in `worker/lib/session.ts`, regenerate `worker-configuration.d.ts`, and export `StayRegistry` from `worker/index.ts`.
    - _Requirements: R06.2.6, R06.10.8_

  - [x]* 1.10 Write property test for the open-stay limit
    - **Property 16: A session never holds more than 3 open stays (P06.16)**
    - In `worker/stay/registry-core.test.ts`. Generate command sequences of reserve, setExpiry, close and clock advances.
    - **Validates: Requirements R06.2.6, R06.10.8**

  - [x] 1.11 Implement the stay routes against the interfaces
    - Create `worker/routes/stays.ts` with the seven routes: zod validation, UUID check on `:id` (404 without touching a Durable Object), sid digest, `unbindSearchId` for create (410 on failure), registry reserve, `setExpiry` or `close` after create, RPC calls typed by `StaySessionApi`, `Cache-Control: no-store` on every response, `Retry-After` on 429, `X-Night-Desk-Fixture` when the stay reports fixture mode.
    - Mount it in `worker/index.ts` and register all seven paths in `worker/routes/openapi.ts`.
    - Write `worker/routes/stays.test.ts` for the paths that never reach a stay object: schema rejection with unknown keys, malformed UUID, unbindable `searchId`, `too_many_stays` with `Retry-After`, and the OpenAPI listing.
    - _Requirements: R06.1.3, R06.2.2, R06.2.6, R06.3.1, R06.10.8, R06.10.11, R06.10.14_

  - [x] 1.12 Implement the SPA stay client and stay hook
    - Create `src/lib/api/stays.ts` with `createStay`, `getStay`, `getStayFields`, `saveTravelers`, `saveContact`, `prebook`, `acknowledgePrice`, each unwrapping `{data}` and parsing with the shared schema; tests in `src/lib/api/stays.test.ts` with a fake fetch.
    - Create `src/lib/stay/route-for-state.ts`, `src/lib/stay/hold-clock.ts` (`heldUntil`, `msUntil`), `src/lib/stay/hotel-url.ts` (`hotelUrl(view)` = `hotelHref(view.hotel.id, { checkIn, checkOut, rooms, currency })` from `src/lib/handoff/hotel-nav-state.ts`, no `searchId` in the URL, no navigation state) and `src/lib/stay/use-stay.ts` (in-memory view, lapse timer to `expiresAt` with an injected clock, 404 to `not_found`, `apply` for mutation results).
    - _Requirements: R06.3.5, R06.4.8, R06.7.5, R06.8.2, R06.9.1_

  - [x]* 1.13 Write property test for routing by state
    - **Property 15: Every state routes to the right view (P06.15)**
    - In `src/lib/stay/route-for-state.test.ts`. Generate every `StayState` and compare with the R06.3.5 table.
    - **Validates: Requirements R06.3.5**

- [x] 2. Checkpoint: lane 0 merged
  - Ensure all tests pass and `npm run typecheck` is clean. Merge lane 0 before lanes A, B and C branch. Ask the user if questions arise.

- [x] 3. Lane A: state machine
  - [x] 3.1 Implement the pure transition function
    - Create `worker/stay/machine.ts` with `StayEvent`, `MachineState`, `TransitionResult`, `transition(s, e, {phase})`, `allows(state, op)` and `EDGES`, following the design's transition table exactly. Phase 2 edges are declared and rejected when `phase` is 1.
    - _Requirements: R06.1.2, R06.1.4, R06.1.8, R06.2.5, R06.5.2, R06.5.3, R06.6.2, R06.6.3, R06.6.4, R06.7.3, R06.7.4_

  - [x]* 3.2 Write property test for edges and phase
    - **Property 1: Every step is a diagram edge and every state is phase 1 (P06.1)**
    - In `worker/stay/machine.test.ts`. Model-based run over random `StayEvent` sequences, including `BEGIN_PAYMENT`.
    - **Validates: Requirements R06.1.2, R06.1.8**

  - [x]* 3.3 Write property test for forward-only movement
    - **Property 2: A stay never returns to an earlier main-path state (P06.2)**
    - **Validates: Requirements R06.1.2**

  - [x]* 3.4 Write property test for prebook preconditions
    - **Property 3: prebooked is reached only after travelers and contact are accepted (P06.3)**
    - **Validates: Requirements R06.5.1, R06.5.2, R06.5.3, R06.6.1**

  - [x]* 3.5 Write property test for error items
    - **Property 4: ready_for_payment is reached only with empty error_items (P06.4)**
    - **Validates: Requirements R06.6.2, R06.6.3**

  - [x]* 3.6 Write property test for the acknowledged price
    - **Property 5: In ready_for_payment, total equals acknowledgedTotal equals the last confirmed total (P06.5)**
    - Generate sequences mixing cart price changes, prebook totals (equal, higher, lower) and acknowledgements with correct and wrong totals.
    - **Validates: Requirements R06.6.4, R06.7.3, R06.7.4**

  - [x]* 3.7 Write property test for invalid events
    - **Property 10: A disallowed event leaves the state unchanged and returns invalid_state (P06.10)**
    - **Validates: Requirements R06.1.4**

  - [x]* 3.8 Write property test for terminal states
    - **Property 11: expired and failed are terminal (P06.11)**
    - **Validates: Requirements R06.1.2**

- [x] 4. Lane A: partner shopping calls and fixtures
  - [x] 4.1 Add shopping schemas and normalizers
    - Create `worker/partner/shopping.ts` with tolerant schemas for cart, options, travelers, contact and prebook, `normalizeCart` (major units to `Money` through `toMinorUnits`, `expire_at`), `normalizeOptions` (enabled filter, hotel mandatory rule, `KNOWN_FIELDS` table, `translation_label` through `toPlainText`, unknown types to text, reserved envelope keys dropped), `normalizePrebook` (error item count, optional total), and the body builders for travelers (`renew: true`) and contact that keep only stored keys.
    - _Requirements: R06.2.3, R06.2.5, R06.3.2, R06.3.3, R06.3.4, R06.5.6, R06.6.2, R06.10.2, R06.10.4, R06.10.5, R06.10.10_

  - [x]* 4.2 Write property test for field normalization
    - **Property 12: Options normalize to one valid FieldDef per enabled key (P06.12)**
    - In `worker/partner/shopping.test.ts`. Generate option entries with random keys, `enabled`, `importance`, `data_type`, `translation_label` (including markup) and hotel conditions.
    - **Validates: Requirements R06.3.3, R06.3.4, R06.10.5**

  - [x]* 4.3 Write property test for partner payloads
    - **Property 13 (payload part): Partner bodies carry only stored keys (P06.13)**
    - In `worker/partner/shopping.test.ts`. Generate field lists and value maps with extra keys; assert the travelers and contact bodies contain only stored keys plus `type`, `room`, `age` and `renew`.
    - **Validates: Requirements R06.5.6**

  - [x] 4.4 Add the five methods to PartnerClient
    - In `worker/partner/partner-client.ts` add `openCart`, `shoppingOptions`, `setTravelers`, `setContact` and `prebook`, sending `X-Vertical: hotel` on all, `X-Shopping-Id` after the cart, `TIMEOUT_LONG_MS` for the cart, a new `TIMEOUT_PREBOOK_MS` of 30 000 for prebook, and no retry on any POST. Extend `worker/partner/partner-client.test.ts` for headers, bodies, timeouts and no-retry.
    - _Requirements: R06.2.3, R06.2.4, R06.2.7, R06.6.1, R06.10.1_

  - [x] 4.5 Map shopping failures
    - In `worker/partner/errors.ts` add route names for the shopping calls, the 409 status, and the cart rule (`context.upstream_error == "OfferExpired"` to `offer_unavailable`). Expose a helper that extracts a known field key from a rejection `context` without reading message text. Extend `worker/partner/errors.test.ts`, keeping P03.2 green.
    - _Requirements: R06.2.2, R06.2.7, R06.5.5, R06.10.12_

  - [x] 4.6 Add shopping fixtures and scenarios
    - Add the fixture files listed in the design (`shopping-cart.*`, `options.*`, `shopping-travelers.saved.json`, `shopping-contact.*`, `shopping-prebook.*`, `search.trials.json`, `rooms.trials.json`) with invented data only.
    - In `worker/partner/fixtures.ts` implement the five methods, the reserved destination `nd-fixture-trials`, the reserved offer ids `nd-fixture-offer-<scenario>`, and the scenario carried in the fixture shopping id. Existing fixture searches and rooms stay unchanged.
    - Extend `worker/partner/fixtures.test.ts` so every shopping fixture passes its live schema and every scenario is reachable; update the snapshot only for the new entries.
    - _Requirements: R06.10.9_

- [x] 5. Lane A: stay service and Durable Object
  - [x] 5.1 Implement the record store and field helpers
    - Create `worker/stay/store.ts` (`StayRecord`, `StayStore` interface, in-memory store, Durable Object store over SQLite-backed storage, `toView` that omits `shoppingId`, owner digest, partner search id, fields and digests) and `worker/stay/fields.ts` (pick known keys per scope, required keys).
    - _Requirements: R06.1.1, R06.2.4, R06.3.1, R06.5.6_

  - [x] 5.2 Implement the serial lock
    - Create `worker/stay/serial.ts` with `createSerial()`, a promise chain that starts each run after the previous one settles, success or failure.
    - _Requirements: R06.1.5_

  - [x] 5.3 Implement the stay service
    - Create `worker/stay/stay-service.ts` with `createStayService(deps)` and the seven operations plus `alarm()`, exactly as the design's operation table, create steps, replay digests, error mapping table and alarm rules describe. Owner check first, then `allows`, then at most one partner call, then the machine, then persist and reschedule the alarm.
    - Read the hotel name through the existing property cache helpers on create and compute due-at-hotel lines with `dueAtHotelLines` from brief 05's `shared/price-breakdown.ts`, tolerating failure.
    - Log transitions as `{stay: "transition", from, to, correlationId}` only.
    - _Requirements: R06.1.3, R06.1.4, R06.1.5, R06.1.6, R06.1.7, R06.2.1, R06.2.2, R06.2.3, R06.2.5, R06.2.7, R06.3.1, R06.3.2, R06.5.1, R06.5.2, R06.5.3, R06.5.4, R06.5.5, R06.6.1, R06.6.2, R06.6.3, R06.6.4, R06.6.5, R06.7.3, R06.7.4, R06.9.3, R06.10.2, R06.10.3, R06.10.6, R06.10.10, R06.10.12, R06.10.14_

  - [x]* 5.4 Write property test for replays
    - **Property 6: A repeated step with identical input calls the partner once and returns the same view (P06.6)**
    - In `worker/stay/stay-service.test.ts` with a recording fake `PartnerClient`, fake store and fake clock.
    - **Validates: Requirements R06.1.5**

  - [x]* 5.5 Write property test for traveler rooms and occupancy
    - **Property 7: Accepted travelers match the offer rooms and the search occupancy (P06.7)**
    - Generate search occupancies (1 to 8 rooms, 1 to 4 adults, 0 to 3 children with ages) and offer rooms with arbitrary `idx` values; submit matching and mismatching traveler lists.
    - **Validates: Requirements R06.5.1**

  - [x]* 5.6 Write property test for session isolation
    - **Property 8: A stay is never readable or writable by another session (P06.8)**
    - **Validates: Requirements R06.1.3, R06.10.14**

  - [x]* 5.7 Write property test for expiry and purge
    - **Property 17: Holds expire at the clamped expiry and guest data is gone after 24 hours (P06.17)**
    - Generate creation times, cart `expire_at` values (valid, absent, malformed, past, beyond 24 hours), states and alarm firing times.
    - **Validates: Requirements R06.1.6, R06.1.7, R06.10.2**

  - [x]* 5.8 Write property test for serialization
    - **Property 19: Concurrent mutating calls never overlap partner calls and end in a serial outcome (P06.19)**
    - Use fast-check's scheduler to interleave calls and fake partner responses.
    - **Validates: Requirements R06.1.5**

  - [x]* 5.9 Write property test for value-free service output
    - **Property 13 (service part): No response, error or log entry contains a submitted guest value (P06.13)**
    - Capture the logger and every `StayResult` over random flows with random guest values of 3 or more characters.
    - **Validates: Requirements R06.9.3**

  - [x] 5.10 Implement the StaySession Durable Object
    - Fill `worker/stay/StaySession.ts`: build the store, `defaultClientFactory(env)`, the serial lock and the service in the constructor; expose the `StaySessionApi` RPC methods and `alarm()`; close the registry entry on `expired` and `failed`.
    - _Requirements: R06.1.1, R06.1.5, R06.1.6, R06.1.7_

  - [x] 5.11 Write Workers-runtime flow tests
    - Create `worker/stay/stay-session.test.ts`: the happy path through every route in fixture mode; each fixture scenario; another session's cookie gets 404; `invalid_state` with no partner call; alarms fired with the Workers test helpers move to `expired` and purge at 24 hours; `Cache-Control: no-store` on every response; a fourth open stay gets 429 `too_many_stays`.
    - _Requirements: R06.1.3, R06.1.4, R06.1.6, R06.1.7, R06.2.6, R06.10.9, R06.10.11, R06.11.2_

  - [x] 5.12 Run a manual staging check
    - With the owner's go-ahead, run one cart, both option groups and one prebook against staging by hand (not in CI, not in `contract:live`, because a cart places a real hold). Record in `docs/kiro-log.md` (through the coordinator) whether `expire_at`, the prebook total and the `title` values match the design, and update the open questions.
    - _Requirements: R06.1.6, R06.3.3, R06.10.2, R06.10.10_
    - Done 2026-11-21 on the hardening branch (`feat/p6-harden`, merged `9c4de2d`). Findings: `expire_at` is present with microseconds, about 20 minutes after the cart; option entries carry `type`, `data_type: "str"`, boolean or empty `importance` and a capitalised `Nationality`; the contact phone is optional; offer room `idx` starts at 1; the hotel prebook response has no total (R06.10.10 applies); staging lists 5 `title` values, so the ledger now offers only partner-listed titles. The normalizers handle each shape and the fixtures mirror them. Open questions updated in `requirements.md` and `design.md` (Implementation notes); the `docs/kiro-log.md` entry is the coordinator's.

- [x] 6. Lane B: shared stay UI
  - [x] 6.1 Build the stay summary
    - Create `src/components/stay/stay-summary.tsx` and `stay.css`: the `.d-sel` panel, `.d-facts` rows, `.d-foot` total and the hold fob, all from tokens; the narrow sticky bar with "Stay details" disclosure; landmark `aside` named "Your stay".
    - _Requirements: R06.4.9, R06.8.2_

  - [x] 6.2 Build the price shift dialog and banner
    - Create `src/components/stay/price-shift-dialog.tsx` and `price-shift-banner.tsx`: title, plain subtitle, was, now and difference rows with `formatMoney` and `moneyDiff`, exactly two actions, Escape to the banner, accept through `acknowledgePrice`, choose another room through `hotelUrl`.
    - _Requirements: R06.7.1, R06.7.2, R06.7.3, R06.7.4, R06.7.5, R06.7.6_

  - [x] 6.3 Build the lapse page and the stay gate
    - Create `src/components/stay/lapse-page.tsx` (the three lapse variants) and `stay-gate.tsx` (loading, not found, price, lapse, error with `ApiErrorState` and countdown, redirect by state with `replace`, forward actions disabled while a price change is pending).
    - _Requirements: R06.3.5, R06.7.2, R06.9.1, R06.9.2, R06.10.12_

  - [x] 6.4 Test the shared stay UI
    - Component tests for every gate branch, the dialog's two actions, Escape to banner with focus on its first action, disabled forward actions, accept and 409 refresh, lapse variants, the countdown enabling "Try again" at zero (injected clock), and axe with zero serious or critical violations at each fright level.
    - _Requirements: R06.3.5, R06.7.1, R06.7.2, R06.9.1, R06.9.2, R06.10.12, R06.11.4_

- [x] 7. Lane B: the ledger
  - [x] 7.1 Implement the ledger form model and pen gate
    - Create `src/features/ledger/ledger-form.ts` (pure reducer: values, touched, errors, dirty and saved digests per section, first-invalid key) and `src/features/ledger/pen-gate.ts` (`createPenGate(500)`).
    - _Requirements: R06.4.3, R06.4.4, R06.4.5, R06.4.8_

  - [x]* 7.2 Write property test for the pen gate
    - **Property 14: pen-scratch plays at most once per field and never twice within 500 ms (P06.14)**
    - In `src/features/ledger/pen-gate.test.ts`. Generate sequences of (field, validity, time) changes.
    - **Validates: Requirements R06.4.4**

  - [x] 7.3 Build the ledger fields and blocks
    - Create `ledger-field.tsx` (Field wrapper with label, required word, description, error, `autocomplete`, Input or Select, underline states, ink blot and pen stroke at Dusk and Witching Hour), `traveler-block.tsx` (lead guest, adult and child headings, read-only child age) and `contact-block.tsx` (email notice, disabled until travelers are saved).
    - _Requirements: R06.4.1, R06.4.2, R06.4.5, R06.4.7_

  - [x] 7.4 Build the ledger page
    - Create `ledger-page.tsx` and `ledger.css` and replace `src/features/ledger/index.tsx` to render the page inside `StayGate` with `expect="ledger"`. Load fields with `getStayFields`, build blocks with `expectedTravelers`, wire blur and submit validation, `pen-scratch` through `useSound()` and the gate, "Save guests", "Save contact" and "Continue to payment" (save unsaved sections, prebook, route by state, inline `ApiErrorState` for 502, 504 and 429). Move focus to the `h1` on load and to the first invalid field on submit.
    - _Requirements: R06.4.1, R06.4.4, R06.4.5, R06.4.6, R06.4.8, R06.4.9, R06.5.4, R06.5.5, R06.6.5, R06.6.6_

  - [x] 7.5 Test the ledger
    - Component tests: one group per room and one block per guest; autocomplete tokens; required markers; blur and submit validation; server `fields` mapped to inputs; form-level partner rejection; focus to the first invalid field; continue flow for each prebook outcome; no `localStorage`, `sessionStorage` or `history` writes with guest values (spies); axe at each fright level.
    - _Requirements: R06.4.1, R06.4.2, R06.4.3, R06.4.5, R06.4.6, R06.4.8, R06.6.6, R06.11.4_

  - [x] 7.6 Record token gaps
    - Append the token gaps from the design (15px and 17px type, `--hot`, fob colours, warning surface) to `docs/handoff/token-requests.md`, and mark each use with `TODO(token)`.
    - _Requirements: R06.11.4_

- [x] 8. Lane C: the payment page
  - [x] 8.1 Implement the payment provider seam
    - Create `src/features/payment/payment-provider.ts` (`PaymentStart`, `PaymentProvider`, `getPaymentProvider()`), `noop-payment-provider.ts` and `judge-notice.ts` (`JUDGE_NOTICE = ""`).
    - _Requirements: R06.8.5, R06.8.6_

  - [x] 8.2 Build the Pay button
    - Create `pay-button.tsx`: visible "Pay the ferryman", accessible name "Pay <total> and book", `data-agent-confirm="Charges the card and books the room"`, `aria-disabled="true"` and the note "Card payment opens in the next release" while the provider is unavailable, and a press that does nothing else.
    - _Requirements: R06.8.3, R06.8.4_

  - [x] 8.3 Build the payment page body
    - Create `payment-page.tsx`, `change-details.tsx` and `payment.css`: your stay, total and average per night, `ClosetBreakdown` and `CurseClause` (from brief 05's shared location, with the fallback in the design if they have not landed), lead guest and contact email, the hold fob, the judge notice area, the Pay button, and "Change guest details" with "Start again with this hotel". The body takes a `StayView` prop so it can be built before lane B merges.
    - _Requirements: R06.8.1, R06.8.2, R06.8.6, R06.8.7_

  - [x] 8.4 Wire the page into the stay gate (after lane B merges)
    - Replace `src/features/payment/index.tsx` to render the body inside `StayGate` with `expect="payment"`, so the price dialog, the lapse at `expiresAt` and the redirects apply.
    - _Requirements: R06.3.5, R06.8.2_

  - [x] 8.5 Test the payment page
    - Component tests: every R06.8.1 item present for a fixture `StayView`; Pay button name, attribute and `aria-disabled`; pressing it calls nothing; the factory returns the noop provider; the empty judge notice renders nothing; `dueAtHotel: null` shows the "could not be loaded" line; lapse at the deadline with an injected clock; axe at each fright level.
    - _Requirements: R06.8.1, R06.8.2, R06.8.3, R06.8.4, R06.8.5, R06.8.6, R06.8.7, R06.11.4_

- [x] 9. Integration: end-to-end flow (after lanes A, B and C merge)
  - [x] 9.1 Write the stay flow end-to-end suite
    - Create `e2e/stay-flow.spec.ts` in fixture mode: room door, "Take this key", ledger, continue to payment, payment page, at `lights-on`, `dusk` and `witching-hour`, with axe on every page; one keyboard-only run; one reduced-motion run. Unhappy paths with the trials hotel: cart price change accepted, prebook price rise accepted, prebook price fall shown as a saving, prebook error items to "This room slipped away", prebook 429 with countdown, contact rejected on postcode, lapse by clock.
    - _Requirements: R06.3.5, R06.6.6, R06.7.1, R06.7.6, R06.9.1, R06.9.2, R06.10.9, R06.10.12, R06.11.4_

- [x] 10. Final checkpoint
  - Ensure all tests pass, `npm run typecheck` and the token lint are clean, and no diff contains guest-shaped data, keys or private hostnames. Ask the user if questions arise.
  - Re-checked on main at `ad35880` on 2026-11-21: `npm run typecheck` clean, `vitest run` 148 files and 1818 tests passing, `npm run lint:tokens` clean. The guest-data and secret scan was part of each lane's review rounds.

- [x] 11. Owner UAT: the minimal hotel checkout (amended 2026-11-21, owner UAT)
  - [x] 11.1 Amend the spec first: the owner quote, the partner evidence and the supplier risk of nameless guests in requirements (Introduction, R06.3.3, R06.4.1, R06.4.6, the R06.4 and R06.5 reconciliations, Open questions) and design (The ledger, Form state, Save flow, Copy, Open for owner).
    - _Requirements: R06.3.3, R06.4.1, R06.4.6, R06.5.1, R06.5.3, R06.5.6_
  - [x] 11.2 Shared rules: `leadLines`, `leadFields`, `leadIndex`, `partyErrors` in `shared/stay-rules.ts`; `validateTravelers` and `validateContact` accept and require only the lead lines' keys; the partner's `importance` decides nothing. Keep P06.9 and P06.13 as properties over the new paths.
    - _Requirements: R06.4.3, R06.5.1, R06.5.4, R06.5.6_
  - [x] 11.3 Ledger: `LeadBlock` (four boxed lines) and `PartyList` (read-only party) replace `TravelerBlock` and `ContactBlock`; one "Continue to payment" action saves travelers then contact when changed, then prebooks; a refusal of an unasked detail is a focused note on the block. Boxed field look in `ledger.css` only.
    - _Requirements: R06.4.1, R06.4.2, R06.4.5, R06.4.6, R06.4.7, R06.6.6_
  - [x] 11.4 Tests: unit (ledger form and page, stay rules, Worker stay service and session) and `e2e/stay-flow.spec.ts`, `e2e/ledger-scenarios.spec.ts` and `e2e/stay-support.ts` fill four lines; the postcode refusal scenario now checks the block's note.
    - _Requirements: R06.10.9, R06.11.4_

## Status (2026-11-21)

Every task above is implemented and merged on main (lane 0 `412bdfb`, lane A `6b0850c`, lane B `c1adcda`, lane C `0c1f8b5`, hardening `9c4de2d`, closing `ad35880`), verified against the code and tests. Notes:

- Task 9.1 grew into three files: `e2e/stay-flow.spec.ts` (payment page and the whole flow), `e2e/ledger-scenarios.spec.ts` (every trials scenario on the ledger, axe at each level and size) and `e2e/stay-support.ts` (shared helpers). The prebook timeout scenario ("quiet") is covered there too.
- Task 8.4 removed the interim gate; phase 2 states on the payment route show the plain failure page, never a Pay control.
- An added property P06.20 (search criteria bound into the `searchId`) lives in `worker/lib/search-binding.test.ts`.
- Deviations from the design are recorded in place and in `design.md`, "Implementation notes (2026-11-21)" and "Open for owner".

## Parallel work lanes

Each lane runs in its own git worktree. Lane 0 merges first; A, B and C branch from it and run at the same time. No file is owned by two lanes. Tests live with their files and belong to the same lane.

### Lane 0: shared contracts (tasks 1, 2)

Small and first. Everything the other lanes compile against.

- `shared/schemas/stay.ts`, `shared/stay-rules.ts`, `shared/stay-rules.test.ts`, `shared/stay-money.ts`, `shared/stay-money.test.ts`
- `shared/errors.ts`, `shared/schemas/errors-body.ts`
- `worker/stay/api.ts`, `worker/stay/registry-core.ts`, `worker/stay/registry-core.test.ts`, `worker/stay/StayRegistry.ts`
- `worker/lib/errors.ts`, `worker/lib/session.ts`, `wrangler.jsonc`, `worker-configuration.d.ts`
- `worker/routes/stays.ts`, `worker/routes/stays.test.ts`, `worker/routes/openapi.ts`, `worker/index.ts`
- `src/lib/api/stays.ts`, `src/lib/api/stays.test.ts`
- `src/lib/stay/route-for-state.ts`, `src/lib/stay/hold-clock.ts`, `src/lib/stay/hotel-url.ts`, `src/lib/stay/use-stay.ts` and their tests

### Lane A: backend, Durable Object and partner shopping (tasks 3, 4, 5)

- `worker/stay/machine.ts`, `worker/stay/machine.test.ts`
- `worker/stay/store.ts`, `worker/stay/store.test.ts`, `worker/stay/fields.ts`, `worker/stay/fields.test.ts`, `worker/stay/serial.ts`, `worker/stay/serial.test.ts`
- `worker/stay/stay-service.ts`, `worker/stay/stay-service.test.ts`
- `worker/stay/StaySession.ts`, `worker/stay/stay-session.test.ts`
- `worker/partner/shopping.ts`, `worker/partner/shopping.test.ts`
- `worker/partner/partner-client.ts`, `worker/partner/partner-client.test.ts`
- `worker/partner/errors.ts`, `worker/partner/errors.test.ts`
- `worker/partner/fixtures.ts`, `worker/partner/fixtures.test.ts`, `worker/partner/__snapshots__/fixtures.test.ts.snap`
- New files in `fixtures/partner/`: `shopping-cart.held.json`, `shopping-cart.price-changed.json`, `options.travelers.json`, `options.booking-contacts.json`, `shopping-travelers.saved.json`, `shopping-contact.saved.json`, `shopping-contact.rejected.json`, `shopping-prebook.confirmed.json`, `shopping-prebook.price-up.json`, `shopping-prebook.price-down.json`, `shopping-prebook.error-items.json`, `search.trials.json`, `rooms.trials.json`

### Lane B: shared stay UI and the ledger (tasks 6, 7)

- `src/components/stay/stay-summary.tsx`, `price-shift-dialog.tsx`, `price-shift-banner.tsx`, `lapse-page.tsx`, `stay-gate.tsx`, `stay.css` and their tests
- `src/features/ledger/index.tsx`, `ledger-page.tsx`, `traveler-block.tsx`, `contact-block.tsx`, `ledger-field.tsx`, `ledger-form.ts`, `pen-gate.ts`, `ledger.css` and their tests
- `docs/handoff/token-requests.md` (append only)

### Lane C: payment page (tasks 8, 9)

- `src/features/payment/index.tsx`, `payment-page.tsx`, `pay-button.tsx`, `payment-provider.ts`, `noop-payment-provider.ts`, `judge-notice.ts`, `change-details.tsx`, `payment.css` and their tests
- `e2e/stay-flow.spec.ts`

Ordering inside the parallel phase:

- Task 8.4 waits for lane B (it imports `StayGate`). Tasks 8.1 to 8.3 and 8.5 (except the gate cases) do not.
- Task 9.1 waits for lanes A, B and C, and for brief 05's room door to call `createStay`.
- `src/lib/stay/hotel-url.ts` (task 1.12) needs front-desk-search lane 0 (`src/lib/handoff/`) merged; the rest of lane 0 does not.
- Lane B and lane C test against fixture `StayView` objects built from `shared/schemas/stay.ts`; they do not need lane A until task 9.1.

## Interfaces with other specs

What 06 expects from 05 (property and key rack), detailed in the design:

- The room door calls `createStay` from `src/lib/api/stays.ts` (owned here, lane 0) with the `CreateStayInput` shape, returns the Promise from `onClick`, and navigates to `/ledger/:stayId` on success. 05 does not write its own `stays.ts`.
- 05 shows the create errors on the room door: `offer_unavailable`, `search_expired`, and also `too_many_stays` (with the time from `retryAfter`), `rate_limited` (countdown) and generic failures.
- `ClosetBreakdown` and `CurseClause` (and their pure modules) live outside `src/features/property` so the payment page can import them, and take a `PriceBreakdown`; 05 adds the flag `dueAtHotelUnavailable` for "due-at-hotel lines unavailable" (property content could not be read at create), so the closet does not say "None reported" when it does not know (05 Requirement 4.12).
- 05 owns `shared/money.ts` (`formatMoney`), `shared/offer-terms.ts` (`PriceBreakdown`, `TimelineStep`), `shared/price-breakdown.ts` (`breakDown`, `dueAtHotelLines`), `shared/cancellation-timeline.ts` (`toTimeline`), `shared/partner-time.ts`, `src/components/closet-breakdown.tsx`, `src/components/curse-clause.tsx` and `src/components/offer-terms.css`; 06 imports them, never edits them, and lists none of them in its lanes.
- The `/hotel/:id` URL is built by 04's `hotelHref` in `src/lib/handoff/hotel-nav-state.ts`; 06 calls it from `src/lib/stay/hotel-url.ts` with dates, rooms and currency only. A `searchId` never goes in a URL, so 05 opens such a link on its Check rates form, prefilled.
- The request is `POST /api/stays` with `CreateStayRequest`, the same shape as 05's `CreateStayInput` (`currency` required); 06 owns `src/lib/api/stays.ts` and `shared/schemas/stay.ts`.

What 06 gives 04 and 05: nothing else they must call. The trials fixture hotel appears only for the reserved destination `nd-fixture-trials`, so 04 and 05 fixtures are unchanged.
