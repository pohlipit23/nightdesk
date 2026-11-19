# 03 - Partner proxy

## Goal

Build the backend-for-frontend layer between the SPA and the Altovo Partner API: a `PartnerClient` that owns the key, headers, envelope and errors; the read routes for places, search, search stream, property content, images and room offers; edge caching that protects the shared rate limit; and a fixture mode so tests and the demo run without the partner. The browser never sees the key or a raw partner response.

## Out of scope

- `POST /api/session` and `GET /api/health` (brief 01).
- Every `/api/stays*` route and the cart, travelers, contact and prebook calls (brief 06). This brief only makes `PartnerClient` able to send the `X-Shopping-Id` and `X-Vertical` headers.
- Booking, payment, cancel (phase 2). No KV content store, ever.

## Requirements

Source of truth for every partner path, field and limit: the public developer portal at `https://developers.altovo.io`. Where this brief says "verify on the developer portal", confirm the shape there and against the live staging API before coding. Never copy from any private source.

### Story 1 - PartnerClient core
As the operator, I want one module to hold the key and speak the partner protocol.

- R03.1.1 THE SYSTEM SHALL send every partner request with `Authorization: Bearer <PARTNER_API_KEY>`, a `User-Agent` of `NightDesk/<version> (+https://nightdesk.09-09-09.com)`, `Accept: application/json` and an `X-Currency` header.
- R03.1.2 THE SYSTEM SHALL take the currency from the route's `currency` input when it is in the `SUPPORTED_CURRENCIES` allowlist, else use `DEFAULT_CURRENCY` (USD).
- R03.1.3 WHEN a partner response is successful THE SYSTEM SHALL unwrap the `{"data": ...}` envelope and return only `data` to the route.
- R03.1.4 THE SYSTEM SHALL apply timeouts of 10 seconds for places, property content and images, 20 seconds for search and rooms, and a 30 second idle timeout between frames on the search stream.
- R03.1.5 IF `PARTNER_API_BASE_URL` is not an `https://` URL THEN THE SYSTEM SHALL refuse to start partner calls and respond 500 with code `internal`.
- R03.1.6 WHEN a GET call fails with 502, 503, 504 or a network error THE SYSTEM SHALL retry it once after 250 ms; it SHALL never retry a POST and never retry a 429.
- R03.1.7 THE SYSTEM SHALL never include the key, the `Authorization` header or a raw partner error body in any response or log line.

### Story 2 - Error mapping
As the SPA, I want one error vocabulary whatever the partner does.

- R03.2.1 WHEN the partner returns its flat error object (`errorId`, `httpStatus`, `message`, `context`, `correlationId`) THE SYSTEM SHALL map it to the `ApiError` envelope using the table in the Design section and pass the partner `correlationId` through.
- R03.2.2 WHEN the partner returns 429 THE SYSTEM SHALL respond 429 with code `rate_limited` and copy `Retry-After` to both the header and `retryAfter`; IF the header is absent THEN it SHALL use 10 seconds.
- R03.2.3 IF a partner call times out THEN THE SYSTEM SHALL respond 504 with code `partner_timeout`.
- R03.2.4 IF the partner rejects the key (401 or 403) THEN THE SYSTEM SHALL respond 502 with code `partner_unavailable`, a generic message, and log the event at error level.
- R03.2.5 THE SYSTEM SHALL write its own guest-safe `message` for each code and SHALL NOT forward partner message text to the browser.

### Story 3 - Schemas and contract
As Kiro, I want the API contract generated from the same schemas that validate requests.

- R03.3.1 THE SYSTEM SHALL define request and response schemas for every route in `shared/` with Zod, and derive the TypeScript types and the SPA client types from them.
- R03.3.2 IF a route input fails validation THEN THE SYSTEM SHALL respond 400 with code `invalid_request` and a message naming the first failing field.
- R03.3.3 THE SYSTEM SHALL parse partner responses with tolerant schemas in `worker/partner/schemas.ts` (unknown fields ignored, only fields Night Desk uses are required).
- R03.3.4 IF a partner response is missing a required field THEN THE SYSTEM SHALL respond 502 with code `partner_contract` and log the failing field path, without the payload.
- R03.3.5 THE SYSTEM SHALL serve `GET /api/openapi.json`, generated from the route schemas, describing every `/api/` route.

### Story 4 - Places
As a guest, I want destination suggestions while I type.

- R03.4.1 WHEN `GET /api/places?q=` is called with `q` of 3 to 80 characters after trimming THE SYSTEM SHALL call `GET /hotels/places` and return `{places: Place[], properties: PlaceProperty[]}`.
- R03.4.2 IF `q` is shorter than 3 or longer than 80 characters THEN THE SYSTEM SHALL respond 400 `invalid_request` without calling the partner.
- R03.4.3 THE SYSTEM SHALL translate each place `type` into the search `locationType` (`place_id`, `city_code`, `airport_code` or `property_id`) on the server (mapping: verify on the developer portal) and drop rows it cannot map.
- R03.4.4 THE SYSTEM SHALL cache successful places responses in the Cache API for 1 hour, keyed on the lowercased query and language (`en-US`).

### Story 5 - Search (single page)
As a guest, I want to search hotels for my dates and party.

- R03.5.1 WHEN `POST /api/search` receives a valid `SearchRequest` THE SYSTEM SHALL call `POST /hotels/search` with `location_id`, `location_type`, `check_in_date`, `check_out_date`, `rooms`, `page`, `per_page`, `sort` and `filter`, and return a `SearchPage`.
- R03.5.2 THE SYSTEM SHALL reject requests where check-in is in the past, check-out is not after check-in, the stay exceeds 30 nights, rooms are not 1 to 4, adults per room are not 1 to 6, children per room exceed 4, a child age is not 0 to 17, or `perPage` exceeds 50.
- R03.5.3 THE SYSTEM SHALL pass `progress` through unchanged so the client can repeat the same request while `progress < 1`.
- R03.5.4 THE SYSTEM SHALL normalize each result to `HotelSummary` and SHALL NOT expose supplier fields.
- R03.5.5 THE SYSTEM SHALL return any `ignored_filters` reported by the partner as `ignoredFilters`.
- R03.5.6 THE SYSTEM SHALL NOT store search responses in the Cache API.

### Story 6 - Search stream
As a guest, I want results to arrive as they are found so the lamps in the hall show real progress.

- R03.6.1 WHEN `POST /api/search/stream` receives a valid `SearchRequest` THE SYSTEM SHALL call `POST /hotels/search/stream` and respond with `Content-Type: text/event-stream` and `Cache-Control: no-store`, without buffering.
- R03.6.2 THE SYSTEM SHALL forward the frame types `meta`, `results`, `done` and `error`, normalizing hotel payloads to `HotelSummary` and including `progress` where the partner provides it (frame payload shapes: verify on the developer portal).
- R03.6.3 WHILE the stream is open and no frame has been sent for 15 seconds THE SYSTEM SHALL send an SSE comment line as a heartbeat.
- R03.6.4 WHEN the browser disconnects THE SYSTEM SHALL abort the upstream partner request.
- R03.6.5 IF the upstream fails before the first frame THEN THE SYSTEM SHALL respond with a normal JSON error (not an event stream) so the client can fall back to `POST /api/search`.
- R03.6.6 IF the upstream fails or idles out after the first frame THEN THE SYSTEM SHALL emit one `error` frame carrying an `ApiError` and close the stream.

### Story 7 - Property content and images
As a guest, I want the hotel page to load fast and to keep working during a short partner outage.

- R03.7.1 WHEN `GET /api/properties/:id` is called THE SYSTEM SHALL return a `PropertyContent` built from `GET /hotels/properties/{id}`.
- R03.7.2 THE SYSTEM SHALL cache property content in the Cache API for 24 hours keyed on property id and language, store the partner `ETag`, and revalidate with `If-None-Match` after expiry.
- R03.7.3 IF revalidation fails with a timeout or 5xx and a cached copy younger than 7 days exists THEN THE SYSTEM SHALL serve the cached copy with header `X-Night-Desk-Stale: 1`.
- R03.7.4 THE SYSTEM SHALL convert every description, policy and fee text to plain text (markup stripped) and cap each at 4000 characters.
- R03.7.5 WHEN `GET /api/properties/:id/images?page=&perPage=` is called (`perPage` 1 to 50) THE SYSTEM SHALL return `{images, hasMore, totalCount}` from `GET /hotels/properties/{id}/images`, cached for 24 hours per page.
- R03.7.6 THE SYSTEM SHALL drop any image whose URLs are not `https://` and cap captions at 200 plain-text characters.
- R03.7.7 IF the partner reports the property as not found THEN THE SYSTEM SHALL respond 404 `not_found`.

### Story 8 - Room offers
As a guest, I want live room offers for one hotel in my search.

- R03.8.1 WHEN `GET /api/search/:searchId/rooms?propertyId=` is called THE SYSTEM SHALL call `GET /hotels/search/{search_id}/rooms?hotel_id=` and return `{offers: Offer[], boardLabels}`.
- R03.8.2 THE SYSTEM SHALL normalize each offer to `Offer`, setting `refundable = !non_refundable`, and keep each room's `idx`.
- R03.8.3 THE SYSTEM SHALL never cache offers and SHALL send `Cache-Control: no-store` on this route.
- R03.8.4 IF the partner reports the search as unknown or expired THEN THE SYSTEM SHALL respond 410 with code `search_expired`.

### Story 9 - Fixture mode
As the entrant, I want tests and an outage fallback that need no partner.

- R03.9.1 WHILE `FIXTURE_MODE` equals `true` THE SYSTEM SHALL serve every partner call from JSON files in `fixtures/partner/`, shaped like real partner envelopes so the same parsing path runs.
- R03.9.2 THE SYSTEM SHALL ship fixtures made only of invented data: at least 3 destinations, 8 hotels, 3 offers per hotel including one non-refundable offer, one destination with zero results, one stream script of at least 4 frames, and error fixtures for 429 and 500.
- R03.9.3 WHILE in fixture mode THE SYSTEM SHALL add the response header `X-Night-Desk-Fixture: 1` and emit stream frames 400 ms apart.
- R03.9.4 THE SYSTEM SHALL select error fixtures only through a reserved destination id, so normal fixture browsing never errors.

### Story 10 - Contract tests and logging
As the entrant, I want drift between fixtures, schemas and the live API to be visible.

- R03.10.1 WHEN `npm test` runs THE SYSTEM SHALL parse every fixture with the partner schemas and compare the normalized output with a stored snapshot.
- R03.10.2 WHEN `npm run contract:live` is run by hand with a key THE SYSTEM SHALL call places, search and rooms on staging, report every schema mismatch by field path, and write no response data to disk.
- R03.10.3 THE SYSTEM SHALL log one structured line per partner call with route name, status, duration in ms and correlation id, and nothing from request or response bodies.

## Design

### Files

```
worker/partner/PartnerClient.ts, schemas.ts, normalize.ts, errors.ts, fixtures.ts
worker/routes/places.ts, search.ts, searchStream.ts, properties.ts, rooms.ts, openapi.ts
worker/lib/cache.ts            (Cache API helpers: get, put with TTL, ETag revalidation, stale-if-error)
shared/schemas/search.ts, property.ts, offer.ts, place.ts
fixtures/partner/**.json
scripts/contract-live.mjs
```

### Data shapes

```ts
export interface Place { id: string; name: string; locationType: "place_id" | "city_code" | "airport_code" | "property_id" }
export interface PlaceProperty { id: string; name: string }
export interface RoomOccupancy { adults: number; children: number[] }        // children = ages
export interface SearchRequest {
  location: { id: string; type: Place["locationType"] };
  checkIn: string; checkOut: string;                                         // ISO dates
  rooms: RoomOccupancy[]; page?: number; perPage?: number; currency?: string;
  sort?: "recommended" | "price_asc" | "price_desc" | "stars_desc" | "rating_desc";
  filter?: { priceMax?: number; stars?: number[]; name?: string };
}
export interface Money { amount: number; currency: string }                  // amount in minor units
export interface HotelSummary {
  id: string; name: string; stars: number | null; address: string | null;
  coordinates: { lat: number; lon: number } | null;                          // partner sends [lon, lat]
  thumbnail: { sm?: string; md?: string; lg?: string } | null;
  guestRating: { overall: number; count: number } | null;
  nights: number; total: Money; tax: Money | null; freeCancellationDeadline: string | null;
}
export interface SearchPage {
  searchId: string; progress: number; results: HotelSummary[];
  totalCount: number; page: number; perPage: number; hasMore: boolean; ignoredFilters: string[];
}
export interface OfferRoom { idx: number; name: string; boardBasis: string | null; boardCode: string | null;
  beds: string[]; occupancy: number | null; areaSqm: number | null; amenities: string[]; images: string[]; propertyRoomId: string | null }
export interface CancellationStep { from: string; to: string; fee: Money }
export interface Offer {
  id: string; total: Money; tax: Money | null; refundable: boolean; freeCancellation: boolean;
  freeCancellationDeadline: string | null; cancellations: CancellationStep[]; valueAdds: string[]; rooms: OfferRoom[];
}
export interface PropertyContent {
  id: string; name: string; stars: number | null; type: string | null; address: string | null;
  coordinates: { lat: number; lon: number } | null; checkIn: string | null; checkOut: string | null;
  descriptions: Record<string, string>; amenities: string[]; fees: string[]; onsitePayments: string[];
  policies: string[]; guestRating: { overall: number; count: number } | null;
}
```

Partner field names behind these shapes (`price_info.total_amount`, `price_info.tax_amount`, `free_cancellation_deadline`, `cancellations[{from_date, to_date, amount}]`, `rooms[].idx`, `board_basis`, `fees`, `onsite_payments`, `location.point.coordinates`, `avatar{sm,md,lg}`, `ratings.guest{overall,count}`): verify exact nesting, units and nullability on the developer portal. Convert money to integer minor units at the boundary.

### Search stream

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Worker
  participant P as Partner API
  B->>W: POST /api/search/stream (SearchRequest)
  W->>W: validate, session, RL_SEARCH
  W->>P: POST /hotels/search/stream
  P-->>W: meta
  W-->>B: event meta {searchId}
  loop until done
    P-->>W: results (progress)
    W-->>B: event results {progress, hotels: HotelSummary[]}
  end
  P-->>W: done
  W-->>B: event done {totalCount}
  Note over W,B: heartbeat comment every 15 s of silence
  B--xW: disconnect aborts upstream
```

### Error handling

| Partner condition | Our status and code | What the guest sees in costume | Plain meaning | Recovery |
|---|---|---|---|---|
| 400 validation | 400 `invalid_request` | "The desk cannot read that" | A search detail is not valid | Fix the field and retry |
| 404 | 404 `not_found` | "No such door on this floor" | Hotel or page not found | Link back to results |
| Search unknown or expired | 410 `search_expired` | "The night has moved on" | Prices have expired | "Search again" re-runs the search |
| 429 | 429 `rate_limited` | "The spirits are restless" with countdown | Too many requests | Retry enabled after `retryAfter` |
| 401 or 403 | 502 `partner_unavailable` | "The switchboard is silent" | Booking system is not reachable | "Try again" |
| 5xx or network | 502 `partner_unavailable` | "The switchboard is silent" | Booking system is not reachable | "Try again"; content may be served stale |
| Timeout | 504 `partner_timeout` | "The line went quiet" | The request took too long | "Try again" |
| Unexpected shape | 502 `partner_contract` | "The ledger page is smudged" | We could not read the reply | "Try again"; logged for the entrant |

## Non-functional

- Worker overhead (excluding partner time) under 20 ms CPU per request; stream frames forwarded within 50 ms of arrival.
- Property and image routes served from cache respond in under 100 ms at the edge.
- Partner limits are shared by all visitors on one key: caching of places, content and images is mandatory, and no route fans out more than 2 partner calls per request.
- No guest data exists in this brief's routes; logs carry no bodies.

## Correctness properties

- P03.1 (R03.1.3, R03.3.3) For any valid partner envelope generated from the partner schemas, normalization succeeds and the output parses with the route response schema.
- P03.2 (R03.2.1 to R03.2.5) For any partner error object and status, the mapped response has a code from the `ApiError` union, a status from the table, and a message that contains no substring of the partner message.
- P03.3 (R03.5.2) For any `SearchRequest`, validation accepts it if and only if all date, night, room, adult, child and page rules hold.
- P03.4 (R03.5.4, R03.8.2) For any offer or result, money amounts are integers in minor units, `refundable` equals the negation of the partner non-refundable flag, and room `idx` values are preserved in order.
- P03.5 (R03.7.4, R03.7.6) For any input text, sanitized output contains no `<` followed by a tag name and is no longer than its cap.
- P03.6 (R03.7.2, R03.7.3) For any sequence of fetches with arbitrary partner outcomes and clock advances, the cache never serves content older than 7 days and never serves stale content when the partner answered successfully.
- P03.7 (R03.4.4, R03.5.6, R03.8.3) For any request sequence, only places, property content and images responses are ever written to the cache.

## Dependencies

- Brief 01 (session, rate limit bindings, error envelope, test stack).
- Consumed by briefs 04, 05 and 06.

## Decisions already made (do not change)

- Altovo Partner API, staging host, one dedicated key, server to server only. The key lives in a Worker secret.
- Hotel content comes live from the partner API. No KV content store. Edge cache only (Cache API with ETag revalidation).
- Search uses the stream endpoint, or repeats the same request while `progress < 1`. Offers live only for minutes and are never cached.
- Always send a `User-Agent`. Prices follow `X-Currency`, default USD.
- The partner API client is written only from the public developer portal. Fixtures contain invented data only.

## Open questions

- Staging key with a raised rate limit, and destinations that reliably return refundable hotels (plan section 9).
- Supported currency list for `SUPPORTED_CURRENCIES`, exact stream frame payloads, and the place type mapping: verify on the developer portal.
- The Zod plus generated OpenAPI choice (R03.3.1, R03.3.5) was made in this brief; confirm the Hono integration package against current docs before adopting it.
