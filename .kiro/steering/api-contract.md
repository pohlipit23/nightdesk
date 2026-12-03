---
inclusion: fileMatch
fileMatchPattern: ["worker/**"]
---

# Night Desk - API contract

## Source of truth

The public Altovo developer portal at `https://developers.altovo.io` is the source of truth for the partner API. Re-read it whenever a field, header or status code is in doubt. The summary below and in `docs/handoff/00-plan.md` is a starting point, not a specification. Do not invent partner fields. Never use any private repository as a source.

The base URL comes from the `PARTNER_API_BASE_URL` secret (the staging host listed on the portal). The key comes from the `PARTNER_API_KEY` secret.

## Talking to the partner API

All calls go through `PartnerClient` in `worker/partner/`. Nothing else builds partner URLs or headers.

- Send `Authorization: Bearer <key>` and a `User-Agent` on every call.
- Send `X-Currency` on search and pricing calls. Default `USD`.
- Success bodies are wrapped as `{"data": ...}`. Unwrap in the client.
- Errors are a flat object with `errorId`, `httpStatus`, `message`, `context`, `correlationId`. Parse it and map it (see below).
- Validate every response against a schema. On a schema mismatch, log the correlation id and field path (never the body) and return `partner_contract`.
- Search: repeat the same request while `progress < 1`, or use the stream endpoint. Offers live only for minutes.
- Cart: `POST /shopping/{property_id}` with `{vertical: "hotel", searchId, meta: {offer_id}}` returns `shoppingId`. Send it as `X-Shopping-Id` on every later call. Creating a cart places a supplier hold, so create one only on an explicit guest action.
- Travelers: each traveler needs a `room` matching the offer's `rooms[].idx`.
- Prebook: send `X-Vertical: hotel`. If `error_items` is non-empty, do not continue.
- On `429`, read `Retry-After` and pass it to the browser. Do not retry automatically more than once.
- The book call is phase 2. It is not idempotent and can take up to 240 seconds. Do not call it in phase 1.
- (amended 2026-11-25, payment spec) The book call (`PartnerClient.book`) has a 240 s timeout and is never retried. Only `settle` in `StaySession` calls it, once per stay, after `bookStartedAt` is stored. After that point, and after any timeout, `settle` reads `GET /bookings/{code}` or `GET /shopping/bookings` and never posts `book` again. `accept_tnc: true` is sent only when the guest accepted the terms.

## Routes the Worker exposes (phase 1)

| Route | Partner call |
|---|---|
| `POST /api/session` | none |
| `GET /api/places?q=` | `GET /hotels/places` |
| `POST /api/search` | `POST /hotels/search` |
| `POST /api/search/stream` | `POST /hotels/search/stream` (Server-Sent Events, passed through) |
| `GET /api/properties/:id` | `GET /hotels/properties/{id}` |
| `GET /api/properties/:id/images` | `GET /hotels/properties/{id}/images` |
| `GET /api/search/:searchId/rooms?propertyId=` | `GET /hotels/search/{search_id}/rooms?hotel_id=` |
| `POST /api/stays` | `POST /shopping/{property_id}` |
| `GET /api/stays/:id` | none (Durable Object) |
| `GET /api/stays/:id/fields` | `GET /shopping/options?group=travelers` and `?group=booking-contacts` |
| `PUT /api/stays/:id/travelers` | `POST /shopping/travelers` |
| `PUT /api/stays/:id/contact` | `POST /shopping/contact` |
| `POST /api/stays/:id/prebook` | `POST /shopping/prebook` |
| `POST /api/stays/:id/acknowledge-price` | none (Durable Object) |
| `POST /api/stays/:id/payment` (amended 2026-11-25, payment spec) | none at the call. `settle` later runs `POST /shopping/book`, then `GET /bookings/{code}` or `GET /shopping/bookings` |
| `POST /api/stays/:id/payment/check` (amended 2026-11-25, payment spec) | none. Reads the Stripe Checkout Session through `PaymentGateway`; a paid session moves the stay to `booking` and `settle` runs at once |
| `POST /api/stays/:id/payment/restart` (amended 2026-11-25, payment spec) | none. Returns a failed or cancelled hosted payment to `ready_for_payment` |
| `GET /api/health` | none |
| `GET /api/openapi.json` | none. OpenAPI document for the routes above; needs no session |
| `GET` and `QUERY /.well-known/search` (amended 2026-12-02, destination-pages-seo) | none. Queries the AI Search instance `nightdesk-site` through the `SITE_SEARCH` binding; needs no session |

Rules for these routes:

- Every route except `POST /api/session`, `GET /api/health`, `GET /api/openapi.json` and `/.well-known/search` requires a valid session cookie.
- (amended 2026-12-02, destination-pages-seo) `/.well-known/search` is the agent search over our own destination pages (the interface of Cloudflare's Search for Agents, on our host). It is outside `/api/*` and listed in `run_worker_first`.
  - `q` is read from `?q=` on GET, and on QUERY from a `text/plain` body or a strict JSON body `{"q": "<text>"}` (body at most 4 KB). It is trimmed and must be 1 to 300 characters (`AgentQuerySchema`); anything else is 400 `invalid_request`. Any other method is 405 `invalid_request` with `Allow: GET, QUERY`.
  - It is limited by `RL_AGENT` (20 per 60 s) keyed on a SHA-256 digest of `cf-connecting-ip`, not on a session, because agents have none (owner ruling). Over the limit it is 429 `rate_limited` with `retryAfter` 60.
  - A success is 200 `text/markdown; charset=utf-8` with `Content-Signal: search=yes, ai-input=yes, ai-train=no`: a heading with the normalised query, then for each result its absolute page URL, its score and its text. It is not wrapped in `{"data"}`. GET and QUERY with the same `q` give the same body.
  - The Cache API holds an answer for 1 hour under the normalised query (`agentCacheKey`: lower case, whitespace runs collapsed, trimmed) and the source (`fixture` or `live`). Errors are never cached.
  - In fixture mode it answers from `fixtures/agent-search/` (invented text) and never calls the binding.
  - A binding error, a timeout (10 s) or an answer that does not parse is 503 `partner_unavailable` with "Site search is unavailable. Try again later." No upstream text reaches the body or a log line.
- `GET /api/places` returns destinations only, one row per city (the easygds type list: country, administrative_area_level_3 and _4, plus the portal's city types; airports fold into their city and a country folds into a same-name city; points of interest, stations, neighborhoods and regions are dropped; ordered as easygds orders), at most 8 (amended 2026-11-22, autocomplete dedupe). The partner has no `types` parameter, so `worker/partner/place-filter.ts` filters on the row's `type`.
- Validate the request with a schema from `shared/` before any partner call.
- The browser never sees `shoppingId`, the partner key, supplier identifiers or raw partner error text. It sees a stay id and the shapes in `shared/`.
- Stay routes go through the `StaySession` Durable Object, which decides whether the transition is allowed before the partner call is made.
- (amended 2026-11-25, payment spec) `POST /api/stays/:id/payment` takes exactly `{"acceptTerms": true}` (strict schema, `BeginPaymentRequestSchema` in `shared/schemas/stay.ts`; any other body is 400 `invalid_request`). Pressing Pay is the guest's acceptance of the terms. It has the usual owner check (another session's stay is 404 `not_found`), the session guard and `Cache-Control: no-store`, and it answers with the `StayView`. It is listed in `/api/openapi.json`.
  - With `PAYMENT_PROVIDER` `test-balance`, a stay in `ready_for_payment` moves through `paying` to `booking` in one save and the response carries `state: "booking"`. The Durable Object alarm then runs `settle`. A repeated press on a stay already in `booking` or `confirmed` answers with the stay as it is and never books again.
  - With `none`, the route answers 409 `invalid_state` with "Payment is not open yet. Nothing was charged." Any other state than `ready_for_payment` is 409 `invalid_state`.
  - With `stripe-test`, a stay in `ready_for_payment` gets a Stripe Checkout Session for the acknowledged total, moves to `paying` and the answer is `{"data": StayView, "redirect": {"kind": "redirect", "url": "https://checkout.stripe.com/..."}}`. `redirect` is present only on this path (`StartPaymentResponseSchema`); `test-balance` and a repeated press on a stay in `booking` or `confirmed` carry none. A repeated press on a `paying` stay returns the same open session's address, or reads the session when it is no longer open. A failed session call leaves the stay as it was and answers `partner_unavailable`, `partner_timeout` or `partner_contract` with "Payment could not start. Nothing was charged. Try again." Without a usable gateway (no test key outside fixture mode) the route answers 409 `invalid_state`.
  - The redirect shape and allowlist: `PaymentRedirectSchema` and `isCheckoutUrl` in `shared/schemas/stay.ts`. The `url` must have the exact origin `https://checkout.stripe.com`, no credentials and no port. The service checks the address before it saves `paying`, the route checks it again before the body leaves (a failure is 500 `internal`), and the SPA follows it only when `isCheckoutUrl` holds. The view never carries the address.
  - The hosted page returns the guest to the request's own origin: success `/confirmation/:id?payment=return`, cancel `/payment/:id?payment=cancelled`. The query only says where the guest came from. Nothing in it, and nothing the browser sends, is read as proof of payment.
  - The browser polls `GET /api/stays/:id` while the stay is in `booking`. The route returns before `book` is called.
- (amended 2026-11-25, payment spec) `POST /api/stays/:id/payment/check` and `POST /api/stays/:id/payment/restart` take no input (an empty object or no body; `CheckPaymentRequestSchema` and `RestartPaymentRequestSchema` are strict). Both have the owner check, the session guard, the body limit and `Cache-Control: no-store`, answer with the `StayView`, and answer 409 `invalid_state` for a stay whose `payment.mode` is not `stripe-test`. They are listed in `/api/openapi.json`.
  - `payment/check` on a `paying` stay retrieves the Checkout Session. Paid, with the acknowledged amount and currency and this stay's reference, gives `PAYMENT_CONFIRMED`: the stay moves to `booking` with `settle` due now and `payment.status` `paid`. A session still open is expired first, so it cannot be paid afterwards, and gives `payment_failed`. An expired, cancelled or unpaid session gives `payment_failed` with `payment.status` `failed`. A paid session with a different amount, currency or reference gives `payment_failed`, and the charge is refunded. If the session cannot be read the answer is an error (`partner_unavailable`, `partner_timeout` or `partner_contract`, "The desk could not check the payment yet. Wait a minute, then check again.") and the stay stays in `paying`. A stay already in `booking`, `confirmed`, `booking_failed` or `payment_failed` answers as it is, so a repeated check settles once. Any other state is 409 `invalid_state`.
  - `payment/restart` on a `payment_failed` stay returns it to `ready_for_payment` while the hold is alive, otherwise to `expired`, with `payment.status` `unpaid`. A stay still `paying` is read first, as for a check, so a payment that went through is never discarded. A stay already in `ready_for_payment` answers as it is. While a refund is owed (`refundAt` set) the answer is 409 `invalid_state` with "The desk is still returning the last payment. Wait a minute, then try again." Any other state is 409 `invalid_state`.

## What the SPA receives

Success: `{"data": ...}` with a shape defined in `shared/`.

Failure: HTTP status plus

```json
{"error": {"code": "rate_limited", "message": "Plain sentence for the guest.", "retryAfter": 8, "correlationId": "..."}}
```

The type is `ApiError` in `shared/errors.ts`. The briefs in `docs/handoff/` define the union; this table is the full phase 1 set.

| `code` | When |
|---|---|
| `session_required` | Missing or expired session cookie |
| `session_rejected` | Turnstile verification failed |
| `invalid_request` | Request failed schema validation |
| `not_found` | Unknown route, property or stay, or a stay owned by another session |
| `search_expired` | The search is no longer valid; the guest must search again |
| `offer_unavailable` | The chosen offer is gone or no longer selectable |
| `invalid_state` | The stay is not in a state that allows this action |
| `too_many_stays` | The session has too many open stays |
| `rate_limited` | Our limit or the partner's `429`; includes `retryAfter` in whole seconds |
| `partner_timeout` | Partner API did not answer in time |
| `partner_unavailable` | Partner API failed or is unreachable |
| `partner_contract` | Partner response did not match the expected schema |
| `internal` | Anything else |

A changed price is not an error. It is the stay state `price_changed`, returned in a normal `data` body. An expired hold is the stay state `expired`.

### Payment and booking in the stay (amended 2026-11-25, payment spec)

The phase 2 stay states are `paying`, `booking`, `confirmed`, `payment_failed` and `booking_failed` (`cancelled` stays reserved). They are returned in a normal `data` body, never as an error. The edges are in `worker/stay/machine.ts`; the machine allows them only when `PAYMENT_PROVIDER` is not `none`.

| Stay state | Meaning |
|---|---|
| `paying` | The guest pressed Pay. With `test-balance` it lasts only inside one save, so a client never reads it. With `stripe-test` the stay rests here while the guest pays on the hosted page, until `payment/check` or `payment/restart` reads the session (there is no webhook). |
| `booking` | `settle` is booking with the partner and reading the booking. It lasts until a booking ends, and a timeout or an unclear outcome leaves it here. Poll `GET /api/stays/:id`. |
| `confirmed` | The partner reports the booking as `success`. `booking.code` is the booking reference. Terminal. |
| `payment_failed` | A payment step failed or was cancelled. `RESTART_PAYMENT` returns to `ready_for_payment` while the hold is alive, otherwise to `expired`. Used by `stripe-test` (a cancelled, expired or unpaid session, or a payment that did not match). |
| `booking_failed` | The partner refused, or reported the booking `failed` or `canceled`. Terminal. |

`confirmed`, `booking_failed` and `expired` are terminal. `paying`, `booking`, `confirmed`, `payment_failed` and `booking_failed` are never expired by the hold alarm. `StayView.failure` is `payment_failed` or `booking_failed` in the state of the same name.

`StayView` gains two fields, both always present (`shared/schemas/stay.ts`):

- `payment: {mode, status}`. `mode` is `none`, `test-balance` or `stripe-test`, the provider the stay was created under. `status` is `unpaid`, `pending`, `paid`, `failed` or `refunded`. A stay saved before spec 08 reads as mode `none`.
  - (amended 2026-11-25, payment spec) With `stripe-test`, `status` runs `pending` (session created, guest paying), then `paid` once the session is read as paid, or `failed` when no payment was taken. `paid` also holds while a refund is owed, so a `payment_failed` or `booking_failed` stay with `paid` means the charge is not yet returned. `refunded` means the refund went through. `unpaid` is the status after `payment/restart`.
  - Refunds: a definite `booking_failed` after a charge, and a payment that did not match the acknowledged total, refund the whole charge once, under the idempotency key `nd-refund-<stay>-<charge>`. A refund that fails is never thrown; `refundAt` (not in the view) marks it owed and the alarm tries again each minute under the same key. An unknown outcome (a timeout or an unclear `book`) never refunds: the stay stays in `booking`. With `test-balance` no card is charged and Night Desk issues no refund.
- `booking: {code, status} | null`. `code` is the partner's booking reference (visible ASCII, up to 64 characters), `status` is `processing`, `confirmed` or `failed`. It is null until `book` returns a reference.

The view never carries the shopping id, the owner digest, the partner search id or any provider session or charge value.

A failed `book` is not an HTTP error to the browser, because `settle` runs in the alarm. `mapBookFailure` and `classifyBookFailure` (`worker/partner/errors.ts`) sort it, `mapBookFailure` maps each of the three cases to the existing `partner_unavailable` with its own guest-safe sentence for the log and any caller, and `settle` decides what the stay does:

| Partner outcome | Code | Stay result |
|---|---|---|
| 402 `BFF-PAY-INSUFFICIENT` (nothing debited) | `partner_unavailable`, "The desk could not settle this booking. Nothing was charged. Try again later." | `booking_failed`, no booking code |
| `BookingFailed` from the supplier | `partner_unavailable`, "The hotel did not confirm this booking. Search again for another room." | `booking_failed`, with the booking code when the error carries one |
| 502 that carries a `booking_code` | `partner_unavailable`, "The hotel has not confirmed this booking yet. Wait a minute and do not book again." | Stays in `booking` with that code as `processing`; `settle` reads it |
| Timeout, or any other failure | the partner-proxy table | Stays in `booking`; `settle` reads the cart's booking and never posts `book` again |

None of the messages carries partner text, the balance figures of a 402 or the booking reference. A booking read that ends `failed` or `canceled` gives `booking_failed`; one that ends `success` gives `confirmed`. (amended 2026-11-30, owner: staging bookings are mock bookings) A `stripe-test` stay whose card payment was read as paid also gives `confirmed` on any booking read that is not `failed` or `canceled`, so a booking that stays `processing` still ends on the Deed. A `test-balance` stay still waits for `success`.

## Caching

Use the Cache API. Key on the normalized request plus currency and language. Never key on the session.

| Data | Cache | Notes |
|---|---|---|
| Places autocomplete | 1 hour | Normalize `q` to lower case and trimmed. The key also carries `PLACES_CACHE_VERSION` (raise it when `normalizePlaces` changes its answer for the same text) and `source` (`live` or `fixture`), so an old or live answer is never served to the new code or to tests (amended 2026-11-22, autocomplete dedupe) |
| Property content | 24 hours | Revalidate with the upstream `ETag` and `If-None-Match` |
| Property images page | 24 hours | Keyed on page and page size |
| Search results | Not cached | `SEARCH_CACHE_SECONDS` (default 0) may allow a short cache of completed, identical searches if rate limits require it. Never cache a response with `progress < 1`. |
| Room offers | Never | Prices and availability |
| Carts, fields, travelers, contact, prebook, any stay state | Never | Keyed to one guest |

Responses that contain guest details carry `Cache-Control: no-store`.

## Fixture mode

When `FIXTURE_MODE` is `"true"`, `PartnerClient` is replaced by a fixture client that serves files from `fixtures/partner/`. Routes, schemas and the state machine are unchanged.

- All tests and CI run in fixture mode. CI never calls the live partner API.
- Fixtures contain invented hotels, people and prices only.
- Every `PartnerClient` method has at least one fixture, and each fixture passes the same response schema as live data.
- `GET /api/health` reports which mode is active. It returns `status: "degraded"` plus `problems` (setting names only) when live config is incomplete.
- The `searchId` the browser holds is bound to the session, dates, party and currency. A stay created with different criteria gets 410 `search_expired`.
