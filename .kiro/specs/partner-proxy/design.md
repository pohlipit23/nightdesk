# Design Document

## Overview

The partner proxy is the backend-for-frontend layer between the Night Desk SPA and the Altovo Partner API. It is built from three parts:

1. `PartnerClient` in `worker/partner/`. It is the only code that knows partner paths, headers, envelopes and error shapes. In fixture mode a fixture client with the same interface replaces it.
2. Hono routes in `worker/routes/` for places, search, search stream, property content, property images and room offers, plus `GET /api/openapi.json`. Routes validate input with Zod schemas from `shared/`, call `PartnerClient` methods, and return normalized shapes.
3. Pure modules that carry the logic worth testing: error mapping, normalization, text sanitizing, cache keys, cache freshness decisions, stream progress clamping, and search request validation.

The browser never receives the partner key, a raw partner body, supplier fields, or partner error text.

### Key design decisions

| Decision | Rationale |
|---|---|
| One `PartnerClient` interface with a live and a fixture implementation, chosen once per request from `FIXTURE_MODE` | Routes, schemas and normalization run unchanged in tests (R11.1). The same parsing path runs on fixtures. |
| Zod schemas in `shared/` are the single source for request types, response types, SPA client types and OpenAPI | Zero hand-written duplicate types (R3.1, R3.2). Partner response schemas stay in `worker/partner/schemas.ts` because `shared/` must not describe partner shapes. |
| Cache logic split into a pure decision function plus a thin Cache API adapter | Freshness, ETag revalidation and stale-if-error can be property tested with an injected clock (P03.6). |
| Cache entries live in the Cache API for 7 days; freshness (24 h) is decided by our own `fetchedAt` stamp, not by HTTP `max-age` | The stale-if-error window (7 days) must outlive the freshness window. A plain 24 h `max-age` would let the platform drop the entry before we can serve it stale. |
| Error mapping is one pure function `mapPartnerFailure` | The only place that produces an `ApiError`, so P03.2 can check every input class. Guest-safe messages are a fixed table keyed by code. |
| The stream proxy is a transform over the upstream byte stream, with an injected clock and timer source | Heartbeat, idle timeout and the 400 ms fixture cadence become testable without real waiting (R6, R11.7). |
| Search progress is clamped to a running maximum in the stream transform | Guarantees the VACANCY sign's lit-letter count is monotonic even if the partner reports a lower value (R6.12). |
| Files use kebab-case names (`partner-client.ts`, `search-stream.ts`) | The workspace `structure` rule requires kebab-case. The brief lists `PartnerClient.ts` and `searchStream.ts`; the steering rule wins. The class and symbol names stay `PartnerClient` and so on. |
| OpenAPI is generated from the Zod route schemas with a Hono-compatible generator | R3.6 and R3.10. The package is chosen at implementation time after checking current docs (brief open question). The design depends only on the generator being deterministic. |

### Research findings

- The Cache API in Workers stores `Response` objects keyed by `Request`, honors `Cache-Control` on `put`, and is local to the data center. It is a best-effort cache, so every read path must work on a miss (R10.9). Source: Cloudflare Workers Cache API documentation, `developers.cloudflare.com/workers/runtime-apis/cache/`.
- Streaming a `Response` built from a `ReadableStream` is supported, and cancelling the downstream reader propagates cancellation, which is how browser disconnect aborts the upstream (R6.8). The Worker must hold an `AbortController` for the upstream `fetch`.
- Partner paths, fields, the place type mapping and the stream frame payloads must be confirmed on `https://developers.altovo.io`. This design fixes the internal interfaces and treats those items as the contents of `schemas.ts` and `place-type-map.ts`, not as design decisions.
- The Cloudflare docs MCP and the portal are to be consulted when implementing the OpenAPI package and the vitest Workers pool config. Nothing in this design depends on a specific package version.

## Architecture

```mermaid
flowchart LR
  SPA["SPA (src/lib/api)"] -->|"/api/*"| Hono["Hono app (worker/index.ts)"]
  Hono --> Guard["Session guard + rate limit (brief 01)"]
  Guard --> Routes["Routes (worker/routes/*)"]
  Routes --> Validate["Zod request schemas (shared/schemas)"]
  Routes --> Cache["Cache layer (worker/lib/cache.ts)"]
  Routes --> PC{"PartnerClient"}
  Cache --> CacheAPI[("Cache API")]
  PC -->|"FIXTURE_MODE != true"| Live["Live client"]
  PC -->|"FIXTURE_MODE = true"| Fx["Fixture client"]
  Live --> Partner["Altovo Partner API"]
  Fx --> Files["fixtures/partner/*.json"]
  Live --> Parse["Partner schemas + normalize"]
  Fx --> Parse
  Parse --> Err["Error mapper"]
  Routes --> Out["Normalized shapes + ApiError"]
```

### Request lifecycle for a cached read (property content)

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as Route
  participant C as Cache layer
  participant P as PartnerClient
  B->>R: GET /api/properties/:id
  R->>C: lookup(key)
  alt entry age under 24 h
    C-->>R: fresh content
  else entry older than 24 h, under 7 days
    C->>P: GET property with If-None-Match
    alt 304
      P-->>C: not modified
      C-->>R: content, refreshed fetchedAt
    else 200
      P-->>C: new content and ETag
      C-->>R: new content
    else timeout or 5xx
      C-->>R: stale copy, X-Night-Desk-Stale 1
    end
  else miss or older than 7 days
    C->>P: GET property
    P-->>C: content or error
    C-->>R: content or ApiError
  end
  R-->>B: data
```

### Search stream

The sequence follows the brief: validate, session, `RL_SEARCH`, upstream `POST /hotels/search/stream`, frames `meta`, `results`*, `done`, heartbeat comment after 15 s of silence, browser disconnect aborts upstream.

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Worker
  participant P as Partner API
  B->>W: POST /api/search/stream (SearchRequest)
  W->>W: validate, session, RL_SEARCH
  W->>P: POST /hotels/search/stream
  alt upstream fails before first frame
    W-->>B: JSON ApiError (client falls back to POST /api/search)
  else
    P-->>W: meta
    W-->>B: event meta {searchId}
    loop until done
      P-->>W: results (progress)
      W-->>B: event results {progress, hotels}
    end
    P-->>W: done
    W-->>B: event done {totalCount}
    Note over W,B: heartbeat comment every 15 s without a frame
    B--xW: disconnect aborts upstream
  end
```

Upstream failure after the first frame produces exactly one `error` frame with an `ApiError`, then the stream closes (R6.10).

## Components and Interfaces

### File layout

```
shared/schemas/place.ts, search.ts, property.ts, offer.ts, errors-body.ts
shared/errors.ts                      ApiError type and code union (brief 01 owns the union; this feature uses it)
shared/search-request-rules.ts        Pure search request refinements shared with the SPA
worker/partner/partner-client.ts      Interface, live client, shared request plumbing
worker/partner/schemas.ts             Tolerant partner response schemas
worker/partner/normalize.ts           Partner shape to shared shape, money to minor units
worker/partner/errors.ts              mapPartnerFailure, guest-safe message table
worker/partner/sanitize.ts            Plain-text conversion and caps
worker/partner/place-type-map.ts      Partner place type to locationType
worker/partner/fixtures.ts            Fixture client
worker/partner/stream.ts              SSE frame parser, frame forwarder, heartbeat, idle timeout
worker/lib/cache.ts                   Cache keys, freshness decision, Cache API adapter
worker/lib/call-logger.ts             One structured line per partner call
worker/routes/places.ts, search.ts, search-stream.ts, properties.ts, rooms.ts, openapi.ts
fixtures/partner/<endpoint>.<case>.json
scripts/contract-live.mjs
```

Tests are colocated next to each module (`errors.test.ts`, `cache.test.ts`, and so on). Property tests sit in a `describe("properties")` block in the same file.

Boundaries: `worker/` imports from `shared/` only. Routes never build partner URLs. `src/lib/api/` derives its client types from `shared/schemas`.

### PartnerClient interface

```ts
export interface PartnerCallContext {
  currency?: string;
  language: "en-US";
  shoppingId?: string;      // X-Shopping-Id, brief 06 use
  vertical?: "hotel";       // X-Vertical, brief 06 use
  signal?: AbortSignal;
  correlationHint?: string;
}

export interface PartnerClient {
  places(q: string, ctx: PartnerCallContext): Promise<PartnerPlaces>;
  search(req: PartnerSearchBody, ctx: PartnerCallContext): Promise<PartnerSearchPage>;
  searchStream(req: PartnerSearchBody, ctx: PartnerCallContext): Promise<PartnerStream>;
  property(id: string, ctx: PartnerCallContext, etag?: string): Promise<PartnerPropertyResult>;
  images(id: string, page: number, perPage: number, ctx: PartnerCallContext): Promise<PartnerImages>;
  rooms(searchId: string, propertyId: string, ctx: PartnerCallContext): Promise<PartnerRooms>;
}
```

Every method returns parsed partner types (already unwrapped and schema-checked) or throws `PartnerFailure`. `PartnerFailure` is a discriminated union: `{kind: "http", status, retryAfterHeader, partnerError?: PartnerErrorObject}`, `{kind: "timeout"}`, `{kind: "network"}`, `{kind: "contract", fieldPath}`, `{kind: "config"}`. Only `mapPartnerFailure` turns it into an `ApiError`. The failure object carries partner text internally and is never serialized.

Live client behavior:

| Concern | Behavior | Requirement |
|---|---|---|
| Headers | `Authorization: Bearer <key>`, `User-Agent: NightDesk/<version> (+https://nightdesk.09-09-09.com)`, `Accept: application/json`, `X-Currency`; `X-Shopping-Id` and `X-Vertical` when supplied | R1.1, R1.13 |
| Currency | `resolveCurrency(input)` returns the input if in `SUPPORTED_CURRENCIES`, else `DEFAULT_CURRENCY`. Never rejects. | R1.2, R1.3 |
| Envelope | Parse JSON, require an object with a `data` key, return `data` | R1.4, R1.5 |
| Timeouts | 10 s places, property, images. 20 s search, rooms. Implemented with `AbortController` and an injected timer. | R1.6 to R1.8 |
| Stream idle | 30 s without an upstream frame ends the stream with a timeout failure | R1.9 |
| Config guard | `PARTNER_API_BASE_URL` must start with `https://`, checked before any call; failure maps to 500 `internal` | R1.10 |
| Retry | GET only, on 502, 503, 504 or network error, once after 250 ms (injected sleep). Never POST, never 429. | R1.11, R1.12 |
| Call budget | A route issues at most 2 partner calls including a retry. Property revalidation with retry is the worst case, so revalidation does not add a second route-level call. | R10.4 |
| Logging | `callLogger.record({route, status, durationMs, correlationId})` in a `finally` block, once per logical call | R12.10, R12.11 |

The currency constants live in `shared/currency.ts`:

```ts
export const DEFAULT_CURRENCY = "USD";
export const SUPPORTED_CURRENCIES = ["USD", /* list confirmed on the developer portal */] as const;
```

### Fixture client

`createFixtureClient(loader, clock, sleep)` implements `PartnerClient`. `loader(name)` reads a bundled JSON map keyed by file name (imported at build time, so it works in the Workers runtime without file I/O). Behavior:

- File names follow `<endpoint>.<case>.json` in lowercase kebab-case (R11.5). Examples: `places.default.json`, `search.complete.json`, `search.empty.json`, `search-stream.script.json`, `rooms.refundable.json`, `property.default.json`, `images.page-1.json`, `error.rate-limited.json`, `error.upstream-failure.json`.
- Fixtures are partner envelopes, so they pass through the same `schemas.ts` parsing and `normalize.ts` as live data (R11.1).
- Reserved destination ids, defined once in `fixtures.ts` as `RESERVED_DESTINATIONS = { rateLimited: "nd-fixture-429", upstreamFailure: "nd-fixture-500" }`, select the error fixtures. The fixture client throws the same `PartnerFailure` the live client would produce from that status, so the mapped code is identical (R11.8). Any other id serves a non-error fixture (R11.9).
- A missing fixture throws `PartnerFailure {kind: "fixture_missing", name}`. `mapPartnerFailure` maps it to 500 `internal`. It never falls back to a live call (R11.11).
- Stream scripts are replayed with the injected `sleep(400)` between frames (R11.7).
- Fixture dates are written as of the anchor day 2026-11-20 (`FIXTURE_ANCHOR_MS`): check-in 20 days on, free cancellation until 18 days 18 hours on, fees after that. On every read the fixture client moves each ISO date string by the whole UTC days from the anchor to the day its injected clock reads, keeping the time, fraction and zone as written. Fixture mode therefore keeps its meaning on any run day (a free window still open, fees still ahead), and a unit test on a clock at the anchor day sees the files exactly as written. Cart expiry is written as a duration (`+PT20M`) and resolved on the same clock.
- Routes add `X-Night-Desk-Fixture: 1` when the client reports `isFixture` (R11.6).
- Fixture content is invented: at least 3 destinations with results, 1 with zero results, 8 hotels, 3 offers per hotel with at least one non-refundable, a stream script of at least 4 frames, and the two error fixtures (R11.2 to R11.4).

### Error mapper

```ts
export function mapPartnerFailure(f: PartnerFailure, genId: () => string): ApiErrorResponse;
// ApiErrorResponse = { status: number; body: { error: ApiError }; headers?: { "Retry-After": string } }
```

Mapping table (R2, brief error table):

| Failure | Status | Code |
|---|---|---|
| http 400 | 400 | `invalid_request` |
| http 404 | 404 | `not_found` |
| search unknown or expired (route-specific partner signal) | 410 | `search_expired` |
| http 429 | 429 | `rate_limited`, `retryAfter` from header if integer 1 to 3600, else 10 |
| http 401, 403 | 502 | `partner_unavailable`, plus one error-level log of route, partner status, correlation id |
| http 5xx, network | 502 | `partner_unavailable` |
| timeout | 504 | `partner_timeout` |
| contract | 502 | `partner_contract` |
| config, fixture_missing | 500 | `internal` |
| any other status | 502 | `partner_unavailable` |

Rules:

- `correlationId` is the partner's when present, else `genId()` truncated to 64 characters and non-empty (R2.2).
- `message` comes from `GUEST_MESSAGES[code]`, fixed strings of 1 to 200 characters. No partner text, field names or stack traces enter the body (R2.13).
- "Search expired" is detected by the rooms and stream routes passing a `searchContext: true` flag, so a partner 404 or 410 on a search id maps to `search_expired` rather than `not_found` (R2.5, R9.5). The exact partner signal is confirmed on the portal.
- Retry-After parsing is a separate pure function `parseRetryAfter(header): number` that returns 10 for missing, non-integer, below 1 or above 3600 values (R2.6, R2.7).

### Schemas

Shared route schemas (`shared/schemas/`), each exporting a request schema, a response schema and the inferred types:

| Route | Request schema | Response schema |
|---|---|---|
| `GET /api/places` | `PlacesQuery` (`q` trimmed, 3 to 80) | `PlacesResponse` |
| `POST /api/search` | `SearchRequest` (strict, unknown fields rejected) | `SearchPage` |
| `POST /api/search/stream` | `SearchRequest` | frame schemas `StreamMeta`, `StreamResults`, `StreamDone`, `StreamError` |
| `GET /api/properties/:id` | `PropertyParams` | `PropertyContent` |
| `GET /api/properties/:id/images` | `ImagesQuery` (`page` int >= 1, `perPage` int 1 to 50) | `ImagesResponse` |
| `GET /api/search/:searchId/rooms` | `RoomsQuery` (`propertyId` 1 to 128) | `RoomsResponse` |

Validation behavior:

- Request validation failure returns 400 `invalid_request`. The message names the path of the first failing issue in schema order, or the unknown key for strict-object failures. It never echoes the rejected value (R3.3, R3.7). Implemented by `formatFirstIssue(zodError)`, which only uses `issue.path` and, for `unrecognized_keys`, the key names.
- `SearchRequest` is `z.strictObject` with refinements in `shared/search-request-rules.ts`: check-in not before today (today is injected as `todayIso`; the Worker passes `earliestTodayIso(now)`, the date at UTC-12, and the SPA passes the guest's local date), check-out after check-in, at most 30 nights, 1 to 4 rooms, adults 1 to 6, children at most 4 per room, child ages integer 0 to 17, `perPage` 1 to 50, `page` at least 1. The rules are a pure function `validateSearchRequest(req, todayIso): Result`, and the Zod schema calls it, so the SPA and the Worker apply identical rules (R5.2 to R5.5, R5.11).
- Partner schemas in `worker/partner/schemas.ts` use `z.object` (non-strict, unknown fields dropped) and require only fields Night Desk reads. A parse failure becomes `{kind: "contract", fieldPath}`, logged as route, path and correlation id only (R3.4, R3.5, R13.7).

### Normalization

`normalize.ts` exports pure functions: `normalizeHotel`, `normalizeOffer`, `normalizeProperty`, `normalizeImages`, `normalizePlaces`.

- Money: `toMinorUnits(amount, currency)` converts at the boundary to integer minor units. The partner unit and nullability are confirmed on the portal; the function rounds half away from zero in one place and is the only rounding site (R3.9).
- Coordinates: partner `[lon, lat]` becomes `{lat: c[1], lon: c[0]}`. Values outside -90..90 or -180..180 become `null` (R5.10, R7.12).
- Offers: `refundable = !non_refundable`, `rooms[].idx` kept in partner order, cancellation steps sorted ascending by `from` (stable) (R9.2, R9.3).
- `HotelSummary` and `Offer` are built by picking known fields. Supplier fields cannot leak because nothing is spread from the partner object (R5.7, R13.6).
- `fees` and `onsitePayments` default to `[]` (R7.12).

### Sanitizer

`sanitize.ts`: `toPlainText(input: string, cap: number): string`.

1. Remove tags (including script and style content), then decode a fixed set of HTML entities (named basics and numeric). Decoding runs after tag removal, then a second tag-removal pass runs so entity-encoded markup such as `&lt;b&gt;` cannot become a tag in the output.
2. Collapse whitespace, trim.
3. Truncate to `cap` characters on a code-point boundary (descriptions, policies, fees: 4000; captions: 200).

Postcondition: no `<` followed by an ASCII letter, `/` or `!`, and length at most `cap` (R7.9, R7.10, R8.5, P03.5). To make this simple to hold, any leftover `<` after the passes is replaced with `&lt;`-free removal (the character is dropped), so the stated postcondition is unconditional.

### Cache layer

```ts
export type CacheKind = "places" | "property" | "images";
export function buildCacheKey(kind: CacheKind, params: Record<string, string | number | string[] | number[]>): string;
export interface CacheEntry<T> { value: T; etag?: string; fetchedAt: number }
export interface CacheStore { get(key: string): Promise<StoredEntry | undefined>; put(key: string, entry: StoredEntry, maxAgeSeconds: number): Promise<void> }
export function decideFreshness(entryAgeMs: number | undefined): "fresh" | "revalidate" | "miss";
export function chooseOutcome(...): ...   // see below
```

Key rules (R4.5, R10.2, R10.3, R10.6):

- `buildCacheKey` sorts parameter names, lowercases the text of the `q` parameter and trims it, lowercases nothing else (ids and dates are case-significant), and joins with a fixed separator after percent-encoding each part. Two parameter sets that differ only in order, or only in letter case or surrounding whitespace of `q`, yield the same key. Any difference in an id, page, perPage, language, check-in, check-out, adults, children, children's ages, rooms or currency yields a different key. The key is `https://nightdesk.cache.internal/<kind>?<sorted params>`, a synthetic URL because the Cache API needs a Request.
- Keys contain no session id and no guest details (R10.5). Keys never use `shoppingId`.
- Only the three `CacheKind` values can be written. The adapter `putCached(kind, ...)` is the only write path, and the types make rooms, search and stay writes unrepresentable (R9.7, R10.7, P03.7).

Freshness (property content, R7.2 to R7.8):

- Entry stored with `fetchedAt`, `etag`, body, and a Cache API `max-age` of 7 days.
- Age below 24 h: serve fresh, no partner call.
- Age 24 h to 7 days: revalidate with `If-None-Match`. 304: keep body, set `fetchedAt = now`, serve without the stale header. 200: replace. Timeout or 5xx: serve the entry with `X-Night-Desk-Stale: 1`. Other failures (404): return the mapped error and store nothing.
- Age 7 days or more, or miss: fetch. On failure, return the mapped error.
- Not found never creates an entry (R7.11, R8.6).

Places: 1 h (3600 s) freshness, no stale serving. Images: 24 h per page key, no stale serving. Failures write nothing (R4.7, R8.7).

The orchestration function `resolveProperty(store, client, key, clock)` is pure over its injected collaborators, which is what the P03.6 property drives.

Cache failures: every `store.get` and `store.put` call is wrapped. A thrown read is treated as a miss, a thrown write is ignored, and the response is served from the direct partner call (R10.9).

### Stream module

`stream.ts` exports:

- `parseSseFrames(chunk stream): AsyncIterable<RawFrame>` handles frames split across chunks.
- `createStreamProxy({upstream, clock, timers, normalizeHotel, genId}): ReadableStream<Uint8Array>`.

Behavior:

- Frame type filter: only `meta`, `results`, `done`, `error` pass. Unknown types are dropped and the stream continues (R6.3).
- `results` frames: each hotel is normalized. A hotel that fails the schema is omitted, the rest are forwarded (R6.5).
- `progress` is passed through `clampProgress(prev, next)`, which returns `max(prev, min(1, max(0, next)))`. Frames without `progress` carry the running value only if the partner provided one earlier; a missing value is not invented (R6.4, R6.12).
- Forwarding: each frame is enqueued as soon as it is parsed, with no batching. The transform does no awaiting between parse and enqueue (R6.1, R6.6, R14.3, R14.5).
- Heartbeat: a timer reset on every sent frame. After 15 s of silence it enqueues `: keep-alive\n\n`, then repeats every 15 s (R6.7). Heartbeats do not reset the upstream idle timer.
- Idle timeout: 30 s without upstream data after the first frame emits one `error` frame (`ApiError` with `partner_timeout`), aborts upstream, closes (R6.10, R1.9).
- Upstream error after the first frame: one `error` frame with the mapped `ApiError`, abort, close.
- `done`: forward then close (R6.11).
- Cancel: `ReadableStream.cancel()` calls `abortController.abort()` and clears timers, within 1 s (R6.8).
- Pre-first-frame failure: the route `await`s the first upstream chunk before choosing the response type. If it fails it returns a JSON `ApiError` response instead of an event stream (R6.9).

Headers: `Content-Type: text/event-stream`, `Cache-Control: no-store`, plus `X-Night-Desk-Fixture: 1` in fixture mode.

### Routes

| Route | Flow |
|---|---|
| `GET /api/places` | Validate query, build key, cache lookup, `client.places`, map type to `locationType`, drop unmappable rows, store, respond |
| `POST /api/search` | Validate, `client.search`, normalize, respond with `Cache-Control: no-store`. On error also `no-store`. |
| `POST /api/search/stream` | Validate, rate limit (session id), `client.searchStream`, build stream proxy |
| `GET /api/properties/:id` | Validate, `resolveProperty`, sanitize, respond, stale header when applicable |
| `GET /api/properties/:id/images` | Validate, key on id, page, perPage, language, cache, drop non-https images, sanitize captions |
| `GET /api/search/:searchId/rooms` | Validate, `client.rooms`, normalize, `Cache-Control: no-store`, 410 on expired search |
| `GET /api/openapi.json` | Build document from the registered Zod schemas; no session required (R13.1) |

Session and rate limiting come from brief 01 middleware. The search and stream routes apply the `RL_SEARCH` binding keyed on the session id, never the IP. A denial returns `rate_limited` with `retryAfter` whole seconds before any partner call (R13.1 to R13.4). Partner `X-Night-Desk-Fixture` is added by a small middleware reading `client.isFixture`.

Error handling is centralized in `app.onError` and a `respondFailure(c, failure)` helper that calls `mapPartnerFailure`, sets `Retry-After` for 429, and returns the body. No route formats an error itself.

### OpenAPI

`openapi.ts` registers each route's request and response Zod schemas and serializes the document. To be byte-identical across builds (R3.10), routes and schema keys are registered in a fixed order, the output is serialized with a stable key order, and no timestamps or version stamps from the clock are included. The document describes every route owned by this feature with method, request schema and response schema (R3.6).

### Call logger

`callLogger.record({route, status, durationMs, correlationId})` writes `console.log(JSON.stringify(entry))`. The type admits only those four fields, so bodies, query strings, keys and guest data cannot be passed (R12.10 to R12.12). Over-budget CPU or duration is recorded with the same four fields plus a `slow: true` flag (R14.6).

### Contract script

`scripts/contract-live.mjs` is plain Node ESM, no bash. It reads `PARTNER_API_KEY` and `PARTNER_API_BASE_URL` from the process environment (loading `.dev.vars` is not done by the script, so the owner exports values locally). It calls places, search and rooms once each with a 10 s timeout, validates each response with the partner schemas (imported from a built copy of `worker/partner/schemas.ts` through `tsx`), and prints only the route name, field paths and Zod issue codes. It continues after a failed call, writes nothing to disk, never prints the key or response values, and exits 0 only when no mismatch and no call failure occurred. A missing key prints a message and exits non-zero without any call (R12.4 to R12.9). `package.json` gets `"contract:live": "node scripts/contract-live.mjs"` using a TypeScript loader for the schema import.

## Data Models

The shapes below are the shared response shapes from the brief. In code they are inferred from Zod schemas in `shared/schemas/`, not written by hand.

```ts
export interface Place { id: string; name: string; locationType: "place_id" | "city_code" | "airport_code" }
// No PlaceProperty: single properties are not search targets (R4.1, R4.4).
export interface RoomOccupancy { adults: number; children: number[] }
export interface SearchRequest {
  location: { id: string; type: Place["locationType"] };
  checkIn: string; checkOut: string;
  rooms: RoomOccupancy[]; page?: number; perPage?: number; currency?: string;
  sort?: "recommended" | "price_asc" | "price_desc" | "stars_desc" | "rating_desc";
  filter?: { priceMax?: number; stars?: number[]; name?: string }; // priceMax: whole stay, all rooms, major units of the search currency; partner key priceMax
}
export interface Money { amount: number; currency: string }  // integer minor units
export interface HotelSummary {
  id: string; name: string; stars: number | null; address: string | null;
  coordinates: { lat: number; lon: number } | null;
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
export interface PropertyImage { id: string; urls: { sm?: string; md?: string; lg?: string }; caption: string | null }
export interface ImagesResponse { images: PropertyImage[]; hasMore: boolean; totalCount: number }
export interface RoomsResponse { offers: Offer[]; boardLabels: Record<string, string> }
```

Stream frames (payload details confirmed on the portal):

```ts
export type StreamFrame =
  | { type: "meta"; searchId: string }
  | { type: "results"; progress?: number; hotels: HotelSummary[] }
  | { type: "done"; totalCount: number }
  | { type: "error"; error: ApiError };
```

Internal types:

```ts
export type PartnerFailure =
  | { kind: "http"; status: number; retryAfterHeader?: string | null; partnerError?: { errorId?: string; httpStatus?: number; message?: string; context?: unknown; correlationId?: string }; searchContext?: boolean }
  | { kind: "timeout" } | { kind: "network" }
  | { kind: "contract"; fieldPath: string; correlationId?: string }
  | { kind: "config" } | { kind: "fixture_missing"; name: string };

export interface StoredEntry { body: string; etag?: string; fetchedAt: number }   // body is JSON of normalized content
export interface Clock { now(): number }
```

`ApiError` and the code union are defined in `shared/errors.ts` (brief 01) and match `.kiro/steering/api-contract.md`.

Cached bodies hold normalized public content only. No guest details, session ids or prices from offers or search are ever stored.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The identifiers P03.1 to P03.7 keep the identifiers from the brief and requirements. P03.8 to P03.12 are added from the testing rules (cache keys, search progress) and from the prework (retry and currency policy, stream frame filtering, validation messages, image filtering). The testing rule "error mapping" is P03.2. The testing rule "search progress is monotonic" is P03.9.

Reflection: criteria on header contents, timeouts, route wiring, fixtures, OpenAPI shape, session guard and performance percentiles are examples, smoke or integration tests and have no property. Retry-After parsing (R2.6, R2.7) is folded into P03.2. Coordinate range and empty-list defaults (R5.10, R7.12) and "no supplier fields" (R5.7, R13.6) are folded into P03.1, because a strict output schema checks them. Cache-key independence from guest data (R10.5) is folded into P03.8. Caption sanitizing (R8.5) is folded into P03.5.

### Property 1: Normalization yields valid route responses (P03.1)

*For any* partner envelope generated from the partner schemas (including extra unknown fields, nullable fields set to null, and coordinate pairs in any range), normalization SHALL complete without throwing, and the result SHALL parse with the strict route response schema, which has no supplier fields, has coordinates as `{lat, lon}` with lat in -90 to 90 and lon in -180 to 180 or `null`, and has `fees`, `onsitePayments` and `ignoredFilters` as arrays. Lat SHALL be the second element and lon the first element of the partner pair when the pair is in range.

**Validates: Requirements 3.4, 3.8, 5.7, 5.8, 5.10, 7.12, 13.6**

### Property 2: Error mapping is total, safe and table-consistent (P03.2)

*For any* `PartnerFailure` (any HTTP status from 100 to 599, with or without a partner error object, any `Retry-After` header string, timeout, network, contract, config and fixture-missing kinds), the mapped response SHALL have exactly one code from the `ApiError` code list in `api-contract.md`, a status matching the error table, a `correlationId` that equals the partner value when present and otherwise is a non-empty string of at most 64 characters, and a `message` of 1 to 200 characters taken from the fixed guest-safe table. The serialized response and the log entry SHALL NOT contain any substring of 8 or more characters of the partner message, the partner key, or a stack trace. For 429, `retryAfter` and the `Retry-After` header SHALL both equal the header value when it is an integer from 1 to 3600, and 10 otherwise.

**Validates: Requirements 1.14, 2.1, 2.2, 2.3, 2.4, 2.6, 2.7, 2.8, 2.10, 2.11, 2.12, 2.13, 2.14, 12.11**

### Property 3: Search request validation accepts exactly the valid requests (P03.3)

*For any* `SearchRequest` generated across valid and invalid values (dates before, on and after today, check-out before, equal to and after check-in, stays up to 40 nights, 0 to 5 rooms, 0 to 7 adults, 0 to 5 children, child ages -1 to 18, `page` 0 or more, `perPage` 0 to 60), `validateSearchRequest(req, today)` SHALL accept the request if and only if check-in is not before today, check-out is after check-in, nights are at most 30, rooms are 1 to 4, adults per room are 1 to 6, children per room are at most 4, every child age is an integer 0 to 17, `perPage` is 1 to 50, and `page` is at least 1. For any accepted request, check-out SHALL be strictly after check-in.

**Validates: Requirements 5.2, 5.3, 5.4, 5.5, 5.11, 5.12**

### Property 4: Money, refundable flag and room order are preserved (P03.4)

*For any* partner offer or search result, every `Money.amount` in the normalized output SHALL be an integer in minor units, `refundable` SHALL equal the negation of the partner `non_refundable` flag, the room `idx` values SHALL appear in the same order as in the partner response, and the `cancellations` steps of each offer SHALL be ordered by `from` ascending.

**Validates: Requirements 3.9, 9.2, 9.3**

### Property 5: Sanitized text has no markup and respects its cap (P03.5)

*For any* input string (including nested or malformed tags, script blocks, entity-encoded markup such as `&lt;b&gt;`, astral code points, and empty strings) and any cap in {200, 4000}, `toPlainText(input, cap)` SHALL return a string with no `<` character followed by an ASCII letter, `/` or `!`, with a length (in code points) of at most `cap`, and applying `toPlainText` to its own output SHALL return the same string.

**Validates: Requirements 7.9, 7.10, 8.5**

### Property 6: Cached property content is never older than 7 days and never stale after success (P03.6)

*For any* sequence of property fetches with arbitrary partner outcomes (200, 304, timeout, 5xx, 404) and arbitrary clock advances, the content served SHALL never have an age above 7 days, SHALL carry `X-Night-Desk-Stale: 1` only when the partner call in that request failed with a timeout or 5xx, SHALL never be served from cache without a partner call when its age is 24 hours or more, SHALL use `If-None-Match` with the stored ETag when revalidating, and a 404 SHALL NOT create a cache entry. After a 304 the entry age SHALL be 0.

**Validates: Requirements 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.11, 10.8**

### Property 7: Only places, property content and images are written to the cache (P03.7)

*For any* sequence of requests to any route owned by this feature (including failing requests and requests during cache store failures), every write to the cache store SHALL use one of the kinds `places`, `property` or `images`, and no write SHALL occur for search, stream, room offer, or error responses.

**Validates: Requirements 4.7, 5.9, 8.7, 9.4, 9.7, 10.7**

### Property 8: Cache keys depend on exactly the meaningful parameters (P03.8)

*For any* kind and parameter set, `buildCacheKey` SHALL return the same key for any reordering of the parameters and for any change of letter case or surrounding whitespace of the `q` text, and SHALL return different keys for two parameter sets that differ in any id, page, `perPage`, language, check-in, check-out, adults, number of children, children's ages, number of rooms or currency. The key SHALL contain no value outside the allowed parameter names, so no session id or guest detail can appear in it.

**Validates: Requirements 4.5, 10.2, 10.3, 10.5, 10.6**

### Property 9: Search progress forwarded by the stream is monotonic (P03.9)

*For any* non-decreasing sequence of partner `progress` values, and *for any* sequence including decreases or out-of-range values, the `progress` values in the forwarded frames SHALL be non-decreasing and within 0 to 1, so the count of lit letters on the VACANCY sign never decreases. For a non-decreasing in-range input sequence, the forwarded values SHALL equal the input values.

**Validates: Requirements 5.6, 6.4, 6.12**

### Property 10: Stream forwarding keeps order and only known frames (P03.10)

*For any* upstream frame sequence containing known and unknown frame types and valid and invalid hotel payloads, split into arbitrary chunk boundaries, the forwarded frames SHALL be exactly the known-type frames in their original order, each `results` frame SHALL contain only the hotels that pass the schema in their original order, nothing SHALL follow a `done` or `error` frame, and a `done` frame SHALL close the stream.

**Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.11, 14.5**

### Property 11: Retry and currency policy (P03.11)

*For any* HTTP method, response status (or network error) and attempt number, `shouldRetry` SHALL return true if and only if the method is GET, the attempt is the first, and the outcome is 502, 503, 504 or a network error. *For any* input string or undefined, `resolveCurrency` SHALL return the input when it is in `SUPPORTED_CURRENCIES`, otherwise `DEFAULT_CURRENCY`, and SHALL NOT throw.

**Validates: Requirements 1.2, 1.3, 1.11, 1.12**

### Property 12: Validation messages name the field and never echo values (P03.12)

*For any* valid route input with one field made invalid, or with one unknown key added to a write route input, the 400 response message SHALL contain the path of the first failing field in schema order (or the unknown key name), and SHALL NOT contain the rejected value when that value is 8 or more characters long.

**Validates: Requirements 3.3, 3.7**

### Property 13: Image filtering keeps only https images and paging data (P03.13)

*For any* partner image page, the output SHALL contain exactly the images whose every URL starts with `https://`, in their original order, with at most `perPage` entries, and `hasMore` and `totalCount` SHALL equal the partner values.

**Validates: Requirements 8.1, 8.4**

## Error Handling

All errors leave the route as an `ApiError` body `{"error": {code, message, retryAfter?, correlationId}}` produced by `mapPartnerFailure` or by the request validator. No route formats its own error text.

| Situation | Handling | Status and code |
|---|---|---|
| Missing or invalid session cookie | Session guard (brief 01) rejects before any partner call | `session_required` |
| Rate limit binding denies | Rejected before any partner call, `retryAfter` whole seconds | 429 `rate_limited` |
| Request fails schema | First failing path named, value not echoed, partner not called | 400 `invalid_request` |
| `PARTNER_API_BASE_URL` not https | No partner call | 500 `internal` |
| Partner 400 | Mapped, partner text dropped | 400 `invalid_request` |
| Partner 404 on property or images | No cache write | 404 `not_found` |
| Partner reports search unknown or expired | Rooms and stream routes set `searchContext` | 410 `search_expired` |
| Partner 429 | No retry, `Retry-After` copied or 10 s | 429 `rate_limited` |
| Partner 401, 403 | Generic message, one error log of route, partner status, correlation id | 502 `partner_unavailable` |
| Partner 5xx or network | One retry for GET after 250 ms, then mapped | 502 `partner_unavailable` |
| Timeout | Upstream aborted | 504 `partner_timeout` |
| Partner body not JSON, no envelope, or schema mismatch | Log route, field path, correlation id only. Nothing forwarded. | 502 `partner_contract` |
| Fixture file missing in fixture mode | No live fallback | 500 `internal` |
| Cache read or write throws | Treated as miss or ignored, direct partner call within the 2-call budget | no error to browser |
| Property revalidation fails, copy under 7 days | Serve copy with `X-Night-Desk-Stale: 1` | 200 |
| Property revalidation fails, no usable copy | Mapped error | per table |
| Stream fails before the first frame | JSON error, no event stream | per table |
| Stream fails or idles 30 s after first frame | One `error` frame, upstream aborted, stream closed | frame with `ApiError` |
| Browser disconnects mid-stream | Upstream aborted within 1 s, timers cleared | none |
| Unhandled exception in a route | `app.onError` logs route and correlation id only | 500 `internal` |

Logging: one line per partner call with route name, status, duration and correlation id. Bodies, query strings, the key and guest data cannot be passed to the logger by type. Search, rooms and error responses carry `Cache-Control: no-store`.

## Testing Strategy

### Approach

Both property tests and example tests are used. The core logic of this feature is pure (error mapping, normalization, sanitizing, cache keys, freshness decisions, search validation, progress clamping, frame filtering, retry policy), so property testing applies there. The I/O layers (route wiring, headers, session guard, Cache API adapter, live client, performance) are tested with examples and integration tests, not properties.

Per the `testing` steering rule:

- All tests run with `FIXTURE_MODE="true"`. A global test setup fails the run before any partner call if the value is anything else (R11.12) and replaces `fetch` with a guard that fails the test and reports the attempted URL (R15.6).
- The clock, sleep, timers and id generator are injected. No test depends on real time, the network or unseeded randomness (R15.3).
- A failing fast-check seed and shrunk counterexample is saved as a regression case in the same test file (`examples: [...]` in the fast-check parameters) and stays there (R15.2).
- A task is not complete until its tests pass and `npm run typecheck` is clean (R15.4). Failing tests are never deleted, skipped or weakened (R15.7).

### Tools

| Layer | Tool |
|---|---|
| Pure modules (`errors`, `normalize`, `sanitize`, `cache` keys and freshness, `stream` transforms, `search-request-rules`) | Vitest plus fast-check, Node |
| Routes, fixture client, Cache API adapter, stream response, OpenAPI | Vitest with the Cloudflare Workers integration, Workers runtime, fixture mode. The package and config are confirmed from the Cloudflare docs before setup. |
| Contract script | Vitest in Node with a stubbed `fetch` |

### Property-based tests

Each property in the previous section is implemented by exactly one fast-check test (R15.1), with at least 100 runs (`numRuns: 100` or more), a title containing the identifier, and a tag comment in this format:

`// Feature: partner-proxy, Property 2: Error mapping is total, safe and table-consistent`

| Property | Test location | Generators |
|---|---|---|
| P03.1 | `worker/partner/normalize.test.ts` | Arbitrary partner envelopes built from the partner schemas with extra fields, nulls and coordinate pairs |
| P03.2 | `worker/partner/errors.test.ts` | Status 100 to 599, optional partner error object with arbitrary message text, header strings, each failure kind |
| P03.3 | `shared/search-request-rules.test.ts` | Request records around each boundary, `today` as an injected date, compared with a reference predicate |
| P03.4 | `worker/partner/normalize.test.ts` | Offers with decimal amounts, flag values, shuffled cancellation steps |
| P03.5 | `worker/partner/sanitize.test.ts` | Random strings mixed with tag, entity and script fragments |
| P03.6 | `worker/lib/cache.test.ts` | Sequences of outcome and clock-advance steps against an in-memory `CacheStore` |
| P03.7 | `worker/routes/cache-writes.test.ts` (Workers runtime) | Request sequences across all routes against a recording `CacheStore`, including throwing stores |
| P03.8 | `worker/lib/cache.test.ts` | Parameter sets, permutations, case and whitespace variants, single-field mutations |
| P03.9 | `worker/partner/stream.test.ts` | Number sequences, sorted and unsorted, with out-of-range values |
| P03.10 | `worker/partner/stream.test.ts` | Frame lists with unknown types, bad hotels, random chunk splits |
| P03.11 | `worker/partner/partner-client.test.ts` | Methods, statuses, attempts, arbitrary strings |
| P03.12 | `shared/schemas/validation.test.ts` | Valid inputs with one mutated field or one added key and a long random value |
| P03.13 | `worker/partner/normalize.test.ts` | Image lists with mixed URL schemes |

### Example and integration tests

- Headers on every call, `X-Shopping-Id` and `X-Vertical` pass-through, timeouts per call type, stream idle timeout (fake timers) (R1.1, R1.6 to R1.9, R1.13).
- Config guard: non-https base URL returns 500 `internal` and makes zero calls (R1.10).
- Each route's success path and every error path in the Workers runtime in fixture mode, including: places length bounds and unmappable rows, search empty result, search no-store, property 404, property stale serve, images beyond last page, rooms 410 and zero offers, bad `propertyId` (R4 to R9, R15.5).
- Stream: heartbeat after 15 s and every 15 s, abort on cancel within 1 s, pre-first-frame failure returns JSON, post-first-frame failure emits exactly one `error` frame, 400 ms cadence with tolerance of 50 ms on the injected clock, forwarding within 50 ms (R6, R11.7, R14.3).
- Call budget: a counting client shows at most 2 partner calls per request, including a retry (R10.4).
- Cache failure: a throwing store still returns 200 from a direct call (R10.9).
- Fixtures: a smoke test checks inventory counts (3 destinations with results, 1 empty, 8 hotels, 3 offers per hotel with one non-refundable, a stream script of at least 4 frames, the 429 and 500 fixtures), file name pattern `<endpoint>.<case>.json` in lowercase kebab-case, reserved ids mapped to the same codes as the live path, a missing fixture giving `internal` with no network, and a scan that fixtures contain no key-shaped strings (R11, R12.1).
- Snapshot tests: every fixture is parsed with the partner schemas and its normalized output compared with a stored snapshot. A parse failure reports the file name and field paths. Snapshots are never auto-updated in CI (R12.1 to R12.3).
- OpenAPI: lists every owned route with request and response schemas, and two builds are byte-identical (R3.6, R3.10).
- Logging: the call logger writes exactly one line per call with the four fields on success and on failure (R12.10 to R12.12). A 401 produces one error-level line with route, partner status and correlation id only (R2.9).
- Session guard and rate limit: with a missing or bad cookie, zero partner calls are made. A denied rate limit returns `rate_limited` with whole-second `retryAfter` before any call (R13.1 to R13.4). These use the brief 01 middleware in the Workers runtime.
- Contract script: stubbed `fetch` cases for missing key (no call, non-zero exit), failed call (continues, non-zero exit), schema mismatch (field paths only), clean run (exit 0), and an assertion that nothing is written to disk and the key is never printed (R12.4 to R12.9).
- Performance (R14.1, R14.2): not asserted in CI. Measured by hand against a deployed preview and recorded in `docs/kiro-log.md`. Only the over-budget recording path (R14.6) is unit tested.
- Smoke: `npm run typecheck` reports zero errors, so hand-written duplicate types fail the build where they conflict with derived types (R3.1, R3.2). A lint-style test greps `worker/` for `caches.default.put` outside `cache.ts` and for `KVNamespace`, `D1Database`, `R2Bucket` and `Queue` bindings (R10.1).

### Hooks and gates

Worker tests run on save of `worker/**` (see `docs/handoff/hooks.md`). The deploy gate blocks `wrangler deploy` unless typecheck and all tests pass.

### Open items carried from the brief

- Exact partner field nesting, units, nullability, place type mapping, stream frame payloads, and the "search expired" signal: confirm on `https://developers.altovo.io` while writing `schemas.ts`, `place-type-map.ts` and the fixtures. These do not change the interfaces above.
- `SUPPORTED_CURRENCIES` list: from the developer portal.
- OpenAPI generator package for Hono and Zod: confirm against current docs before adopting. The determinism requirement (R3.10) is the acceptance test for the choice.
- Staging key with a raised rate limit and destinations that return refundable hotels: needed for `contract:live`, not for CI.
