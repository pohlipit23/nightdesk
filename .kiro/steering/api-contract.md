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
| `GET /api/health` | none |
| `GET /api/openapi.json` | none. OpenAPI document for the routes above; needs no session |

Rules for these routes:

- Every route except `POST /api/session`, `GET /api/health` and `GET /api/openapi.json` requires a valid session cookie.
- `GET /api/places` returns destinations only, one row per city (the easygds type list: country, administrative_area_level_3 and _4, plus the portal's city types; airports fold into their city and a country folds into a same-name city; points of interest, stations, neighborhoods and regions are dropped; ordered as easygds orders), at most 8 (amended 2026-11-22, autocomplete dedupe). The partner has no `types` parameter, so `worker/partner/place-filter.ts` filters on the row's `type`.
- Validate the request with a schema from `shared/` before any partner call.
- The browser never sees `shoppingId`, the partner key, supplier identifiers or raw partner error text. It sees a stay id and the shapes in `shared/`.
- Stay routes go through the `StaySession` Durable Object, which decides whether the transition is allowed before the partner call is made.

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
