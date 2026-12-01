# Design Document

## Overview

This spec carries a chosen offer from "Take this key" on the room door to a payment page whose Pay control is present but inactive. It has two halves.

Backend (`worker/`, `shared/`):

1. A pure state machine, `worker/stay/machine.ts`, with the phase 1 states, side states and declared phase 2 states.
2. A pure-logic service, `worker/stay/stay-service.ts`, that runs one stay operation: check the state with the machine, make the partner call, apply the event, persist. All I/O is injected, so it is tested in Node with fakes.
3. The `StaySession` Durable Object (one per stay, SQLite storage), a thin wrapper that owns the serial lock, storage, alarms and the partner client, and exposes the service over Durable Object RPC.
4. The `StayRegistry` Durable Object (one per browser session) that enforces "at most 3 open stays".
5. Five shopping methods on `PartnerClient` with tolerant schemas and normalizers, plus shopping fixtures with scenario offers.
6. The routes in `worker/routes/stays.ts`, which validate, check the session, and call the two Durable Objects.

Frontend (`src/`):

1. A typed API module `src/lib/api/stays.ts` and a stay hook `src/lib/stay/use-stay.ts`.
2. A shared `StayGate` in `src/components/stay/` that routes by state (R06.3.5), shows the Price_Shift_Dialog, the lapse page and the hold clock, used by both pages.
3. The Ledger (`src/features/ledger/`): fields from the API, client validation shared with the server, the `pen-scratch` cue, save and continue.
4. The Payment_Page (`src/features/payment/`): the full summary, the reused closet and curse clause, and the inactive "Pay the ferryman" Button behind `PaymentProvider`.

Nothing on these pages is raked. They are parchment and ink on the dark house, typeset in the three token fonts, with no hall imagery (`night-desk-design.md`, "The ledger and payment pages (brief 06) are not redesigned yet").

### What the code, portal and mock fix (2026-11-20)

| Topic | Fact | Effect on this design |
|---|---|---|
| DO binding | `STAY_SESSION` bound, migration `v1` `new_sqlite_classes: ["StaySession"]`. `worker/index.ts` re-exports `StaySession`. `Env` lives in `worker/lib/session.ts`. | Keep it. Add `STAY_REGISTRY` with migration `v2` `new_sqlite_classes: ["StayRegistry"]`. |
| Partner context | `partnerContext` is mounted only on places, search and properties. `defaultClientFactory(env)` picks fixture or live by `FIXTURE_MODE`. | Stay routes do not use `partnerContext` for shopping. The Durable Object builds its own client with `defaultClientFactory(this.env)`. The route still marks fixture responses with `X-Night-Desk-Fixture: 1`. |
| Errors | `errorResponse(c, status: 400 \| 401 \| 403 \| 404 \| 429 \| 500, ...)`; `MappedFailure.status` has no 409. `ApiError` has no `fields`. | Widen both to 409 and 410; add optional `fields` to `ApiError` and `ApiErrorSchema` (R06.10.13). |
| 429 | Partner 429 maps to `rate_limited` with `retryAfter` in the body and `Retry-After` header. `src/app/api-error-state.tsx` already renders "The spirits are restless" with `useCountdown`. | Reuse `ApiErrorState` and `classifyApiError` for every stay call. |
| Rate limit | `/api/stays*` falls in `RL_GENERAL` (about 30 per 10 s per session, approximate and counted per Cloudflare location). | No new binding. |
| Search id | Session-bound by HMAC (`unbindSearchId(bound, sid, secret)`). | The route unbinds before the Durable Object is called. |
| Cart (portal) | Body `{vertical, searchId, meta: {offer_id}}`; response `shoppingId`, `shopping.expire_at`, `shopping.currency_code`, `product.price_info.{total_amount, old_amount, price_changed}`. Vertical defaults to `flight`. Unknown offer is 400 with `context.upstream_error: "OfferExpired"`. | R06.10.1, R06.10.2. `total_amount` is a major-unit number converted with `toMinorUnits`. |
| Options (portal) | `result[]` of `{key, group, enabled, importance, data_type, translation_label, product_condition}`. No labels, option lists or limits. Staging marks contact `title`, `address`, `city`, `postcode` mandatory for hotels. | Labels, types and limits come from a known-key table (R06.10.5). |
| Travelers (portal) | `travelers[]` of `{type, room, age?, title?, first_name, last_name, ...}`, plus `renew`. Appends unless `renew: true`. | Always `renew: true` (R06.10.4). |
| Contact (portal) | `{contact: {title, first_name, last_name, email, phone, country_code, ...}}`. | Body built from the stored contact field keys only. |
| Prebook (portal) | Header `X-Vertical: hotel`, `X-Shopping-Id`. Hotel response `{shopping, confirmed_products, error_items[]}`; no documented total. | R06.10.10: total optional. |
| Expired cart (portal) | 404 `BFF-UPSTREAM-0051` "resource does not exist or its session has expired". | R06.10.3: a 404 after the cart moves the stay to `expired`. |
| Mock | `docs/design/residential-floor-mockup.html` has no ledger, payment, price-shift, hold timer, lapse or 429 screen. It ends at "Key in hand" with the note that the ledger "is not in this mockup". | Every screen here is designed in the mock's language (plate, `.d-sel` panel, `.d-notice` parchment, `.d-facts` rows, `.d-foot` total, `.h-btn` and `.d-book` buttons, `.s-where` underline input) and mapped to tokens. Each section says "not in the mock" where that applies. |
| Sound | `SoundCue` includes `pen-scratch`; engine gap 300 ms. | The ledger adds its own 500 ms gate (R06.4.4). |
| Shared price UI | `ClosetBreakdown`, `CurseClause`, `breakDown`, `toTimeline`, `formatMoney` do not exist yet. The property-and-key-rack spec draft places them in `src/components/` and `shared/`. | 06 imports them; see "Interfaces with other specs". |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    RD[Room door, brief 05] -->|createStay| API[src/lib/api/stays.ts]
    LG[Ledger /ledger/:stayId] --> API
    PP[Payment page /payment/:stayId] --> API
    LG & PP --> GATE[StayGate, use-stay]
  end
  API -->|same origin, nd_session cookie| R[worker/routes/stays.ts]
  R -->|reserve, release| REG[StayRegistry DO, one per session]
  R -->|RPC| SS[StaySession DO, one per stay]
  SS --> SVC[stay-service.ts]
  SVC --> M[machine.ts, pure]
  SVC --> PC[PartnerClient shopping methods]
  SVC --> ST[store.ts, SQLite]
  PC -->|live| P[(Altovo Partner API)]
  PC -->|FIXTURE_MODE| FX[(fixtures/partner)]
  SS -->|alarm| SVC
```

Request path for every stay route: session guard and `RL_GENERAL` (existing middleware) -> zod validation of params and body (`shared/schemas/stay.ts`) -> route handler -> `StaySession` stub RPC -> serial lock -> service -> machine check -> at most one partner call -> machine apply -> persist -> `StayView`.

## File layout

```
shared/schemas/stay.ts              Stay types and request/response schemas (StayState, FieldDef, Traveler, Contact, PriceChange, StayView)
shared/stay-rules.ts                Pure field validation shared by Ledger and server; autocomplete table; occupancy check
shared/stay-money.ts                moneyEquals, moneyDiff (formatMoney itself comes from brief 05's shared/money.ts)
shared/errors.ts                    ApiError gains optional fields (edited)
shared/schemas/errors-body.ts       ApiErrorSchema gains optional fields (edited)

worker/stay/api.ts                  RPC result types and the StaySessionApi / StayRegistryApi interfaces
worker/stay/machine.ts              Pure transition function
worker/stay/stay-service.ts         One stay operation at a time; injected store, partner, clock, ids
worker/stay/store.ts                StayRecord persistence over a small KV-like interface; SQLite adapter
worker/stay/fields.ts               FieldDef helpers: pick known keys, required keys, payload filtering
worker/stay/serial.ts               Promise-chain lock used by the Durable Object
worker/stay/StaySession.ts          Durable Object wrapper (existing file, filled in)
worker/stay/registry-core.ts        Pure open-stay counting
worker/stay/StayRegistry.ts         Durable Object wrapper for the registry
worker/routes/stays.ts              The seven stay routes
worker/partner/shopping.ts          Tolerant partner schemas and normalizers for cart, options, travelers, contact, prebook
worker/partner/partner-client.ts    Five shopping methods (edited)
worker/partner/errors.ts            Cart failure mapping, 409 status (edited)
worker/partner/fixtures.ts          Shopping fixtures and scenario selection (edited)
fixtures/partner/shopping-*.json, options.*.json, search.trials.json, rooms.trials.json

src/lib/api/stays.ts                createStay, getStay, getStayFields, saveTravelers, saveContact, prebook, acknowledgePrice
src/lib/stay/use-stay.ts            Load, hold, refresh and expire one stay in memory
src/lib/stay/route-for-state.ts     Pure state -> view mapping (R06.3.5)
src/lib/stay/hold-clock.ts          "Held until 21:40" formatting and lapse timing
src/lib/stay/hotel-url.ts           hotelUrl(view): hotelHref from src/lib/handoff/ with dates, rooms and currency only
src/components/stay/stay-gate.tsx, stay-summary.tsx, price-shift-dialog.tsx, price-shift-banner.tsx, lapse-page.tsx, stay.css
src/features/ledger/index.tsx, ledger-page.tsx, traveler-block.tsx, contact-block.tsx, ledger-field.tsx, ledger-form.ts, pen-gate.ts, ledger.css
src/features/payment/index.tsx, payment-page.tsx, pay-button.tsx, payment-provider.ts, noop-payment-provider.ts, judge-notice.ts, change-details.tsx, payment.css
e2e/stay-flow.spec.ts
```

Deviations from the brief's file list, all for steering rules: kebab-case file names; `validate.ts` becomes `shared/stay-rules.ts` so the Ledger and the server run the same rules (P06.9); `PriceShiftDialog`, `LapsePage`, `StaySummary` and `useStay` move out of `features/ledger` into `src/components/stay/` and `src/lib/stay/`, because the payment page needs them and features may not import from each other.

## Backend design

### Shared data shapes (`shared/schemas/stay.ts`)

Types are inferred from zod schemas, as in partner-proxy. The brief's shapes are kept; additions are marked.

```ts
export const PHASE_1_STATES = ["created", "held", "travelers_saved", "contact_saved", "prebooked", "ready_for_payment",
  "price_changed", "expired", "failed"] as const;
export const PHASE_2_STATES = ["paying", "booking", "confirmed", "payment_failed", "booking_failed", "cancelled"] as const;
export type StayState = (typeof PHASE_1_STATES)[number] | (typeof PHASE_2_STATES)[number];

export interface FieldDef {
  key: string; label: string; scope: "traveler" | "contact"; required: boolean;
  type: "text" | "email" | "tel" | "select" | "date" | "number";
  options?: { value: string; label: string }[]; maxLength?: number; description?: string;
  autocomplete?: string;                                  // added: from the known-key table, R06.4.2
}
export interface Traveler { room: number; type: "adult" | "child"; age?: number; values: Record<string, string> }  // room = offer rooms[].idx
export interface Contact { values: Record<string, string> }
export interface PriceChange { previous: Money; current: Money; resumeTo: "held" | "ready_for_payment" }
export interface StayView {
  stayId: string; state: StayState; expiresAt: string;
  hotel: { id: string; name: string | null };            // name null when content could not be read (R06.10.6)
  search: { checkIn: string; checkOut: string; nights: number; rooms: { adults: number; children: number[] }[];
            searchId: string; currency: string };          // added: searchId (session-bound form) and currency, R06.10.7
  offer: Offer; total: Money; acknowledgedTotal: Money;
  dueAtHotel: string[] | null;                             // added: property fees and on-site payments as lines; null = unavailable
  travelers: Traveler[] | null; contact: Contact | null; priceChange: PriceChange | null;
  contactEmail: string | null;                             // added 2026-11-21: resolved on the Worker, one of the saved contact values
  failure: "room_unavailable" | "hold_failed" | null;
}

// Requests (z.strictObject, unknown keys rejected)
CreateStayRequest      = { propertyId: string(1..128), searchId: string(1..512), offerId: string(1..4096), search: CreateStaySearch }   // offerId: opaque partner id (amended 2026-11-21)
CreateStaySearch       = { checkIn: isoDate, checkOut: isoDate, rooms: RoomOccupancy[] (1..8), currency: SupportedCurrency }   // currency required: 05 always sends it
StayIdParam            = { id: uuid }
SaveTravelersRequest   = { travelers: { room: int>=0, type: "adult"|"child", age?: int 0..17, values: Record<key, string(0..254)> }[] (1..40, the search limits' rooms x (adults + children); amended 2026-11-21) }
SaveContactRequest     = { values: Record<key, string(0..254)> }
AcknowledgePriceRequest= { total: Money }
FieldsResponse         = { fields: FieldDef[] }
```

`CreateStayInput` in the 05 spec has exactly the `CreateStayRequest` shape (`{ propertyId, searchId, offerId, search: { checkIn, checkOut, rooms, currency } }`, currency always present), so `createStay` satisfies R05.6.2 unchanged. The route is `POST /api/stays`; `src/lib/api/stays.ts` and `shared/schemas/stay.ts` are owned here (lane 0).

Value maps are keyed by the partner key. At most 40 keys per map; keys match `^[a-z][a-z0-9_]{0,63}$`. A key not in the stored field list is rejected by the server with a `fields` entry (R06.5.6), never silently dropped.

### Shared rules (`shared/stay-rules.ts`)

One pure module used by both the Ledger (on blur and submit) and the server (before the partner call), so P06.9 holds by construction and is still tested.

```ts
export const NAME_KEYS = ["first_name", "last_name", "given_name", "family_name"];
export function validateValue(field: FieldDef, raw: string): string | null;            // null = valid, else plain message
export function validateTravelers(fields: FieldDef[], travelers: Traveler[], search: StaySearch, offerRooms: OfferRoom[]):
  Record<string, string>;                                                                // "t<i>.<key>" -> message
export function validateContact(fields: FieldDef[], contact: Contact): Record<string, string>; // "c.<key>" -> message
export function expectedTravelers(search: StaySearch, offerRooms: OfferRoom[]): Traveler[];  // empty values, room = idx, ages from search
export function autocompleteFor(key: string): string | undefined;
// Amended 2026-11-21, owner UAT:
export function leadLines(fields: FieldDef[]): LeadLine[];        // title, given, family, email: field, targets {scope, key}
export function leadFields(fields: FieldDef[], scope: FieldScope): FieldDef[]; // the keys a scope may carry, required
export function leadIndex(travelers: Traveler[], offerRooms: OfferRoom[]): number; // first adult of the first booked room
export function partyErrors(travelers: Traveler[], search: StaySearch, offerRooms: OfferRoom[]): Record<string, string>;
```

Amended 2026-11-21, owner UAT: `validateTravelers` checks the lead traveler against `leadFields(fields, "traveler")` and every other traveler against no fields, so any value on another guest is "not asked for"; `validateContact` checks the contact against `leadFields(fields, "contact")`. Every lead line is required whatever the partner's `importance`, which is advisory for a hotel-only cart. P06.9 now compares the Ledger's per-line check (one value written under every key its line targets) with the server's list check; it still holds by construction.

Rules (R06.4.3), applied after trimming:

| Rule | Applies to | Message (plain, names the field and the fix) |
|---|---|---|
| Required non-empty | `required: true` | "<Label> - enter this detail." |
| 1 to 60 characters | `NAME_KEYS`, `title` excluded | "<Label> - use 1 to 60 characters." |
| Address format, 254 or fewer | `type: "email"` | "Enter a valid email address" (brief wording, R06.4.5) |
| 7 to 15 digits, optional leading `+`, spaces and hyphens ignored | `type: "tel"` | "<Label> - use 7 to 15 digits, with + for the country code if you like." |
| Option value in `options` | `type: "select"` | "<Label> - choose one from the list." |
| ISO date, not in the future | `type: "date"` | "<Label> - enter a date like 1990-04-21." |
| `maxLength` | any | "<Label> - use at most N characters." |
| Child age equals search | traveler `type: "child"` | "Child age must match the search. Start again to change the party." |
| Count per room equals search | whole list | form-level: "The guests do not match this booking. Reload the page." |
| Each `room` is an offer `rooms[].idx` | whole list | form-level, same message |

The email check is a fixed, documented pattern (local part 1 to 64 of `[A-Za-z0-9._%+-]`, one `@`, a domain of labels with a dot), not a full RFC parser. Messages never contain the rejected value (R06.9.3).

### Money (`shared/stay-money.ts`)

```ts
export function moneyEquals(a: Money, b: Money): boolean;     // same currency and same integer amount
export function moneyDiff(next: Money, prev: Money): { direction: "up" | "down" | "same"; amount: Money };
```

Formatting is not duplicated: every amount on these pages goes through `formatMoney` from `shared/money.ts`, which the property-and-key-rack spec owns (its lane 0: `formatMoney`, `minorDigits`, `addMoney`, `subtractMoney`; `en-GB`, currency code shown, for example "USD 412" (amended 2026-11-22, whole-number prices): `formatMoney(m)` stays exact, with cents, and is what the payment page calls. The ledger (the stay summary and the price shift notice, through `StayGate` with `expect="ledger"`) calls `formatMoney(m, { whole: true })` and shows whole units; the price shift difference there is the shown new total minus the shown old total, and "less than <one unit>" when both round to the same figure. The payment page and its price shift notice keep exact cents). `moneyDiff` uses `subtractMoney` from the same file when it exists.

### Internal record (`worker/stay/store.ts`)

```ts
interface StayRecord {
  version: 1;
  stayId: string; ownerDigest: string;            // SHA-256 hex of sid (R06.10.14)
  state: StayState; failure: "room_unavailable" | "hold_failed" | null;
  createdAt: number; heldAt: number | null; expiresAt: number; purgeAt: number;   // epoch ms
  propertyId: string; partnerSearchId: string; boundSearchId: string; offerId: string;
  search: StaySearch; offer: Offer; hotelName: string | null; dueAtHotel: string[] | null;
  shoppingId: string | null;                      // never leaves the object
  total: Money; acknowledgedTotal: Money; priceChange: PriceChange | null;
  fields: FieldDef[] | null;
  travelers: Traveler[] | null; contact: Contact | null;
  digests: { travelers?: string; contact?: string; acknowledge?: string };   // SHA-256 of canonical input JSON, for R06.1.5
}
```

Storage is the Durable Object SQLite backend through the synchronous KV API (`ctx.storage.kv`) or `ctx.storage.put/get`, under one key `stay`. One record per object keeps every write atomic. `store.ts` exports a `StayStore` interface (`load(): StayRecord | null`, `save(r)`, `purge()`) with an in-memory implementation for Node tests and a Durable Object implementation. Check the Cloudflare docs MCP for the current SQLite-backed storage API before writing the adapter.

`toView(record): StayView` is a pure function in `store.ts`. It omits `shoppingId`, `ownerDigest`, `partnerSearchId`, `fields` and the digests. It sets `contactEmail` (2026-11-21) from the stored fields and contact: the contact field typed `email` first, else a contact field keyed as email whose value reads as an address; `null` when there is none.

### State machine (`worker/stay/machine.ts`)

```ts
export type StayEvent =
  | { type: "HOLD_PLACED"; total: Money; priceChanged: boolean }   // cart ok
  | { type: "HOLD_FAILED" }
  | { type: "TRAVELERS_ACCEPTED" }
  | { type: "CONTACT_ACCEPTED" }
  | { type: "PREBOOK_CONFIRMED"; total: Money }                     // no error items
  | { type: "PREBOOK_ERROR_ITEMS" }
  | { type: "ACKNOWLEDGE"; total: Money }
  | { type: "EXPIRE" }                                              // alarm, or partner says the cart is gone
  | { type: "BEGIN_PAYMENT" };                                      // phase 2 edge, declared and rejected in phase 1
export interface MachineState { state: StayState; total: Money; acknowledgedTotal: Money; priceChange: PriceChange | null;
  travelersSaved: boolean; contactSaved: boolean; failure: StayView["failure"] }
export type TransitionResult = { ok: true; next: MachineState; path: StayState[] } | { ok: false; code: "invalid_state"; state: StayState };
export function transition(s: MachineState, e: StayEvent, opts: { phase: 1 | 2 } = { phase: 1 }): TransitionResult;
export function allows(state: StayState, op: StayOperation): boolean;      // used by routes before any partner call
export const EDGES: ReadonlyArray<[StayState, StayState]>;                  // the diagram, for P06.1
```

`path` lists every state passed through, so `PREBOOK_CONFIRMED` from `contact_saved` with an equal total yields `["prebooked", "ready_for_payment"]`, and `HOLD_PLACED` with a changed price yields `["held", "price_changed"]`. Every consecutive pair in `[s.state, ...path]` is in `EDGES` (P06.1).

The diagram (brief, unchanged; phase 2 continuation shown as the declared edge):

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

Transition table (anything not listed returns `invalid_state` and leaves the state unchanged):

| From | Event | Guard | To (path) | Effect |
|---|---|---|---|---|
| `created` | `HOLD_PLACED` | `!priceChanged && total == acknowledgedTotal` | `held` | `total = event.total` |
| `created` | `HOLD_PLACED` | otherwise | `held`, `price_changed` | `priceChange = {previous: acknowledgedTotal, current: event.total, resumeTo: "held"}`, `total = event.total` |
| `created` | `HOLD_FAILED` | | `failed` | `failure = "hold_failed"` |
| `held` | `TRAVELERS_ACCEPTED` | | `travelers_saved` | `travelersSaved = true` |
| `travelers_saved`, `contact_saved` | `TRAVELERS_ACCEPTED` | | unchanged | |
| `travelers_saved` | `CONTACT_ACCEPTED` | `travelersSaved` | `contact_saved` | `contactSaved = true` |
| `contact_saved` | `CONTACT_ACCEPTED` | | unchanged | |
| `contact_saved` | `PREBOOK_CONFIRMED` | `travelersSaved && contactSaved && total == acknowledgedTotal` | `prebooked`, `ready_for_payment` | `total = event.total` |
| `contact_saved` | `PREBOOK_CONFIRMED` | totals differ | `price_changed` | `priceChange = {previous: acknowledgedTotal, current: event.total, resumeTo: "ready_for_payment"}`, `total = event.total` |
| `contact_saved` | `PREBOOK_ERROR_ITEMS` | | `failed` | `failure = "room_unavailable"` |
| `price_changed` | `ACKNOWLEDGE` | `event.total == priceChange.current` | `priceChange.resumeTo` | `acknowledgedTotal = event.total`, `priceChange = null` |
| `price_changed` | `ACKNOWLEDGE` | totals differ | invalid (R06.7.4) | |
| `held`, `travelers_saved`, `contact_saved`, `price_changed`, `ready_for_payment` | `EXPIRE` | | `expired` | |
| `ready_for_payment` | `BEGIN_PAYMENT` | `opts.phase == 2` | `paying` | phase 2 only |
| any | any event into a phase 2 state | `opts.phase == 1` | invalid (R06.1.8) | |

Notes:

- `prebooked` is transient in phase 1: it is passed through in one call and never persisted as the resting state. It stays in the type, in `path` and in `EDGES` so phase 2 can rest there if prebook and payment are ever split.
- When `price_changed` resumes to `ready_for_payment`, the prebook already confirmed `priceChange.current`, so `total == acknowledgedTotal` holds on arrival (P06.5). A resume to `held` keeps `travelersSaved` and `contactSaved` false, because a cart price change can only happen from `created`.
- `expired` and `failed` accept no event. `EXPIRE` is idempotent in effect: the service ignores it in `expired` and in `failed` instead of calling the machine.
- Phase 2 adds `paying -> booking -> confirmed | payment_failed | booking_failed -> cancelled` and the events `PAYMENT_*`, `BOOK_*`, `CANCEL` by extending the table under `opts.phase == 2`. The alarm already skips phase 2 states (R06.1.6), which is where the 240 second book call will live.

### Operations (`worker/stay/stay-service.ts`)

```ts
export interface StayDeps {
  store: StayStore; partner: PartnerClient; now: () => number; uuid: () => string;
  digest: (text: string) => Promise<string>; scheduleAlarm: (at: number) => void; log: CallLogger;
}
export function createStayService(deps: StayDeps): {
  create(input: CreateStayCommand): Promise<StayResult>;          // CreateStayCommand = request + partnerSearchId + ownerDigest + stayId
  get(owner: string): StayResult;
  fields(owner: string): Promise<StayResult<FieldDef[]>>;
  saveTravelers(owner: string, body: SaveTravelersRequest): Promise<StayResult>;
  saveContact(owner: string, body: SaveContactRequest): Promise<StayResult>;
  prebook(owner: string): Promise<StayResult>;
  acknowledge(owner: string, body: AcknowledgePriceRequest): Promise<StayResult>;
  alarm(): Promise<void>;
};
export type StayResult<T = StayView> =
  | { ok: true; status: 200 | 201; data: T; fixture: boolean }
  | { ok: false; status: 400 | 404 | 409 | 410 | 429 | 500 | 502 | 504; error: ApiErrorBody["error"]; retryAfter?: number };
```

Every operation except `create` starts the same way: load the record; if none, or `ownerDigest` differs, return 404 `not_found` (R06.1.3, P06.8); if `allows(state, op)` is false, return 409 `invalid_state` with the message "This stay is <state>." and make no partner call (R06.1.4). The message carries only the state name.

| Operation | Allowed in | Idempotent replay (R06.1.5) | Partner call | On success |
|---|---|---|---|---|
| `create` | new object only | none (a new stay each time; the SPA disables "Take this key" while its Promise is pending) | `rooms(partnerSearchId, propertyId)` then `openCart(...)`; property content via cache on a miss | 201 |
| `get` | any | always | none | 200 |
| `fields` | `held`, `travelers_saved`, `contact_saved`, `price_changed` | stored list returned when present | `shoppingOptions("travelers")`, `shoppingOptions("booking-contacts")` | 200 `{fields}` |
| `saveTravelers` | `held`, `travelers_saved`, `contact_saved` | same digest and `travelersSaved` -> view, no call | `setTravelers(travelers)` | 200 |
| `saveContact` | `travelers_saved`, `contact_saved` | same digest and `contactSaved` -> view, no call | `setContact(contact)` | 200 |
| `prebook` | `contact_saved`; `ready_for_payment` returns the view (already succeeded) | `ready_for_payment` -> view, no call | `prebook()` | 200 |
| `acknowledge` | `price_changed`; in the resumed state with the same digest -> view | same digest after success -> view | none | 200 |

Create, step by step (R06.2.x):

1. The route has already validated the body, unbound `searchId` (410 `search_expired` if it does not unbind; since 2026-11-21 the bound id carries a MAC over the search's dates, party and currency, and a create whose `search` does not repeat them also answers 410), and reserved a slot in the session's `StayRegistry` (429 `too_many_stays` if full, R06.2.6). It calls `STAY_SESSION.get(idFromName(stayId)).create(command)` with a fresh `crypto.randomUUID()` stay id.
2. The service refuses if a record already exists (defensive; UUID collision).
3. Re-fetch offers: `partner.rooms(partnerSearchId, propertyId, ctx)` and `normalizeRooms`. A `search_expired` mapping answers 410. The offer with `id == offerId` absent answers 409 `offer_unavailable`; present but `refundable == false` answers 400 `invalid_request` "Only free-cancellation rates can be booked." (R06.2.1, R06.2.2). Since 2026-11-21 an offer whose free-cancellation window has closed answers the same 400, and an offer whose rooms cannot seat the searched party answers 409 `offer_unavailable`, both before any hold. No record is written for these, and the registry slot is released by the route.
4. Read property content through the existing cache helpers (`worker/lib/cache.ts`, same key as `GET /api/properties/:id`) for `hotelName`, and compute `dueAtHotel` with `dueAtHotelLines(property)` from brief 05's `shared/price-breakdown.ts`, so the payment page lists exactly what the room door listed. A failure sets both to `null` and does not stop creation (R06.10.6).
5. Persist the record in `created` with `acknowledgedTotal = total = offer.total`, `expiresAt = now + 30 min` (provisional), `purgeAt = createdAt + 24 h`, then call `partner.openCart(propertyId, {searchId: partnerSearchId, offerId}, {vertical: "hotel", timeout 20 s})`.
6. Cart failure or timeout: apply `HOLD_FAILED` (state `failed`, reason `hold_failed`), persist, and answer with the mapped error (R06.2.7). The registry slot is released only on a definite refusal; when the outcome is unknown (timeout, network, 5xx) a hold may exist at the partner, so the slot stays counted for up to 24 hours (amended 2026-11-21). No retry: `shouldRetry` already never retries a POST.
7. Cart success: store `shoppingId`; compute `expiresAt` from `shopping.expire_at` (R06.10.2); apply `HOLD_PLACED` with `priceChanged = cart.priceChanged || !moneyEquals(cart.total, offer.total)` (R06.2.5); persist; schedule the alarm; answer 201 with the view.

Save travelers (R06.5.1, R06.5.2, R06.5.6): require `fields` stored (else 409 `invalid_state` "Load the guest fields first."); run `validateTravelers` with the stored fields, the stored search and the offer rooms; on any message answer 400 `invalid_request` with `fields` and make no call (R06.5.4); filter each `values` map to the traveler field keys (`fields.ts`, defensive after validation); call `setTravelers`; on success apply `TRAVELERS_ACCEPTED`, store travelers and digest. On a partner 400 or 422 the service maps the rejection (below) and keeps the state (R06.5.5).

Save contact (R06.5.3): same pattern with `validateContact` and `setContact`, event `CONTACT_ACCEPTED`.

Prebook (R06.6.x): call `partner.prebook(ctx)` with 30 s timeout and `X-Vertical: hotel`. Non-empty `errorItems` -> `PREBOOK_ERROR_ITEMS` (`failed`, `room_unavailable`), persist, answer 200 with the view (the state carries the outcome; the SPA shows the lapse page). Otherwise `PREBOOK_CONFIRMED` with `total = prebook.total ?? record.total` (R06.10.10). The prebook total is read only when there are no error items, and a total in another currency is refused as a contract failure (2026-11-21). Timeout or 5xx: no event, answer the mapped error (504 `partner_timeout` or 502 `partner_unavailable`), state stays `contact_saved` (R06.6.5).

Acknowledge (R06.7.3, R06.7.4): `ACKNOWLEDGE` with the posted total; a mismatch answers 409 `invalid_state` "The price has changed again. Reload to see it." and keeps `price_changed`.

Partner 404 after the cart (any of options, travelers, contact, prebook): apply `EXPIRE`, persist, answer 409 `invalid_state` "This stay is expired." (R06.10.3).

Partner 429 on any stay operation: answer 429 `rate_limited` with `retryAfter`, no event, except create step 6 where the stay fails as R06.2.7 says (R06.10.12).

### Serialization and replay

`worker/stay/serial.ts` exports `createSerial()`, a promise-chain lock: each mutating RPC call (`create`, `fields`, `saveTravelers`, `saveContact`, `prebook`, `acknowledge`, `alarm`) runs inside `serial.run(fn)` and starts only after the previous one settled, success or failure (R06.1.5). Durable Object input gates do not hold across an outgoing `fetch`, so the explicit lock is what guarantees one partner call at a time per stay. `get` does not take the lock and reads the last persisted record. The lock lives in memory; if the object is evicted, no call is in flight, so nothing is lost.

Replay uses digests of the canonical JSON of the validated input (keys sorted, values trimmed), computed with `crypto.subtle.digest("SHA-256")`. Only digests are stored for comparison, never a second copy of guest data.

### Expiry, purge and alarms

A Durable Object has one alarm. The service keeps it at `min(expiresAt if the state can expire, purgeAt)` and re-sets it after every persist.

- At `expiresAt`, if the state is one of `held`, `travelers_saved`, `contact_saved`, `price_changed`, `ready_for_payment`, apply `EXPIRE` (R06.1.6). Phase 2 states are skipped by `allows(state, "expire")`.
- At `purgeAt` (created + 24 h), call `store.purge()` (`deleteAll` and `deleteAlarm`), which removes travelers, contact and everything else (R06.1.7). Later calls answer 404.
- The alarm handler is idempotent: it re-reads the record and acts only on deadlines that have passed (`now >= deadline`), so a retried alarm does nothing twice.
- The SPA also runs a client timer to `expiresAt` (R06.8.2), then re-fetches; the server alarm stays the authority.

`expiresAt` from the cart: parse `shopping.expire_at` as an ISO date-time; clamp to `[heldAt + 1 min, heldAt + 24 h]`; fallback `heldAt + 30 min` (R06.10.2). Exposed as an ISO UTC string.

### The registry (`worker/stay/StayRegistry.ts`, `registry-core.ts`)

One `StayRegistry` per session, addressed by a name built from the session digest, never the raw sid (amended 2026-11-21). It stores `{stayId, expiresAt, closed}` entries.

```ts
export interface StayRegistryApi {
  reserve(stayId: string, now: number): { ok: true } | { ok: false; retryAfter: number };  // R06.2.6, R06.10.8
  setExpiry(stayId: string, expiresAt: number): void;
  close(stayId: string): void;                       // failed or expired
}
```

`reserve` counts entries with `!closed && expiresAt > now`; a fresh reservation gets a provisional `expiresAt = now + 10 min` (amended 2026-11-21 from 60 s: far longer than the slowest create, so a hold is never placed after its slot lapsed) so a create that never finishes cannot block the session for long; `setExpiry` then sets the real hold expiry. A failed create with an unknown outcome keeps its slot up to 24 hours (create step 6). When 3 are open it answers `retryAfter = clamp(ceil((min expiresAt - now) / 1000), 1, 3600)`. Calls are serialized by the object. Entries older than 24 h are pruned on each call. The registry holds no guest data.

The route calls `setExpiry` after a 201, `close` after a failed create, and the `StaySession` calls `close` on its registry entry when it enters `expired` or `failed` (it stores the registry name, which is the session digest, not the raw sid).

### Durable Object wrapper (`worker/stay/StaySession.ts`)

```ts
export class StaySession extends DurableObject<Env> implements StaySessionApi {
  // constructor: build store over ctx.storage, partner = defaultClientFactory(env), serial lock, service
  create(cmd: CreateStayCommand): Promise<StayResult>;
  get(owner: string): Promise<StayResult>;
  fields(owner: string): Promise<StayResult<FieldDef[]>>;
  saveTravelers(owner: string, body: SaveTravelersRequest): Promise<StayResult>;
  saveContact(owner: string, body: SaveContactRequest): Promise<StayResult>;
  prebook(owner: string): Promise<StayResult>;
  acknowledge(owner: string, body: AcknowledgePriceRequest): Promise<StayResult>;
  alarm(): Promise<void>;
}
```

RPC methods return plain serializable results; the route turns them into HTTP responses. Owner is the SHA-256 hex digest of the sid, computed by the route.

### Routes (`worker/routes/stays.ts`)

All routes are behind the existing session guard and `RL_GENERAL`, answer `{data}` on success, set `Cache-Control: no-store` on every response (R06.10.11), and use `invalidRequest(c, zodError)` for schema failures. The `:id` param must be a UUID; anything else is 404 `not_found` (no Durable Object is touched).

| Route | Body schema | Calls | Success | Errors |
|---|---|---|---|---|
| `POST /api/stays` | `CreateStayRequest` | unbind searchId, `REGISTRY.reserve`, `STAY.create`, `REGISTRY.setExpiry` or `close` | 201 `StayView` | 400, 409 `offer_unavailable`, 410 `search_expired`, 429 `too_many_stays` or `rate_limited`, 502, 504 |
| `GET /api/stays/:id` | none | `STAY.get` | 200 `StayView` | 404 |
| `GET /api/stays/:id/fields` | none | `STAY.fields` | 200 `{fields}` | 404, 409, 429, 502, 504 |
| `PUT /api/stays/:id/travelers` | `SaveTravelersRequest` | `STAY.saveTravelers` | 200 `StayView` | 400 with `fields`, 404, 409, 429, 502, 504 |
| `PUT /api/stays/:id/contact` | `SaveContactRequest` | `STAY.saveContact` | 200 `StayView` | 400 with `fields`, 404, 409, 429, 502, 504 |
| `POST /api/stays/:id/prebook` | empty object or no body | `STAY.prebook` | 200 `StayView` | 404, 409, 429, 502, 504 |
| `POST /api/stays/:id/acknowledge-price` | `AcknowledgePriceRequest` | `STAY.acknowledge` | 200 `StayView` | 400, 404, 409 |

`worker/index.ts` mounts the group with `app.route("/api/stays", stays)`. `worker/routes/openapi.ts` registers all seven paths with their schemas (the openapi document lists every route in the plan's table). No route outside the plan's table is added.

### PartnerClient shopping methods (`worker/partner/partner-client.ts`, `shopping.ts`)

```ts
openCart(propertyId: string, input: { searchId: string; offerId: string }, ctx: PartnerCallContext): Promise<CartResult>;
shoppingOptions(group: "travelers" | "booking-contacts", ctx: PartnerCallContext): Promise<FieldDef[]>;
setTravelers(travelers: Traveler[], fields: FieldDef[], ctx: PartnerCallContext): Promise<void>;
setContact(contact: Contact, fields: FieldDef[], ctx: PartnerCallContext): Promise<void>;
prebook(ctx: PartnerCallContext): Promise<PrebookResult>;

interface CartResult { shoppingId: string; total: Money | null; previousTotal: Money | null; priceChanged: boolean; expiresAt: string | null }
interface PrebookResult { errorItemCount: number; total: Money | null }
```

| Method | Partner call | Headers | Timeout | Body built by the client |
|---|---|---|---|---|
| `openCart` | `POST /shopping/{property_id}` | `X-Currency`, `X-Vertical: hotel` | `TIMEOUT_LONG_MS` (20 s) | `{vertical: "hotel", searchId, meta: {offer_id}}` |
| `shoppingOptions` | `GET /shopping/options?group=` | `X-Shopping-Id`, `X-Vertical: hotel` | `TIMEOUT_SHORT_MS` (10 s) | none |
| `setTravelers` | `POST /shopping/travelers` | `X-Shopping-Id`, `X-Vertical: hotel` | 10 s | `{renew: true, travelers: [{type, room, age?, ...values filtered to traveler keys}]}` |
| `setContact` | `POST /shopping/contact` | `X-Shopping-Id`, `X-Vertical: hotel` | 10 s | `{contact: {...values filtered to contact keys}}` |
| `prebook` | `POST /shopping/prebook` | `X-Shopping-Id`, `X-Vertical: hotel`, `X-Currency` | `TIMEOUT_PREBOOK_MS` (30 s, new) | none |

Only `GET /shopping/options` is retried, under the existing `shouldRetry` rule (GET, attempt 1, 502/503/504/network). Every POST is sent once.

Schemas in `shopping.ts` are tolerant `z.object`s requiring only fields Night Desk reads: cart `shoppingId` (string), optional `shopping.expire_at`, `shopping.currency_code`, `product.price_info.total_amount`, `old_amount`, `price_changed`; options `result[]` with `key` required and the rest optional; prebook `error_items` (array, default `[]`) and optional `total_amount` (string or number) and `total_currency`. A missing `shoppingId` is a contract failure (502 `partner_contract`). Amounts go through `toMinorUnits` with the cart's `currency_code`, else the stay currency.

Field normalization (`normalizeOptions(result, scope)`, R06.3.2 to R06.3.4, R06.10.5):

1. Drop entries with `enabled === false` or a hotel condition with `enabled === false`.
2. `required = (product_condition.products.hotel.importance ?? importance) === "mandatory"`.
3. Look up `key` in `KNOWN_FIELDS`:

| Key | Label | Type | Extras | Autocomplete |
|---|---|---|---|---|
| `title` | Title | select | only the values the partner lists (read from the first of `options`, `values`, `allowed_values`, `choices`, `enum`); fallback Mr, Ms, Mrs, Dr (Mx removed, amended 2026-11-21) | `honorific-prefix` |
| `first_name`, `given_name` | Given name | text | maxLength 60 | `given-name` |
| `last_name`, `family_name` | Family name | text | maxLength 60 | `family-name` |
| `email` | Email address | email | maxLength 254 | `email` |
| `phone`, `phone_number` | Phone number | tel | maxLength 20 | `tel` |
| `country_code`, `nationality` | Country | select | ISO 3166-1 alpha-2 options from `Intl.DisplayNames` at build time, frozen list | `country` |
| `address` | Street address | text | maxLength 120 | `street-address` |
| `city` | Town or city | text | maxLength 60 | `address-level2` |
| `postcode`, `postal_code` | Postcode | text | maxLength 16 | `postal-code` |
| `birthday`, `date_of_birth` | Date of birth | date | | `bday` |

4. Unknown keys: label from `translation_label` passed through `toPlainText(_, 60)`, else the key with underscores as spaces and the first letter capitalised; type from `data_type` (`string` -> text, `number`/`integer` -> number, `date` -> date, `email` -> email), anything else text (R06.3.4). The key is kept unchanged.
5. Keys `type`, `room`, `age` and `shopping_item_id` are reserved for the traveler envelope and never rendered.
6. (2026-11-21, from the staging check) Keys are matched case-insensitively (staging sends `Nationality`), `data_type: "str"` reads as text, and boolean or empty `importance` values are tolerated. A list with more than 40 fields in a scope, or with a mandatory field that cannot be read, is refused as a contract failure rather than shown incomplete.

### Error mapping

`mapPartnerFailure` gains a `route` value per shopping call and one cart rule; everything else is the existing table (partner-proxy R2.x).

| Partner outcome | Operation | Status and code | Stay effect |
|---|---|---|---|
| rooms 410 or search-context 4xx | create | 410 `search_expired` | none written |
| offer absent in re-fetch | create | 409 `offer_unavailable` | none written |
| offer not refundable | create | 400 `invalid_request` | none written |
| cart 400 with `context.upstream_error == "OfferExpired"` | create | 409 `offer_unavailable` | `failed` (`hold_failed`) |
| cart other failure, timeout, network, 429 | create | mapped (502, 504, 429 with `retryAfter`) | `failed` (`hold_failed`) |
| 404 after cart | fields, travelers, contact, prebook | 409 `invalid_state` "This stay is expired." | `expired` |
| 400 or 422 on travelers or contact | travelers, contact | 400 `invalid_request`, `fields` entry when `context` names a known key, else message "The booking system did not accept these details. Check them and save again." | unchanged |
| timeout | any later call | 504 `partner_timeout` | unchanged |
| 5xx, network | any later call | 502 `partner_unavailable` | unchanged |
| 429 | any later call | 429 `rate_limited`, `retryAfter`, `Retry-After` header | unchanged |
| contract mismatch | any | 502 `partner_contract` (logged with field path only) | unchanged, except create (`failed`) |

Partner `context` is read only for `upstream_error` and for a field key that matches the stored field list; no partner text reaches the browser.

### Logging and privacy (R06.9.3)

- The call logger keeps its shape: route, status, duration, correlation id. Shopping calls log `route` values `cart`, `options`, `travelers`, `contact`, `prebook`.
- The service logs transitions as `{stay: "transition", from, to, correlationId}`. It never logs bodies, values, field maps or the sid.
- Validation messages are built from labels and rules, never from values. Error bodies are checked by P06.13.
- The registry and the stay store the sid only as a digest.

### Fixture mode (R06.10.9)

New files (invented data, `<endpoint>.<case>.json`):

| File | Serves |
|---|---|
| `shopping-cart.held.json` | cart, price unchanged, `expire_at` relative marker resolved by the fixture client to `now + 20 min`, written with microseconds and a numeric offset as staging sends it (amended 2026-11-21 from 30 min) |
| `shopping-cart.price-changed.json` | cart with `price_changed: true`, `old_amount` and a higher `total_amount` |
| `options.travelers.json` | `title`, `first_name`, `last_name` mandatory for hotels; `nationality` optional; one unknown key `loyalty_ref` with `data_type: "riddle"` (exercises R06.3.4) |
| `options.booking-contacts.json` | `title`, `first_name`, `last_name`, `email`, `phone`, `country_code`, `address`, `city`, `postcode` (the staging mandatory set) |
| `shopping-travelers.saved.json`, `shopping-contact.saved.json` | success bodies |
| `shopping-contact.rejected.json` | 422 error object whose `context` names `postcode` |
| `shopping-prebook.confirmed.json` | empty `error_items`, no total |
| `shopping-prebook.price-up.json`, `shopping-prebook.price-down.json` | empty `error_items`, `total_amount` above or below the held total |
| `shopping-prebook.error-items.json` | one error item |
| `search.trials.json`, `rooms.trials.json` | one invented hotel, "The Trial Rooms" (`nd-h-trials`), returned only for the reserved destination `nd-fixture-trials` |

Scenario selection is stateless and deterministic. `rooms.trials.json` holds one ordinary offer and one refundable offer per scenario, with reserved ids `nd-fixture-offer-<scenario>`. The fixture `openCart` encodes the scenario in the shopping id it returns (`nd-fixture-cart.<scenario>`), and every later fixture shopping call reads the scenario back from `ctx.shoppingId`.

| Offer id | Scenario |
|---|---|
| any non-reserved offer (every existing fixture hotel) | happy path |
| `nd-fixture-offer-cart-price` | cart reports a higher price |
| `nd-fixture-offer-prebook-up` | prebook total rises |
| `nd-fixture-offer-prebook-down` | prebook total falls |
| `nd-fixture-offer-slips` | prebook `error_items` |
| `nd-fixture-offer-quiet` | prebook timeout (the fixture throws a `timeout` failure at once, no 30 s wait) |
| `nd-fixture-offer-busy` | prebook 429 with `Retry-After: 8` |
| `nd-fixture-offer-rejected` | contact 422 on `postcode` |
| `nd-fixture-offer-cart-fails` | cart 502 |
| `nd-fixture-offer-gone` | cart 404 on the first later call (cart gone) |

Fixture offer rooms number their `idx` from 1, as staging does (2026-11-21). The trials place is named "The Trial Rooms", so typing "trials" at the search door finds it.

Existing fixture searches and hotels are unchanged, so brief 04 and 05 fixtures and snapshots keep their content; only the new destination returns the trials hotel. Each new fixture passes the same schema as live data (`api-contract.md`).

## Frontend design

### API module (`src/lib/api/stays.ts`)

```ts
export function createStay(input: CreateStayInput): Promise<StayView>;          // POST /api/stays, the brief 05 contract
export function getStay(id: string, signal?: AbortSignal): Promise<StayView>;
export function getStayFields(id: string): Promise<FieldDef[]>;
export function saveTravelers(id: string, travelers: Traveler[]): Promise<StayView>;
export function saveContact(id: string, contact: Contact): Promise<StayView>;
export function prebook(id: string): Promise<StayView>;
export function acknowledgePrice(id: string, total: Money): Promise<StayView>;
```

Each unwraps `{data}` and parses it with the shared schema. Failures throw the existing `ApiClientError`; `err.body.fields` carries the field map and `err.body.retryAfter` the countdown.

### Stay hook and routing (`src/lib/stay/`)

```ts
export type StayRoute = "loading" | "ledger" | "payment" | "price" | "lapse" | "not_found" | "error";
export function routeForState(state: StayState): Exclude<StayRoute, "loading" | "not_found" | "error">;  // R06.3.5
export function useStay(stayId: string, deps?: { now?: () => number }): {
  status: StayRoute; view: StayView | null; error: ApiErrorKind | null;
  refresh(): Promise<void>; apply(view: StayView): void;      // apply = take the view a mutation returned
};
export function heldUntil(expiresAt: string, locale?: string): string;   // "Held until 21:40", local clock, 24-hour
export function msUntil(expiresAt: string, now: number): number;
```

`routeForState`: `held`, `travelers_saved`, `contact_saved` -> `ledger`; `ready_for_payment` -> `payment`; `price_changed` -> `price`; `expired`, `failed` -> `lapse`; `created` and `prebooked` (never resting) -> `ledger`; phase 2 states -> `payment` (phase 2 replaces this; until then the payment route shows such a stay the plain failure page with a fresh read, never a Pay control, 2026-11-21). The hook keeps the view in React state only (R06.4.8), sets a timer to `expiresAt` that flips `status` to `lapse` and calls `refresh`, and treats a 404 as `not_found`.

### StayGate (`src/components/stay/stay-gate.tsx`)

```tsx
<StayGate stayId={id} expect="ledger" | "payment">{(view, apply) => <PageBody .../>}</StayGate>
```

- `loading`: a parchment card with the plain line "Finding your stay" (`role="status"`).
- `not_found`: "No such door on this floor" with "Not found" and a link "Back to the front desk" (`/`).
- `price`: renders the page for the state the stay will resume to (the ledger when `resumeTo` is `held`, the payment page when `ready_for_payment`) with every forward action disabled, plus the Price_Shift_Dialog open.
- `lapse`: the Lapse_Page.
- A route that does not match `expect` navigates with `replace` to the matching path (`/ledger/:id` or `/payment/:id`). This is also how `invalid_state` recovers: the page refreshes the stay and the gate moves it (brief error table).
- `error`: `ApiErrorState` from `src/app/` with the right kind; for `rate_limited` that is "The spirits are restless" with the live countdown and "Try again" enabled at zero (R06.10.12).

### The ledger (not in the mock; designed in its language)

Layout, wide (stage 720 px and up): the dark page (`--nd-ground`) holds a two-column grid, `grid-template-columns: minmax(0, 1fr) minmax(18rem, 22rem)`, gap `--nd-space-6`, padding `--nd-space-5`, max width 72rem centred. Left: the ledger sheet. Right: the `StaySummary`, `position: sticky; top: var(--nd-space-5)` (R06.4.9).

(amended 2026-11-22, ledger and payment layout, the owner's pick option D "Signed in blood"): the layout in this section is superseded for the ledger. The sheet is one contract (heading "Terms of residence" over a heavy ink rule, a sentence of contract from the stay's facts, entries as label-and-value rows on ink rules, a thumbprint to sign at the foot) and the summary column is a 15rem note, `max-inline-size: 58rem` in all. The owner's 2026-11-21 words "keep the theme, clearer boxes" gave way to the 2026-11-22 pick: the brass boxes are gone, the 44px-plus hit area is kept. The behaviour here (the four lines, the validation, the saves, the prebook, the gate) is unchanged. See `.kiro/specs/ui-redesign/design.md`, "The contract sheet".

Layout, narrow: one column. The ledger sheet first. The `StaySummary` becomes a bar fixed to the bottom edge in the mock's `.d-foot` phone pattern: `position: sticky; bottom: 0; z-index: var(--nd-z-raised); background: var(--nd-ground-sunken); box-shadow: var(--nd-shadow-up); border-top: 3px double var(--nd-brass-dim)`. Two typeset lines: "<Hotel>, <12-14 Dec>, <room name>" and "<total>, held until 21:40", plus a "Stay details" disclosure that expands the full summary in place. The sheet gets bottom padding equal to the bar height so nothing hides under it.

Heading: a brass plate in the mock's `.s-plate` form, rendered with `CostumeHeading` (`costume="Sign the ledger"`, `plain="Guest details"`, level 1, focus target on load). Plate: `background: var(--nd-brass-plate)`, `color: var(--nd-ink)`, `font: var(--nd-weight-bold) var(--nd-text-3)/var(--nd-leading-snug) var(--nd-font-display)`, `letter-spacing: var(--nd-tracking-caps)`, uppercase, `box-shadow: var(--nd-shadow-bevel), var(--nd-shadow-2)`, padding `var(--nd-space-2) var(--nd-space-5) var(--nd-space-1) var(--nd-space-5)`, `border-radius: var(--nd-radius-1)`, nail as the mock's radial in `--nd-nail`, rotated `-2.4deg` at Dusk and Witching Hour and `0` at Lights On (presentation flag). The plain subtitle "Guest details" is `--nd-font-ui`, normal case, no tracking.

The sheet: `background: var(--nd-parchment)`, `color: var(--nd-ink)`, `box-shadow: var(--nd-shadow-3)`, `border-radius: var(--nd-radius-1)`, padding `var(--nd-space-6)` (narrow `var(--nd-space-4)`), measure `max-width: var(--nd-measure)`. At Dusk and Witching Hour a 1px left rule in `--nd-blood` 24px from the edge evokes a ledger margin (decoration, `aria-hidden` pseudo-element, absent at Lights On). Ruled lines are the input underlines themselves; no background ruling.

Amended 2026-11-21, owner UAT ("Ensure only minimal fields for the hotel checkout. No billing fields. Title, name, email. No DOB required."). The sheet now holds, in order:

- The intro line "Only the lead guest signs. Write the name as on the passport. The desk keeps these lines only for this booking."
- One `FieldSet` (`LeadBlock`, `lead-block.tsx`), legend "Lead guest" with the plain line "Also the booking contact", and exactly four `LedgerField` lines, all required: Title (Select of the partner's titles), Given name, Family name, Email address (with the R06.4.7 notice). The lines come from `leadLines(fields)` in `shared/stay-rules.ts`: each line writes to the lead traveler and the contact keys the partner lists as enabled (`title`, `first_name` or `given_name`, `last_name` or `family_name` for both; the contact email key for the contact only). A line with no enabled key is not shown. A contact title list that shares no choice with the traveler's is left out; the email line is checked as an address (type `email`, at most 254 characters) whatever data type the partner gave its key, and the contact's own key (`email` and its known spellings) is preferred over another typed email key such as `alternate_email`. The saved fingerprints compare with what the Worker holds, so a saved contact whose names differ from the lead traveler's is resent. Autocomplete tokens are the plain ones (`honorific-prefix`, `given-name`, `family-name`, `email`).
- "Your party" (`PartyList`, `party-list.tsx`): an `h2`, then per room an `h3` "Room N - <room name>" and a list of read-only lines in the mono face ("Lead guest", "Adult 2", "Child 1, age 7"), then the note "The other guests need not write their names." No inputs.
- One action, "Continue to payment" (primary). The "Save guests" and "Save contact" buttons and the "Save the guests first" lock are gone.
- A field is a box ruled in brass on the paper (owner: "keep the theme, clearer boxes"): `border: 1px solid var(--nd-brass-dim)` with a 2px foot, `--nd-radius-1`, a faintly sunken paper well (`color-mix` of `--nd-ink` 5% into `--nd-parchment`, and an inset shadow of `--nd-ink` at 12%), `min-height: calc(var(--nd-target-min) + var(--nd-space-2))`, padding `0 var(--nd-space-3)`. Hover and a valid entry ink the border (`--nd-ink`); invalid is a 2px `--nd-blood` border. Mono entries, the pen stroke and the ink blot are kept.

The original layout below is kept for the record; where it differs, the amendment above wins.

Sections, each a `FieldSet` with a `FieldLegend`:

- Travelers: one `FieldSet` per room, legend "Room N - <room name>" (R06.4.1) in the mock's `.d-k` style: `var(--nd-weight-bold) var(--nd-text-1)/var(--nd-leading-snug) var(--nd-font-display)`, `--nd-tracking-caps`, uppercase, `--nd-ink`, with `border-bottom: 1px solid var(--nd-brass-dim)` and `padding-bottom: var(--nd-space-2)`. Inside, one `TravelerBlock` per adult and child, in search order: subheading "Lead guest" (first adult of room 1), "Adult 2", "Child 1, age 7" in `--nd-font-display` `--nd-weight-semibold` `--nd-text-2`. Child age is a read-only line ("Age 7, as searched"), not an input.
- Fields inside a block are laid in writing order (title, names, birth date, country, contact, address) whatever order the partner sends (2026-11-21).
- Fields inside a block: a grid of `repeat(auto-fit, minmax(14rem, 1fr))`, gap `var(--nd-space-4) var(--nd-space-5)`. Given and family name sit side by side when there is room.
- Contact: `FieldSet` legend "Booking contact" with the plain line "Where the booking provider writes to you". The email field has the R06.4.7 notice as its `FieldDescription`: "Your booking confirmation will be sent to this address by the booking provider". The section is disabled (each control `disabled`, legend note "Save the guests first") until the travelers section is saved.
- Actions, at the foot of the sheet, in the mock's `.s-go` row (`display: flex; flex-wrap: wrap; gap: var(--nd-space-2)`, each Button `flex: 1 1 9rem; min-height: var(--nd-target-min)`): "Save guests" (plain), "Save contact" (plain), and "Continue to payment" (primary, R06.6.6). Each async Button returns its Promise from `onClick` (agent-legible rule).

A field (`LedgerField`, R06.4.2): `Field` > `FieldLabel` + `FieldControl` (Input or Select) + `FieldDescription` + `FieldError`.

- Label: `--nd-font-display`, `--nd-weight-bold`, `--nd-text-1`, `--nd-tracking-caps`, uppercase, `--nd-ink` (the mock's `.s-lab`, recoloured for parchment). Required marker: the word "required" in `--nd-font-ui` normal case after the label, plus `aria-required="true"` on the control; optional fields show nothing.
- Input: the mock's `.s-where` underline on paper. `min-height: var(--nd-target-min)`, padding `0 var(--nd-space-2)`, `border: 0`, `border-bottom: 2px solid var(--nd-brass-dim)`, `border-radius: 0`, `background: transparent`, `color: var(--nd-ink)`, `font: var(--nd-weight-regular) var(--nd-text-3)/1 var(--nd-font-mono)` (ledger entries are mono, steering Typography). `autocomplete` from `FieldDef.autocomplete`. Focus: the base ring (`--nd-ecto` outline with `--nd-shadow-focus` halo).
- Valid after a change: the underline turns `--nd-ink` (2px). At Dusk and Witching Hour a short pen stroke (an inline SVG underline, `aria-hidden`) draws under the value over `--nd-dur-2` with `--nd-ease-out`; at Lights On and under reduced motion it is simply there.
- Invalid: `aria-invalid="true"`, the underline turns `--nd-blood` (2px), and the `FieldError` sits under the control: `--nd-font-ui` `--nd-weight-semibold` `--nd-text-1`, `--nd-ink`, preceded at Dusk and Witching Hour by an ink blot (a small irregular SVG in `--nd-ink`, `aria-hidden`, 0.9em), so the brief's "ink blots on the marked lines" carry the error without colour alone. The message text is the plain message from `shared/stay-rules.ts` (R06.4.5). `FieldError` is linked by `aria-describedby` through the Field wrapper.
- Select: the Select wrapper with the same underline trigger.

Form state (amended 2026-11-21, owner UAT): input keys are `lead.title`, `lead.given`, `lead.family`, `lead.email`; `travelersOf` writes the block to the lead traveler (`leadIndex`, the first adult of the first booked room) and sends every other traveler with no values; `contactOf` writes it under the contact keys; the saved digest per section is of what that section would send, so a change to the email alone resaves only the contact. Worker error keys (`t<lead>.<key>`, `c.<key>`) map back onto the line that writes that key; an envelope key shows its own message on the block; any other key (a detail the ledger does not ask for) shows the fixed "did not accept this booking's details" note; a refusal with no key shows "did not accept these details. Check them and try again." The original text: form state (`ledger-form.ts`, pure reducer): `values` per input key (`t<i>.<key>`, `c.<key>`), `touched`, `errors`, `dirty` per section, `savedDigest` per section. Events: `change`, `blur` (validate that field with `validateValue`), `submitSection` (validate all, return the first invalid input key), `serverErrors(fields)`, `saved(view)`. Values live only in React state (R06.4.8): no storage call, no URL write; the page uses `autocomplete` tokens so the browser's own autofill can help.

Pen gate (`pen-gate.ts`, R06.4.4): `createPenGate(minGapMs = 500)` returns `{ allow(fieldKey, nowMs): boolean }`. It allows when the field has never played and `nowMs - lastPlayed >= 500`. The ledger calls it when a field's validity goes from invalid or empty to valid (on blur, and on change once the field has been touched), then `useSound().play("pen-scratch")`. The engine's own mute, level and 300 ms gap still apply after.

Save flow (amended 2026-11-21, owner UAT): Continue to payment validates the four lines and the party, focuses the first invalid line or the block's note and stops on errors; otherwise it saves the travelers, then the contact, each only when unsaved or changed, then prebooks. The original text: save flow (R06.4.6, R06.5.x): "Save guests" validates the travelers section; on errors, focus the first invalid input (R06.4.5) and stop. Otherwise `saveTravelers` and `apply(view)`. A 400 with `fields` maps keys back onto inputs and focuses the first; a form-level message appears in a `role="alert"` note at the top of the section in the same parchment, `border-left: 3px solid var(--nd-blood)`, padding `var(--nd-space-3)`. "Save contact" is the same for the contact section.

Continue to payment (R06.6.6): one async handler: save travelers if dirty or never saved; save contact if dirty or never saved; `prebook(id)`; then by the returned state: `ready_for_payment` -> navigate to `/payment/:stayId`; `price_changed` -> the gate opens the Price_Shift_Dialog; `failed` -> the lapse page; an error -> `ApiErrorState` inline under the actions ("The line went quiet" with "The price check did not finish" and "Try again" for 504 and 502, R06.6.5; the countdown for 429). While it runs, the Button shows the UI SDK pending state and the plain status line "Checking the price and the room" (`role="status"`).

Accessibility: one `h1` (the plate). Each FieldSet has a legend. Errors are linked to fields. Focus moves to the first invalid input on submit and to the `h1` on load. The sticky summary bar does not trap focus and is a landmark `aside` named "Your stay".

### Stay summary (`src/components/stay/stay-summary.tsx`)

The mock's `.d-sel` panel: `display: grid; gap: var(--nd-space-2); padding: var(--nd-space-3) var(--nd-space-3)`, `background: var(--nd-veil)`, `color: var(--nd-bone)`, `border-left: 2px solid var(--nd-blood)`. Heading `.d-k`: "Your stay" in display caps `--nd-text-1`, `--nd-tracking-caps`, with the small line "Hotel, dates and total". A `dl` in the `.d-facts` pattern: rows `display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px dotted currentColor`, `--nd-text-2` (the mock's 15px has no token; 16px is used), `dd` `white-space: nowrap; font-variant-numeric: tabular-nums lining-nums`. Rows: Hotel, Dates ("12 Dec to 14 Dec, 2 nights"), Room (each room name), Guests. Foot in the `.d-foot` pattern: `border-top: 3px double currentColor; padding-top: var(--nd-space-2)`, "Total" with the total in `--nd-font-display` `--nd-weight-bold` `--nd-text-6`, tabular, and the hold badge.

Hold badge, the mock's `.d-fob.ok` key fob: `padding: var(--nd-space-1) var(--nd-space-2) 1px; border-radius: var(--nd-radius-pill); font: var(--nd-weight-bold) var(--nd-text-1)/var(--nd-leading-snug) var(--nd-font-display); letter-spacing: var(--nd-tracking-label); text-transform: uppercase; background: var(--nd-brass-plate); color: var(--nd-ink)`. Text "Held until 21:40". The mock's flat fob colours `#8a6a2c` and `#fff7e6` have no token; the brass plate and ink are used instead. Under 5 minutes left the badge reads "Held until 21:40, 4 minutes left" (a count the data does contain); no ticking seconds, no colour alarm.

### Price shift (not in the mock; designed in its language)

Dialog (`price-shift-dialog.tsx`, R06.7.1, R06.7.2): the AlertDialog wrapper. Backdrop `--nd-scrim` at `--nd-z-dialog`. Content: a parchment notice in the mock's `.d-notice` form, `background: var(--nd-parchment); color: var(--nd-ink); box-shadow: var(--nd-shadow-4); border-radius: var(--nd-radius-1); padding: var(--nd-space-5); max-width: 28rem`. It arrives with an opacity and `translateY(calc(8px * var(--nd-motion-travel)))` transition over `--nd-dur-2` `--nd-ease-out`, which is opacity only at Lights On (no flash, no shake).

- `AlertDialogTitle`: "The price has shifted", `--nd-font-display` `--nd-weight-bold` `--nd-text-5`, `--nd-leading-tight`.
- `AlertDialogDescription`: "The price changed since you chose this room", `--nd-font-ui` `--nd-text-2`.
- A `dl` in the `.d-bill` pattern: "Was" with the old total, `text-decoration: line-through` (typeset; the word "Was" carries the meaning for screen readers); "Now" with the new total in `--nd-font-display` `--nd-weight-bold` `--nd-text-6`; "Difference" with "Up EUR 24" or "Down EUR 12, a saving" (R06.7.6). All amounts by `formatMoney`.
- Actions in the mock's `.d-bb` row (`display: flex; flex-wrap: wrap; gap: var(--nd-space-2); justify-content: flex-end`): "Accept new price" (primary, returns the `acknowledgePrice` Promise) and "Choose another room" (plain). Exactly these two (R06.7.2). Initial focus on "Accept new price".
- Escape closes the dialog and shows the banner; focus goes to the banner's first action.

Banner (`price-shift-banner.tsx`): a `role="region"` named "Price change", sticky at the top of the page body (`top: 0; z-index: var(--nd-z-raised)`), parchment with `border-left: 3px solid var(--nd-blood)`, the same title as a heading, the old and new totals on one line, and the same two Buttons. While the banner shows, every forward action on the page ("Continue to payment", "Pay the ferryman"; amended 2026-11-21, the save buttons are gone) is `aria-disabled` with the note "Accept the new price or choose another room first" (R06.7.2).

Accept: `acknowledgePrice(id, priceChange.current)` -> `apply(view)` -> the gate routes by the new state (`held` -> ledger, `ready_for_payment` -> payment). A 409 refreshes the stay (a newer price is shown).

Choose another room (R06.7.5): navigate to the hotel page built by `hotelUrl(view)` (see Interfaces), with no API call; the stay is left to expire.

### Payment page (not in the mock; designed in its language)

The page is the bill of passage: the same dark ground and two-column grid as the ledger (left the summary sheet, right the pay column), one column on narrow screens with the pay column last and its Button in a sticky `.d-foot` bar (the page keeps a fixed 256 px scroll clearance for that bar, 2026-11-21). The lamp glow behind the page and the thin red margin line on the sheet (as on the ledger, Dusk and Witching Hour only) are kept; they were briefly cut for a mis-applied CSS budget and restored in the closing merge.

(amended 2026-11-22, ledger and payment layout, the owner's pick option D): the sheet is now the ledger's "Terms of residence" countersigned: the same heading and sentence of contract, the guest's entries (Name, Letters to) in dried blood at Witching Hour and mono ink at Lights On, then the stay, the total, the closet, the curse clause and "Change guest details" in normal type with exact decimals, and at the foot the guest's thumbprint beside "Countersigned by the night desk". The pay column is 15rem. Every behaviour below is unchanged. See `.kiro/specs/ui-redesign/design.md`, "The contract sheet, countersigned".

The route renders the page inside `StayGate` with `expect="payment"` (the interim gate is gone). Only `ready_for_payment`, or a `price_changed` that resumes to it, gets the page; any other state the gate sends here (the phase 2 states) gets the plain failure page with "Try again", never a Pay control.

Heading plate: `CostumeHeading` "Pay the ferryman" with plain "Payment".

Left, the parchment summary sheet (R06.8.1), sections separated by `border-top: 1px solid var(--nd-brass-dim)` with `padding-top: var(--nd-space-4)`:

1. "Your stay": hotel name (`--nd-font-display` `--nd-text-5`), dates and night count ("12 Dec 2026 to 14 Dec 2026, 2 nights"), rooms and guests ("1 room, 2 adults"), and per room "Room 1: <room name>, <board>".
2. "Total": the `.d-tot` row, label "Total charged now" and the total in `--nd-font-display` `--nd-weight-bold` `--nd-text-7`, tabular, `--nd-ink` (the mock's `#ff6a58` on wood has no token and fails on parchment). Under it the average per night as a secondary line.
3. `ClosetBreakdown` from `src/components/closet-breakdown.tsx` (brief 05) with `breakdown = {...breakDown(view.offer, null, view.search.nights), dueAtHotel: view.dueAtHotel ?? [], dueAtHotelEmpty: view.dueAtHotel !== null && view.dueAtHotel.length === 0, dueAtHotelUnavailable: view.dueAtHotel === null}` and its own `open` state, open on arrival and closable by the guest (amended 2026-11-21, owner decision: the full breakdown is on the page); "Skeletons in the closet" with "Taxes and fees". When `dueAtHotel` is `null` the closet reads "Hotel fees could not be loaded. Ask the hotel before you travel." and not "None reported", which would claim data we do not have; `PriceBreakdown.dueAtHotelUnavailable` and that line are owned by the 05 spec (05 Requirement 4.12).
4. `CurseClause` from `src/components/curse-clause.tsx` (brief 05) with `steps = toTimeline(view.offer)` and `headingLevel={2}`.
5. "Guests": "Lead guest: <given name> <family name>" and "Contact email: <email>" (R06.8.1), typeset in `--nd-font-mono` as ledger entries. The email is `view.contactEmail`, resolved on the Worker; the page never guesses which contact value is the address (2026-11-21).
6. "Change guest details" (`change-details.tsx`, R06.8.7): a disclosure styled as the mock's `.d-clo` underlined text button, which opens the line "Guest details are locked once the price has been checked. To change them, start again with this hotel; this hold will lapse on its own." and a plain Button "Start again with this hotel" that navigates to `hotelUrl(view)`.

Right, the pay column, in the `.d-sel` panel style on the dark ground:

- The hold badge (R06.8.2), the same fob as the summary.
- The judge notice area (R06.8.6): `judge-notice.ts` exports `JUDGE_NOTICE: string` (empty in phase 1). When non-empty it renders as a `.d-notice` parchment slip (`--nd-parchment`, `--nd-ink`, `--nd-shadow-3`, padding `var(--nd-space-3)`) above the Button; when empty, nothing is rendered and no space is reserved.
- `PayButton` (R06.8.3, R06.8.4): the `Button` wrapper, `variant="primary"` (the mock's `.d-book`: `--nd-blood` ground, light text, `--nd-radius-1`, `var(--nd-weight-semibold) 1.0625rem/1 var(--nd-font-ui)`; 17px has no token, so `--nd-text-3` is used), full width of the column, `min-height: 48px` via `calc(var(--nd-target-min) + var(--nd-space-1))`. Visible text "Pay the ferryman". `aria-label="Pay the ferryman, pay <formatMoney(total)> and book"` (amended 2026-11-21: WCAG 2.5.3, the accessible name starts with the visible words). `data-agent-confirm="Charges the card and books the room"`. While the provider is unavailable: `aria-disabled="true"` (not `disabled`, so it stays focusable and announced), `opacity: var(--nd-opacity-struck)`, `cursor: default`, `onClick` does nothing, and the note "Card payment opens in the next release" sits under it in `--nd-font-ui` `--nd-text-2` `--nd-bone-dim`, linked with `aria-describedby`.

Payment provider (`payment-provider.ts`, `noop-payment-provider.ts`, R06.8.5):

```ts
export type PaymentStart = { kind: "redirect"; url: string } | { kind: "form"; action: string; method: "GET" | "POST"; fields: Record<string, string> } | { kind: "unavailable" };
export interface PaymentProvider { id: string; isAvailable(): boolean; begin(stay: StayView): Promise<PaymentStart> }
export function getPaymentProvider(): PaymentProvider;       // the one factory; phase 1 returns noopPaymentProvider
export const noopPaymentProvider: PaymentProvider = { id: "noop", isAvailable: () => false, begin: async () => ({ kind: "unavailable" }) };
```

The page reads `getPaymentProvider()` once and never imports a concrete provider. Phase 2 adds a provider file and changes only the factory.

Lapse at the deadline: `useStay` flips to `lapse` at `expiresAt` (R06.8.2).

### Lapse page (`lapse-page.tsx`, not in the mock)

Centred parchment notice on the dark ground (`.d-notice` style, `max-width: 32rem`, padding `var(--nd-space-6)`), heading by `CostumeHeading`:

| State | Costume | Plain | Action |
|---|---|---|---|
| `expired` | "The hold has lapsed" | "Your room is no longer held" | "Search again" -> `hotelUrl(view)` (R06.9.1) |
| `failed`, `room_unavailable` | "This room slipped away" | "The room is no longer available" | "Search again" (R06.9.2) |
| `failed`, `hold_failed` | "This room slipped away" | "The room could not be held" | "Search again" |

No guest details are shown on the lapse page.

### Fright levels on these pages

The pages carry no scenery and no raked marks at any level.

| Element | Lights On | Dusk | Witching Hour |
|---|---|---|---|
| Plate rotation | 0 | -2.4deg | -2.4deg |
| Ledger margin rule, ink blots, pen stroke | absent (errors keep the text and the `--nd-blood` underline) | present | present, identical to Dusk |
| Dialog arrival | opacity, `--nd-dur-1` | opacity and 8px rise, `--nd-dur-2` | as Dusk |
| `pen-scratch` | off (sound is off at Lights On) | on after first gesture | on after first gesture |

Components read `useFrightView().presentation` for the decorative pieces and the duration tokens for motion. Witching Hour changes only the hall's scenery, which these pages do not have.

### Copy

| Place | Text |
|---|---|
| Ledger plate | "Sign the ledger" / "Guest details" |
| Room legend | "Room 1 - Garden Twin" |
| Traveler headings | "Lead guest", "Adult 2", "Child 1, age 7" (amended 2026-11-21: party lines, read-only) |
| Lead block legend (amended 2026-11-21) | "Lead guest" / "Also the booking contact" |
| Party (amended 2026-11-21) | "Your party"; "The other guests need not write their names." |
| Email notice | "Your booking confirmation will be sent to this address by the booking provider" |
| Refusal of an unasked detail (amended 2026-11-21) | "The booking system did not accept this booking's details. Try again, or choose another room.", with the link "Choose another room" to `hotelUrl(view)` |
| Contact legend, Save buttons, saved status | Removed (amended 2026-11-21, owner UAT) |
| Continue | "Continue to payment"; pending "Checking the price and the room" |
| Prebook 502/504 | "The line went quiet. The price check did not finish - try again." |
| Partner rejection | "The booking system did not accept these details. Check them and try again." (amended 2026-11-21: no save buttons) |
| Price shift | "The price has shifted" / "The price changed since you chose this room"; "Accept new price", "Choose another room" |
| Payment plate | "Pay the ferryman" / "Payment" |
| Pay note | "Card payment opens in the next release" |
| Locked details | "Guest details are locked once the price has been checked." |
| Not found | "No such door on this floor" / "Not found"; "Back to the front desk" |
| too_many_stays (shown by brief 05) | "The desk can only hold three rooms for you. Wait until 21:40, when a hold lapses." |

## Error handling

| Condition | What the guest sees in costume | Plain meaning | Recovery |
|---|---|---|---|
| `offer_unavailable` on create | "That key has just been taken" | This room is no longer available | Back on the hotel page, offers reload (brief 05) |
| `search_expired` on create | "The night has moved on" | These prices have expired | "Search again" on the hotel page (brief 05) |
| `too_many_stays` | "The desk can only hold three rooms for you" | Too many held rooms in this session | Wait for a hold to lapse (time shown from `retryAfter`) |
| Field validation (400 with `fields`) | Ink blots on the marked lines | Each message names the fix | Focus first invalid field |
| Partner rejects a value | Form-level note or field error | The booking system did not accept a detail | Correct and save again |
| Prebook timeout or 5xx | "The line went quiet" | The price check did not finish | "Try again"; state unchanged |
| Prebook `error_items` | "This room slipped away" | The room is no longer available | "Search again" for this hotel |
| Price differs | "The price has shifted" dialog | The price changed | Accept new price, or choose another room |
| Hold alarm fired, or partner says the cart is gone | "The hold has lapsed" | Your room is no longer held | "Search again" for this hotel |
| Stay of another session, or unknown id | "No such door on this floor" | Not found | Link to the front desk |
| `invalid_state` | Page reloads to the correct step | The stay was already past this step | Automatic redirect by state |
| `rate_limited` (ours or the partner's) | "The spirits are restless" with a live countdown | Too many requests at once | "Try again" at zero; state unchanged |
| `partner_contract`, `internal` | "Something at the desk went wrong" via `ApiErrorState` | The request failed | "Try again" |

## Correctness properties

Property tests use fast-check, at least 100 runs, the tag comment `// Feature: guest-ledger-and-payment-page, Property N: <title>`, and the ID in the test title. Failing seeds are kept as regression examples. P06.1 to P06.9 are the brief's, unchanged; P06.10 onward are added from `testing.md` and this design.

- **P06.1** (R06.1.2, R06.1.8) For any sequence of events applied to `transition`, every resulting state is a phase 1 state, and every step taken is an edge of the diagram.
- **P06.2** (R06.1.2) For any event sequence, the stay never returns to an earlier main-path state; the only non-forward moves are into `price_changed`, `expired` or `failed`, and out of `price_changed` to its recorded `resumeTo`.
- **P06.3** (R06.5.1 to R06.5.3, R06.6.1) For any event sequence, `prebooked` is reached only if travelers and contact have both been accepted before it.
- **P06.4** (R06.6.2, R06.6.3) For any prebook result, `ready_for_payment` is reached only when `error_items` is empty.
- **P06.5** (R06.6.4, R06.7.3, R06.7.4) For any sequence of price changes and acknowledgements, in `ready_for_payment` the `total` equals `acknowledgedTotal`, which equals the last partner-confirmed total.
- **P06.6** (R06.1.5) For any step repeated with identical input after success, the partner is called once and both responses carry the same view.
- **P06.7** (R06.5.1) For any search occupancy and offer rooms, accepted travelers have a `room` in the offer's `idx` set and per-room adult and child counts equal to the search.
- **P06.8** (R06.1.3) For any pair of distinct session ids, a stay created by one is never readable or writable by the other.
- **P06.9** (R06.4.3, R06.5.4) For any field list and input, client validation and server validation agree on validity.
- **P06.10** (R06.1.4) From any state, an event the table does not allow leaves the machine state unchanged and returns `invalid_state`; at the service level it also makes no partner call.
- **P06.11** (R06.1.2) `expired` and `failed` are terminal: no event moves a stay out of them.
- **P06.12** (R06.3.3, R06.3.4, R06.10.5) For any options payload, `normalizeOptions` keeps every enabled key exactly once and unchanged, marks a field required if and only if the hotel rule says mandatory, and gives every field a non-empty label and a type from the allowed set (unknown types become `text`).
- **P06.13** (R06.5.6, R06.9.3) For any field list and any submitted values, the partner request body contains only keys from the stored list for that scope (plus the traveler envelope keys), and no response body, error message, `fields` message or log entry contains any submitted value of 3 or more characters.
- **P06.14** (R06.4.4) For any sequence of (field, validity, time) changes, the pen gate allows at most one play per field and no two plays less than 500 ms apart, and allows a play whenever a field first becomes valid with no play in the previous 500 ms.
- **P06.15** (R06.3.5) `routeForState` is total over `StayState` and maps exactly as the R06.3.5 table says for every phase 1 state.
- **P06.16** (R06.2.6, R06.10.8) For any sequence of reserve, setExpiry, close and clock advances, the registry never holds more than 3 open stays for one session, and a refusal's `retryAfter` is in 1..3600 and is the time until the earliest open stay lapses.
- **P06.17** (R06.1.6, R06.1.7, R06.10.2) For any creation time, cart `expire_at` (valid, absent, past or far future) and alarm firing times, the stay is `expired` exactly when a firing happens at or after the clamped hold expiry in an expirable state, and after any firing at or after 24 hours no traveler or contact data remains.
- **P06.18** (R06.7.1, R06.7.6) For any two totals in one currency, `moneyDiff` gives the direction and the absolute difference, `previous + signed difference = current`, and the dialog text says "a saving" exactly when the new total is lower.
- **P06.19** (R06.1.5) For any interleaving of concurrent mutating calls on one stay, partner calls never overlap in time and the final record equals the record of some serial order of the same calls.

## Testing strategy

| Layer | Where | What |
|---|---|---|
| Pure, Node | `worker/stay/machine.test.ts` | P06.1 to P06.5, P06.10, P06.11 with a model-based fast-check command run over `StayEvent` sequences; examples for every table row |
| Pure, Node | `worker/stay/stay-service.test.ts` | P06.6, P06.7, P06.8, P06.17, P06.19 with a fake store, fake clock and a recording fake `PartnerClient`; every row of the error mapping table |
| Pure, Node | `worker/stay/registry-core.test.ts` | P06.16 |
| Pure, Node | `worker/partner/shopping.test.ts` | P06.12, schema tolerance, `toMinorUnits` use, `expire_at` parsing |
| Pure, Node | `shared/stay-rules.test.ts` | P06.9 (client rule path and server path run on the same generated inputs), P06.13 message part, boundary examples for each rule |
| Pure, Node | `shared/stay-money.test.ts` | P06.18 |
| Workers runtime | `worker/stay/stay-session.test.ts` | The full flow in fixture mode through the routes and both Durable Objects; each fixture scenario; alarms with the Workers test helpers for running Durable Object alarms; `Cache-Control: no-store`; 404 for another session's cookie |
| Workers runtime | `worker/routes/stays.test.ts` | Schema rejection, UUID param check, too_many_stays with `Retry-After`, OpenAPI document lists the seven paths |
| jsdom | `src/lib/stay/*.test.ts` | P06.15, `heldUntil`, lapse timer with an injected clock |
| jsdom | `src/features/ledger/*.test.tsx` | P06.14, focus to first invalid field, `fields` mapping, no storage writes (spy on `Storage.prototype` and `history`), autocomplete tokens, axe on each state |
| jsdom | `src/components/stay/*.test.tsx` | Dialog two actions, Escape to banner, forward actions disabled, accept path, axe |
| jsdom | `src/features/payment/*.test.tsx` | Every R06.8.1 item present, Pay button attributes, `aria-disabled` and no side effect on press, factory returns the noop provider, empty judge notice renders nothing |
| Playwright | `e2e/stay-flow.spec.ts` | Room door -> ledger -> prebook -> payment page at all three fright levels with axe; keyboard-only run; unhappy paths using the trials hotel: cart price, prebook up and acknowledged, prebook down, error items, rate limited with countdown, lapse by clock |

## Interfaces with other specs

What this spec expects from brief 05 (property and key rack):

| Item | Expectation | If missing when 06 lands |
|---|---|---|
| `createStay` caller | The room door calls `createStay(input)` from `src/lib/api/stays.ts` with `{propertyId, searchId, offerId, search}` exactly as `CreateStayInput` (R05.6.2), returns its Promise from `onClick`, and navigates to `/ledger/:stayId` with `view.stayId` (R05.6.3). 06 owns `src/lib/api/stays.ts`; 05 must not create a second implementation of it. If 05 needs a placeholder first, it imports the name and 06 replaces the body. | 06 lane 0 ships the real function, so 05 can import it directly. |
| Create errors on the room door | 05 shows `offer_unavailable` (R05.6.4), `search_expired`, `rate_limited` (countdown), the generic failure and `too_many_stays` ("The desk can only hold three rooms for you", with the clock time from `retryAfter`): 05 Requirement 6, criteria 4 to 7 and 10. | Agreed in the 05 spec. |
| `ClosetBreakdown`, `CurseClause` | The 05 spec (draft of 2026-11-20) puts them in `src/components/closet-breakdown.tsx` and `src/components/curse-clause.tsx` with props `{breakdown: PriceBreakdown; open; onOpenChange; id?}` and `{steps: TimelineStep[]; headingLevel?}`, and puts `breakDown`, `dueAtHotelLines` and `toTimeline` in `shared/`. 06 uses exactly that. The 05 spec adds `dueAtHotelUnavailable: boolean` to `PriceBreakdown` (05 Requirement 4.12), which 06 sets when `StayView.dueAtHotel` is `null` (property content could not be read at create). These files, `shared/money.ts`, `shared/offer-terms.ts`, `shared/price-breakdown.ts`, `shared/cancellation-timeline.ts` and `shared/partner-time.ts` are owned by 05; 06 only imports them and never lists them in its lanes. | The payment page renders the total and the steps as a plain list without the disclosure, and task 8.3 stays open. |
| Money formatting | 05 owns `shared/money.ts` (`formatMoney`, `minorDigits`, `addMoney`, `subtractMoney`). 06 imports `formatMoney` and adds only `shared/stay-money.ts` (`moneyEquals`, `moneyDiff`). | 06 lane 0 waits for 05's lane 0, or temporarily formats with `Intl.NumberFormat` behind a local function marked `TODO(05)`. |
| Due-at-hotel lines | 06's Worker calls `dueAtHotelLines(property)` from 05's `shared/price-breakdown.ts` at create. | 06 stores `null` (unavailable) until it exists. |
| Hotel page URL | 06 builds the "Search again", "Choose another room" and "Start again with this hotel" links. Decided by the coordinator 2026-11-20: the URL `/hotel/:id` reads is built by 04's `hotelHref(propertyId, state)` in `src/lib/handoff/hotel-nav-state.ts`, and a `searchId` never goes in a URL. `src/lib/stay/hotel-url.ts` (06 lane 0) is `hotelUrl(view) = hotelHref(view.hotel.id, { checkIn, checkOut, rooms, currency })`, a partial state with no location, navigated to with no navigation state. 05 then opens on its Check rates form prefilled with those dates, rooms and currency (05 Requirement 8). | `hotel-url.ts` waits for 04's lane 0. |
| Fixture trials hotel | The room door renders the trials hotel's scenario offers like any other offer. | None needed; it is ordinary fixture data. |

What this spec gives to phase 2: the declared phase 2 states and `BEGIN_PAYMENT` edge, the alarm that skips phase 2 states, `PaymentProvider` and its single factory, the `JUDGE_NOTICE` constant, and the `data-agent-confirm` attribute.

Nothing in this spec edits `src/app/routes.tsx`, `src/sound/`, `src/theme/` or `src/components/` wrappers from the design-system spec.

## Token use and token gaps

Every value above is a token from `src/theme/tokens.css`, or a `calc()` of tokens. Mock values with no token, and what this design uses instead (to be appended to `docs/handoff/token-requests.md` by the implementing task, marked `TODO(token)` where used):

| Mock value | Where | Used instead |
|---|---|---|
| 15px type | summary rows, curse clause | `--nd-text-2` (16px) |
| 17px button type | `.d-book` | `--nd-text-3` (18px) |
| `#ff6a58` (`--hot`) | total, charging step | `--nd-ink` on parchment, `--nd-bone` on dark |
| Fob `#8a6a2c` / `#fff7e6` | hold badge | `--nd-brass-plate` / `--nd-ink` |
| `#ffd27a` stage focus | all controls | the steering focus ring (`--nd-ecto` plus `--nd-shadow-focus`) |
| No warning surface | hold under 5 minutes, price shift | none; text carries the urgency, no new hue |

## Open items

- The hold lifetime, the hotel prebook total and prebook repeat safety (requirements, Open questions). Child field rules, accepted `title` values, 24 hour guest detail retention and the 3 open stays limit without an hourly cap: decided by coordinator 2026-11-20, owner may revise. Child field rules closed (amended 2026-11-21, owner UAT): only the lead guest writes anything; other adults and children are sent with `type`, `room` and `age` only.
- Whether the payment page should show a Lights On variant of the plate and margin rule beyond what is listed here: decided as above unless the owner says otherwise.
- `scripts/contract-live.mjs` is not extended to shopping calls, because a cart call places a real supplier hold. A manual staging check of one cart, options and prebook is a task instead.

## Implementation notes (2026-11-21)

Spec 06 is built and merged on main (lane 0 `412bdfb`, lane A `6b0850c`, lane B `c1adcda`, lane C `0c1f8b5`, hardening `9c4de2d`, closing `ad35880`). What the build changed against the text above, each also edited in place where it applies:

Contracts and backend:

- Stay ids are lowercase UUID v4 only (`STAY_ID_PATTERN`); anything else is 404 with no Durable Object touched.
- The RPC command carries the request's `correlationId`, so transition logs join the call log.
- `SaveTravelersRequest` allows up to 40 travelers (the search limits' rooms x (adults + children)), not 36. `CreateStayRequest.offerId` allows up to 4096 characters (partner offer ids are opaque).
- The registry is named from the session digest. The provisional slot lasts 10 minutes, not 60 seconds, then `setExpiry` sets the real hold expiry. A slot is freed only on a definite refusal; a failed hold whose outcome is unknown keeps its slot for up to 24 hours, because a supplier hold may exist.
- No separate per-hour cap on stays created: `RL_GENERAL` and the 3 open stays limit only.
- The session-bound `searchId` now carries a MAC over the search's dates, party and currency (`worker/lib/search-binding.ts`, new property P06.20). `POST /api/stays` with a `search` that does not repeat them answers 410 `search_expired`. The rooms route accepts a bound search id up to 512 characters (was 128), in the schema and the OpenAPI document.
- Create refuses, before any hold, an offer whose rooms cannot seat the party (409 `offer_unavailable`) or whose free-cancellation window has closed (400 `invalid_request`, as a non-refundable offer).
- The prebook total is read only when there are no error items; a total in another currency is refused. A save whose outcome is unknown (timeout or 5xx) disables replay for that section and blocks prebook until the section is saved again, because the partner gives no ordering guarantee.
- Field lists with more than 40 fields in a scope, or a mandatory field that cannot be read, are refused. Title options are only the values the partner lists, read from the first of `options`, `values`, `allowed_values`, `choices`, `enum` (the portal documents none); the fallback is Mr, Ms, Mrs, Dr (Mx removed).
- `StayView.contactEmail` is resolved on the Worker: the contact field typed `email` first, else a field keyed as email; the schema checks it is one of the saved contact values.
- Property tests: P06.7 generates at most 4 rooms; P06.19 runs on fast-check's scheduler with a 60 s timeout.

Staging check (task 5.12, run once by hand on the hardening branch, 2026-11-21): `expire_at` is present with microseconds and is about 20 minutes after the cart; option entries carry `type`, `data_type: "str"`, boolean or empty `importance` and a capitalised `Nationality`; the contact phone is optional; offer room `idx` starts at 1; the hotel prebook response has no total (R06.10.10 applies); the title list has 5 values. The normalizers handle each of these and the fixtures now mirror them (20 minute expiry, rooms from 1).

Frontend:

- The ledger lays fields in writing order (title, names, birth date, country, contact, address) whatever the partner's order.
- The payment route is the page inside `StayGate` with `expect="payment"`; the interim gate is removed. Phase 2 states show the plain failure page, never a Pay control.
- The payment breakdown (`ClosetBreakdown`) starts open, by owner decision ("full breakdown on the page"), and can be closed.
- The Pay control's accessible name is "Pay the ferryman, pay <total> and book" (coordinator decision on WCAG 2.5.3: costume controls are named by their visible words first, then the plain meaning, which axe's label-content-name-mismatch rule requires). Its note reads "The ferryman takes no fares yet. Card payment opens in the next release. Nothing is charged and nothing is booked."
- The lamp glow behind the payment page and the thin red margin line on its sheet are restored. They had been cut only because the CSS budget was applied to all CSS; `scripts/check-bundle-size.mjs` now holds the 20 KB budget to the initial CSS and guards each lazy CSS chunk separately at the same size.
- The phone bar on the payment page uses a fixed 256 px scroll clearance.
- End-to-end: `e2e/stay-flow.spec.ts` (payment page and the whole flow), `e2e/ledger-scenarios.spec.ts` (every trials scenario on the ledger, axe at each level and size) and the shared helpers in `e2e/stay-support.ts`.
- Token gaps recorded in `docs/handoff/token-requests.md`: 15px row text, 17px button text, `--hot`, fob colours, warning surface, the 3px rule width and the nail size.

Owner UAT amendment (2026-11-21): the ledger was cut to the minimal hotel checkout by owner decision ("Ensure only minimal fields for the hotel checkout. No billing fields. Title, name, email. No DOB required."), with the partner evidence recorded in requirements (Introduction and the R06.3.3, R06.4 and R06.5 reconciliations). No placeholder values are sent. `TravelerBlock` and `ContactBlock` were replaced by `LeadBlock` and `PartyList`; the fields are boxes ruled in brass. No partner call was added, the staging probe was not run, and `GET /shopping/options` is still read once per stay.

## Open for owner

- The partner's real key for the title option list, and the 5 title values staging lists (confirm before go-live).
- 24 hour guest detail retention and 3 open stays per session: coordinator defaults, owner may revise. Child travelers getting the adult field list: replaced by the lead-guest-only ledger (amended 2026-11-21, owner UAT).
- Supplier risk of nameless guests (added 2026-11-21, owner UAT): in the partner's hotel product, the other guests reach the external hotel gateway with `title` and `last_name` null (partner engine hotel product, pax mapping; the private source path is held by the coordinator, not reproduced here per `security.md`). The gateway may refuse that after the partner has debited the balance. The first live staging book must confirm it is accepted; if it is not, the owner decides the fallback.
- A failed hold with an unknown outcome keeps its registry slot for up to 24 hours, so a guest can be held at fewer than 3 new stays after partner timeouts.
- Pay stays inactive until the WowPay or Stripe decision (phase 2).
