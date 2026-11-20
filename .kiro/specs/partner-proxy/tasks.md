# Implementation Plan: Partner Proxy

## Overview

The implementation is TypeScript in strict mode, in `shared/` and `worker/`. It builds bottom-up: shared schemas and rules, then the pure partner modules (error mapper, sanitizer, normalizer, client), then fixtures, the cache layer, the stream proxy, the routes, and last the contract script. Each pure module is followed by its property test sub-task. Routes are wired into `worker/index.ts` only after the modules they call exist.

Conventions that apply to every task:

- Files use kebab-case names. Tests are colocated, and property tests sit in a `describe("properties")` block in the same file.
- Every property test uses fast-check with at least 100 runs, carries the tag comment `// Feature: partner-proxy, Property N: <title>`, and has its identifier (for example `P03.2`) in the test title. Failing seeds are saved as regression `examples`.
- Tests run with `FIXTURE_MODE="true"`. Clock, sleep, timers and id generation are injected. No test calls the network.
- A task is done only when its tests pass and `npm run typecheck` is clean. Failing tests are never deleted, skipped or weakened.
- Partner paths, field nesting, units, the place type mapping, stream frame payloads, the "search expired" signal and `SUPPORTED_CURRENCIES` are confirmed on `https://developers.altovo.io` while writing `schemas.ts`, `place-type-map.ts` and the fixtures. Hand-write all fixtures with invented data.
- Before choosing the Vitest Workers package, its config and the OpenAPI generator, check the Cloudflare docs MCP and current package docs.
- Out of scope: session and health routes, every `/api/stays*` route, cart, travelers, contact, prebook, booking and payment.

## Tasks

- [x] 1. Shared schemas, validation rules and test setup
  - [x] 1.1 Create shared constants, error types, request rules and route schemas
    - Create `shared/currency.ts` with `DEFAULT_CURRENCY`, `SUPPORTED_CURRENCIES` and `resolveCurrency(input)` that never throws.
    - Confirm `shared/errors.ts` (`ApiError` and the code union from brief 01, matching `api-contract.md`) exists. If it is missing, add it with exactly those codes.
    - Create `shared/search-request-rules.ts` with the pure `validateSearchRequest(req, todayIso)`.
    - Create `shared/schemas/place.ts`, `search.ts`, `property.ts`, `offer.ts` and `errors-body.ts`. Each exports a request schema, a response schema and inferred types. Use `z.strictObject` for write routes and the stream frame schemas `StreamMeta`, `StreamResults`, `StreamDone`, `StreamError`.
    - Create `shared/schemas/validation.ts` with `formatFirstIssue(zodError)` that uses only `issue.path` and unrecognized key names and never echoes a rejected value.
    - Derive all request and response types from the schemas with `z.infer`. Write no duplicate types by hand.
    - _Requirements: 1.2, 1.3, 3.1, 3.2, 3.3, 3.7, 5.2, 5.3, 5.4, 5.5, 5.11, 5.12_

  - [x]* 1.2 Write property test for search request validation
    - **Property 3: Search request validation accepts exactly the valid requests (P03.3)**
    - In `shared/search-request-rules.test.ts`. Generate requests around each boundary, with `today` injected, and compare with a reference predicate.
    - **Validates: Requirements 5.2, 5.3, 5.4, 5.5, 5.11, 5.12**

  - [x]* 1.3 Write property test for validation messages
    - **Property 12: Validation messages name the field and never echo values (P03.12)**
    - In `shared/schemas/validation.test.ts`. Mutate one field of a valid input, or add one unknown key to a write route input, using a long random value.
    - **Validates: Requirements 3.3, 3.7**

  - [x] 1.4 Add the global test setup guards
    - Configure Vitest (Node project and Workers-runtime project, after checking the Cloudflare docs) with a setup file that fails the run before any test if `FIXTURE_MODE` is not `"true"`, with a message that fixture mode is required.
    - Replace global `fetch` in the setup with a guard that fails the test and reports the attempted URL.
    - Provide shared test helpers for an injected clock, sleep and id generator.
    - _Requirements: 11.10, 11.12, 15.3, 15.6_

- [x] 2. Partner layer: failures, schemas, error mapping, sanitizer, normalizer and live client
  - [x] 2.1 Create partner failure types, tolerant schemas and the place type map
    - Create `worker/partner/schemas.ts` with tolerant `z.object` schemas that require only the fields Night Desk reads, covering places, search, stream frames, property, images, rooms and the Envelope.
    - Define the `PartnerFailure` discriminated union (`http`, `timeout`, `network`, `contract`, `config`, `fixture_missing`) and the partner result types.
    - Create `worker/partner/place-type-map.ts` mapping a partner place type to `locationType`, returning nothing for unmapped types.
    - _Requirements: 3.4, 3.5, 4.3, 4.4, 13.7_

  - [x] 2.2 Implement the error mapper
    - Create `worker/partner/errors.ts` with `mapPartnerFailure(failure, genId)`, `parseRetryAfter(header)` and the fixed `GUEST_MESSAGES` table (1 to 200 characters per code).
    - Follow the error table, including `searchContext` for 410 `search_expired`, 401 and 403 mapped to 502 `partner_unavailable` with one error-level log of route, partner status and correlation id, and 429 with `Retry-After` 1 to 3600 else 10.
    - Use the partner correlation id when present, otherwise a generated non-empty id of at most 64 characters. Never include partner text, field names or stack traces.
    - _Requirements: 1.5, 1.14, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 2.12, 2.13, 9.5_

  - [x]* 2.3 Write property test for error mapping
    - **Property 2: Error mapping is total, safe and table-consistent (P03.2)**
    - In `worker/partner/errors.test.ts`. Generate statuses 100 to 599, optional partner error objects with arbitrary message text, `Retry-After` strings and every failure kind. Assert no 8-character substring of the partner message, key or stack trace appears in the body or log entry.
    - **Validates: Requirements 1.14, 2.1, 2.2, 2.3, 2.4, 2.6, 2.7, 2.8, 2.10, 2.11, 2.12, 2.13, 2.14, 12.11**

  - [x] 2.4 Implement the plain-text sanitizer
    - Create `worker/partner/sanitize.ts` with `toPlainText(input, cap)`: remove tags and script or style content, decode a fixed entity set, run a second tag-removal pass, drop any leftover `<`, collapse whitespace, trim, and truncate on a code-point boundary.
    - Export the caps (4000 for text, 200 for captions) as constants.
    - _Requirements: 7.9, 7.10, 8.5_

  - [x]* 2.5 Write property test for the sanitizer
    - **Property 5: Sanitized text has no markup and respects its cap (P03.5)**
    - In `worker/partner/sanitize.test.ts`. Generate strings mixed with tag, entity and script fragments, astral code points and empty strings, with caps 200 and 4000. Also assert idempotence.
    - **Validates: Requirements 7.9, 7.10, 8.5**

  - [x] 2.6 Implement normalization
    - Create `worker/partner/normalize.ts` with `toMinorUnits` (the only rounding site), `normalizeHotel`, `normalizeOffer`, `normalizeProperty`, `normalizeImages` and `normalizePlaces`.
    - Convert coordinates `[lon, lat]` to `{lat, lon}` with out-of-range values becoming `null`. Set `refundable` to the negation of `non_refundable`, keep room `idx` order, and sort cancellation steps by `from` ascending (stable). Default `fees`, `onsitePayments` and `ignoredFilters` to `[]`.
    - Build outputs by picking known fields only. Apply `toPlainText` to descriptions, policies, fees and captions. Drop images with any non-https URL and keep `hasMore` and `totalCount` as reported.
    - _Requirements: 3.8, 3.9, 4.4, 5.7, 5.8, 5.10, 7.9, 7.12, 8.1, 8.4, 8.5, 8.8, 9.2, 9.3, 13.6_

  - [x]* 2.7 Write property test for normalization output validity
    - **Property 1: Normalization yields valid route responses (P03.1)**
    - In `worker/partner/normalize.test.ts`. Generate partner envelopes from the partner schemas with extra fields, nulls and any coordinate pairs. Parse the output with the strict route response schema and check lat and lon order and ranges.
    - **Validates: Requirements 3.4, 3.8, 5.7, 5.8, 5.10, 7.12, 13.6**

  - [x]* 2.8 Write property test for money, refundable flag and room order
    - **Property 4: Money, refundable flag and room order are preserved (P03.4)**
    - In `worker/partner/normalize.test.ts`. Generate offers with decimal amounts, flag values and shuffled cancellation steps.
    - **Validates: Requirements 3.9, 9.2, 9.3**

  - [x]* 2.9 Write property test for image filtering
    - **Property 13: Image filtering keeps only https images and paging data (P03.13)**
    - In `worker/partner/normalize.test.ts`. Generate image lists with mixed URL schemes and check order, the `perPage` cap, `hasMore` and `totalCount`.
    - **Validates: Requirements 8.1, 8.4**

  - [x] 2.10 Implement the live PartnerClient and call logger
    - Create `worker/lib/call-logger.ts` whose `record` type admits only `route`, `status`, `durationMs`, `correlationId` and an optional `slow` flag.
    - Create `worker/partner/partner-client.ts` with the `PartnerClient` and `PartnerCallContext` interfaces, `shouldRetry(method, outcome, attempt)`, and the live client.
    - Send the required headers (`Authorization`, `User-Agent`, `Accept`, `X-Currency`, optional `X-Shopping-Id` and `X-Vertical`), unwrap the Envelope, apply timeouts (10 s places, property and images, 20 s search and rooms) with `AbortController` and an injected timer, and retry GET once after 250 ms on 502, 503, 504 or network error with an injected sleep. Never retry POST or 429.
    - Fail with `config` before any call if `PARTNER_API_BASE_URL` does not start with `https://`. Log once per logical call in a `finally` block.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.10, 1.11, 1.12, 1.13, 1.14, 10.4, 12.10, 12.11, 12.12, 14.6_

  - [x]* 2.11 Write property test for retry and currency policy
    - **Property 11: Retry and currency policy (P03.11)**
    - In `worker/partner/partner-client.test.ts`. Generate methods, statuses, network errors, attempt numbers and arbitrary currency strings.
    - **Validates: Requirements 1.2, 1.3, 1.11, 1.12**

  - [x]* 2.12 Write unit tests for the live client
    - In `worker/partner/partner-client.test.ts` with a stubbed `fetch` and fake timers: headers on every call, shopping id and vertical pass-through, per-call timeouts and abort, non-JSON or envelope-less bodies mapping to a contract failure, non-https base URL making zero calls, one retry for GET, no retry for POST or 429, and exactly one log line with the four fields on success and failure.
    - _Requirements: 1.1, 1.5, 1.6, 1.7, 1.8, 1.10, 1.11, 1.12, 1.13, 12.10, 12.11_

- [x] 3. Checkpoint - Ensure all tests pass
  - Ensure all tests pass and `npm run typecheck` is clean, ask the user if questions arise.

- [x] 4. Fixtures and fixture client
  - [x] 4.1 Hand-write the partner fixtures
    - Create files in `fixtures/partner/` named `<endpoint>.<case>.json` in lowercase kebab-case, shaped as partner Envelopes with invented hotels and people only. Include: `places.default.json`, `search.complete.json`, `search.empty.json`, `search-stream.script.json` (at least 4 frames), `property.default.json`, `images.page-1.json`, `rooms.refundable.json`, `error.rate-limited.json` and `error.upstream-failure.json`.
    - Cover at least 3 destinations with results, 1 with zero results, 8 hotels, and 3 offers per hotel with at least one non-refundable. Use no real brands, booking codes, supplier references or correlation ids, and no key-shaped strings.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 12.1_

  - [x] 4.2 Implement the fixture client
    - Create `worker/partner/fixtures.ts` with `createFixtureClient(loader, clock, sleep)`, `RESERVED_DESTINATIONS` (`nd-fixture-429`, `nd-fixture-500`), and a build-time bundled loader map that needs no file I/O.
    - Serve fixtures through the same schema and normalization path as live data. Throw the same `PartnerFailure` the live client would for the reserved ids, and `fixture_missing` for a missing file with no live fallback.
    - Replay stream scripts with `sleep(400)` between frames, and expose `isFixture`.
    - _Requirements: 11.1, 11.6, 11.7, 11.8, 11.9, 11.11_

  - [x]* 4.3 Write fixture contract and snapshot tests
    - In `worker/partner/fixtures.test.ts`: parse every fixture with the partner schemas and report the file name and failing field paths on error, compare normalized output with stored snapshots without auto-updating in CI, check the inventory counts and the file name pattern, check that reserved ids map to the same codes as the live path, a missing fixture maps to `internal` with no network call, and no key-shaped strings appear.
    - Check the stream script cadence of 400 ms (plus or minus 50 ms) on the injected clock.
    - _Requirements: 11.2, 11.3, 11.4, 11.5, 11.7, 11.8, 11.9, 11.11, 12.1, 12.2, 12.3_

- [x] 5. Cache layer
  - [x] 5.1 Implement cache keys, freshness decision and the Cache API adapter
    - Create `worker/lib/cache.ts` with `CacheKind` (`places`, `property`, `images` only), `buildCacheKey` (sorted names, lowercased and trimmed `q`, percent-encoded parts, synthetic URL, allowed parameter names only), `decideFreshness`, the `CacheStore` interface and a Cache API adapter whose single write path `putCached(kind, ...)` makes other writes unrepresentable.
    - Store entries with `fetchedAt` and `etag`, using a 7-day Cache API max-age. Places stay fresh for 1 hour and images for 24 hours, with no stale serving. Wrap every get and put so a thrown read is a miss and a thrown write is ignored.
    - _Requirements: 4.5, 4.7, 8.3, 8.7, 9.7, 10.1, 10.2, 10.3, 10.5, 10.6, 10.7, 10.9_

  - [x]* 5.2 Write property test for cache keys
    - **Property 8: Cache keys depend on exactly the meaningful parameters (P03.8)**
    - In `worker/lib/cache.test.ts`. Generate parameter sets, permutations, case and whitespace variants of `q`, and single-field mutations. Check that only allowed parameter names appear in the key.
    - **Validates: Requirements 4.5, 10.2, 10.3, 10.5, 10.6**

  - [x] 5.3 Implement property content resolution with revalidation
    - Add `resolveProperty(store, client, key, clock)` to `worker/lib/cache.ts`: fresh under 24 hours, revalidate with `If-None-Match` between 24 hours and 7 days, refresh `fetchedAt` on 304, replace on 200, serve the entry with a stale flag on timeout or 5xx, never create an entry on 404, and fetch on a miss or an entry of 7 days or more.
    - Keep to at most 2 partner calls per request, counting retries.
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.11, 10.4, 10.8_

  - [x]* 5.4 Write property test for property content caching
    - **Property 6: Cached property content is never older than 7 days and never stale after success (P03.6)**
    - In `worker/lib/cache.test.ts`. Generate sequences of partner outcomes (200, 304, timeout, 5xx, 404) and clock advances against an in-memory `CacheStore`.
    - **Validates: Requirements 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.11, 10.8**

- [x] 6. Search stream proxy
  - [x] 6.1 Implement the stream proxy
    - Create `worker/partner/stream.ts` with `parseSseFrames` (frames split across chunks), `clampProgress(prev, next)` and `createStreamProxy({upstream, clock, timers, normalizeHotel, genId})`.
    - Forward only `meta`, `results`, `done` and `error` frames in order with no batching. Normalize hotels and omit hotels that fail the schema. Send a `: keep-alive` comment after each 15 s of silence without resetting the upstream idle timer. After 30 s of upstream silence, emit one `error` frame with `partner_timeout`, abort and close.
    - Close after `done`. On cancel, call `abort()` and clear timers. Emit exactly one `error` frame for an upstream failure after the first frame.
    - _Requirements: 1.9, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.10, 6.11, 6.12, 14.3, 14.5_

  - [x]* 6.2 Write property test for progress monotonicity
    - **Property 9: Search progress forwarded by the stream is monotonic (P03.9)**
    - In `worker/partner/stream.test.ts`. Generate sorted and unsorted number sequences with out-of-range values. For sorted in-range input, assert the output equals the input.
    - **Validates: Requirements 5.6, 6.4, 6.12**

  - [x]* 6.3 Write property test for frame forwarding
    - **Property 10: Stream forwarding keeps order and only known frames (P03.10)**
    - In `worker/partner/stream.test.ts`. Generate frame lists with unknown types and invalid hotels, split at random chunk boundaries. Assert order, filtering, and that nothing follows `done` or `error`.
    - **Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.11, 14.5**

  - [x]* 6.4 Write unit tests for stream behavior
    - In `worker/partner/stream.test.ts` with fake timers: heartbeat at 15 s and every 15 s after, 30 s idle timeout, abort within 1 s on cancel, exactly one `error` frame after a post-first-frame failure, and forwarding within 50 ms of arrival.
    - _Requirements: 6.6, 6.7, 6.8, 6.10, 11.7, 14.3_

- [x] 7. Routes and wiring
  - [x] 7.1 Add route helpers and the client factory
    - Create the client factory that chooses the live or fixture client once per request from `FIXTURE_MODE`, the `respondFailure(c, failure)` helper that calls `mapPartnerFailure` and sets `Retry-After` on 429, the `X-Night-Desk-Fixture: 1` middleware, and an `app.onError` handler that logs only route and correlation id and returns 500 `internal`.
    - Add a validation helper that returns 400 `invalid_request` through `formatFirstIssue`.
    - _Requirements: 1.14, 2.1, 2.13, 3.3, 11.6, 13.5, 13.6_

  - [x] 7.2 Implement `GET /api/places`
    - Create `worker/routes/places.ts`: validate `q` (3 to 80 characters after trimming), build the key, read the cache, call `client.places`, map types and drop unmappable rows, store for 1 hour, and return `{places, properties}` with empty arrays when nothing matches. Store nothing on failure.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_

  - [x] 7.3 Implement `POST /api/search`
    - Create `worker/routes/search.ts`: validate the strict `SearchRequest`, apply `RL_SEARCH` keyed on the session id, call `client.search`, normalize, pass `progress` through unchanged, and send `Cache-Control: no-store` on success and error. Return a success response with zero results for an empty list at progress 1.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.13, 5.14, 13.3, 13.4_

  - [x] 7.4 Implement `POST /api/search/stream`
    - Create `worker/routes/search-stream.ts`: validate, apply `RL_SEARCH`, await the first upstream chunk and return a JSON `ApiError` if it fails, otherwise return the stream proxy response with `Content-Type: text/event-stream` and `Cache-Control: no-store`. Pass `searchContext` for expired searches.
    - _Requirements: 6.1, 6.9, 6.10, 13.3, 13.4_

  - [x] 7.5 Implement property content and image routes
    - Create `worker/routes/properties.ts` for `GET /api/properties/:id` (using `resolveProperty`, adding `X-Night-Desk-Stale: 1` only when serving a stale copy) and `GET /api/properties/:id/images` (validate `page` and `perPage`, cache per page for 24 hours, return an empty page beyond the last page). Return 404 `not_found` without caching.
    - _Requirements: 7.1, 7.2, 7.5, 7.6, 7.7, 7.11, 8.1, 8.2, 8.3, 8.6, 8.7, 8.8_

  - [x] 7.6 Implement `GET /api/search/:searchId/rooms`
    - Create `worker/routes/rooms.ts`: validate `propertyId` (1 to 128 characters), call `client.rooms` with `searchContext`, return `{offers, boardLabels}` with `Cache-Control: no-store` and no cache writes, return 410 `search_expired` for an unknown or expired search, and return an empty `offers` array when there are none.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.8, 9.9_

  - [x] 7.7 Implement `GET /api/openapi.json`
    - Create `worker/routes/openapi.ts`. Check current docs and choose a Hono-compatible, Zod-based generator. Register routes and schemas in a fixed order, serialize with a stable key order, include no clock-derived values, and require no session.
    - _Requirements: 3.6, 3.10, 13.1_

  - [x] 7.8 Wire the routes into the Worker
    - Register all route groups in `worker/index.ts` behind the session guard and rate limit middleware from brief 01. Exempt only `GET /api/openapi.json`. Set the cache store and client factory in context and add the route paths to the plan's route table if missing.
    - Run `wrangler types` to refresh binding types. Add no KV, D1, R2 or Queues bindings.
    - _Requirements: 10.1, 13.1, 13.2, 13.3, 13.4_

  - [x]* 7.9 Write property test for cache write restrictions
    - **Property 7: Only places, property content and images are written to the cache (P03.7)**
    - In `worker/routes/cache-writes.test.ts` in the Workers runtime. Generate request sequences across all routes, including failing requests and throwing stores, against a recording `CacheStore`.
    - **Validates: Requirements 4.7, 5.9, 8.7, 9.4, 9.7, 10.7**

  - [x]* 7.10 Write route integration tests
    - In `worker/routes/*.test.ts` in the Workers runtime in fixture mode: success and error paths of every route (places length bounds and unmappable rows, empty search, search no-store, property 404 and stale serve, images beyond the last page, rooms 410, zero offers and bad `propertyId`), the stream paths, a counting client showing at most 2 partner calls per request, a throwing cache store still returning 200, missing or bad cookie making zero partner calls, a denied rate limit returning whole-second `retryAfter` before any call, and OpenAPI listing every owned route with two byte-identical builds.
    - _Requirements: 3.6, 3.10, 4 to 9, 10.4, 10.9, 13.1, 13.2, 13.3, 13.4, 15.5_

- [x] 8. Contract script
  - [x] 8.1 Create the live contract script
    - Create `scripts/contract-live.mjs` as plain Node ESM that reads `PARTNER_API_KEY` and `PARTNER_API_BASE_URL` from the process environment. Call places, search and rooms once each with a 10 s timeout, validate each response with the partner schemas through a TypeScript loader, and print only the route name, field paths and schema error kinds.
    - Continue after a failed call, write nothing to disk, never print the key or response values, and exit 0 only with no mismatch and no failed call. With a missing key, make no call, print a message and exit non-zero.
    - Add `"contract:live": "node scripts/contract-live.mjs"` to `package.json` using a loader for the schema import.
    - _Requirements: 12.4, 12.5, 12.6, 12.7, 12.8, 12.9_

  - [x]* 8.2 Write tests for the contract script
    - In `scripts/contract-live.test.ts` (Node, stubbed `fetch`): missing key makes no call and exits non-zero, a failed call continues and exits non-zero, a schema mismatch prints field paths only, a clean run exits 0, and no file is written and the key is never printed.
    - _Requirements: 12.4, 12.5, 12.6, 12.7, 12.8, 12.9_

- [x] 9. Boundary and security checks
  - [x]* 9.1 Write boundary and secret smoke tests
    - Add a test that scans `worker/` for `caches.default.put` outside `worker/lib/cache.ts` and for `KVNamespace`, `D1Database`, `R2Bucket` and `Queue` bindings.
    - Add a test that scans `worker/`, `shared/`, `fixtures/` and `scripts/` for key-shaped strings and for partner paths outside `worker/partner/`.
    - _Requirements: 10.1, 11.2, 12.1, 13.6_

- [x] 10. Final checkpoint - Ensure all tests pass
  - Ensure `npm test`, `npm run test:worker` and `npm run typecheck` all pass with zero failures and zero type errors, and that the diff has no key-shaped strings or `.dev.vars` content. Ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. The testing steering rule asks to keep the property tests, so run them before the final checkpoint.
- Each task references specific requirements for traceability.
- Property tests P03.1 to P03.13 each have their own sub-task, placed next to the module they test.
- Performance targets (R14.1, R14.2) are measured by hand against a deployed preview and are not asserted in CI. Only the over-budget recording path (R14.6) is covered in task 2.10 and its tests.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "1.4", "2.1"] },
    { "id": 2, "tasks": ["2.2", "2.4", "2.10"] },
    { "id": 3, "tasks": ["2.3", "2.5", "2.6", "2.11"] },
    { "id": 4, "tasks": ["2.7", "2.12"] },
    { "id": 5, "tasks": ["2.8"] },
    { "id": 6, "tasks": ["2.9"] },
    { "id": 7, "tasks": ["3"] },
    { "id": 8, "tasks": ["4.1", "5.1", "6.1", "8.1"] },
    { "id": 9, "tasks": ["4.2", "5.2", "5.3", "6.2", "8.2"] },
    { "id": 10, "tasks": ["4.3", "5.4", "6.3"] },
    { "id": 11, "tasks": ["6.4", "7.1"] },
    { "id": 12, "tasks": ["7.2", "7.3", "7.4", "7.5", "7.6", "7.7"] },
    { "id": 13, "tasks": ["7.8"] },
    { "id": 14, "tasks": ["7.9", "7.10"] },
    { "id": 15, "tasks": ["9.1"] },
    { "id": 16, "tasks": ["10"] }
  ]
}
```

## Follow-ups from 2026-11-20 audit

- [x] F1. Stream 410 on a new search: a partner 400 or 404 on a fresh stream maps as `POST /api/search` does; only a stream continuing an existing `searchId` returns `search_expired` (see `worker/routes/search-stream.ts` near line 65 and `worker/partner/errors.ts` near line 93). Fixed by the bugfix spec `.kiro/specs/stream-new-search-410/`; property P03.14 in `worker/routes/search-stream.test.ts`. _Requirements: R2.3, R2.4_
- [x] F2. `withFirstChunk` waits for any bytes, not a valid first frame, so a partner that opens with an error frame or a comment yields a 200 stream instead of a JSON error. Fixed by `openStream` in `worker/partner/stream.ts`; R6.9 now defines the first frame; property P03.16. _Requirements: R6.9_
- [x] F3. Log the route, field path and correlation id on a partner contract failure. Event `partner_contract_failure` in `worker/partner/errors.ts`; property P03.15. _Requirements: R3.5_
- [x] F4. Compute "today" in the guest's time zone, not UTC, in `search-request.ts`, so a local-today check-in is accepted west of UTC. The Worker uses `earliestTodayIso(now)`, the date at UTC-12, because a browser time zone cannot be trusted; R5.2 updated; property P03.19. _Requirements: search request validation (R2)_
- [x] F5. Give places its own rate limit bucket. `RL_SEARCH` (6 per 10 s) is shared by places, search, stream and rooms. `RL_PLACES` (10 per 10 s, namespace 1004); foundation R01.4.1 updated; property P03.17. _Requirements: foundation R4_
- [x] F6. Keep fee structure: mandatory versus optional fees with labels, amounts and `onsite_payments.currency`. Confirm the shape with `contract:live` once the key arrives. Needed by brief 05. Built from the portal (`HotelFees`, `onsite_payments`) and the fixtures: `fees` is `{mandatory, optional}` with one plain-text line per list item, and `onsitePayments` is `{currency, types}`. The portal sends fees as HTML text only, so amounts stay inside the text and are not parsed. R7.12 added; property P03.24. Confirmed on staging on 2026-11-20 with a one-off check of 5 properties (types and counts only, nothing recorded). _Requirements: rooms normalization (R5)_
- [x] F7. A cancellation step with no end gets `to: ""`. Make it null. `CancellationStep.to` is nullable; R9.3 updated; property P03.23. _Requirements: cancellation normalization (R5)_
- [x] F8. Label amounts with the currency the partner returns, not the requested one. Search and stream use the partner `currency` field (response and `meta` frame); rooms keeps the `X-Currency` it sent, because the rooms response has no currency field and the portal says amounts are in the request currency. R5.17 and R9.11 added; property P03.22. _Requirements: rooms normalization (R5)_
- [x] F9. Drop unknown place types instead of mapping them to `place_id`. Owner decision 2026-11-20: keep unknown types as `place_id` (the portal says so, and most cities come back as `administrative_area_level_4`); drop `property` rows and the partner `properties` list, and reject `property_id` in search requests, because Night Desk searches destinations only. R4.1, R4.3, R4.4 updated, R5.16 added; property P03.20. _Requirements: R4.4_
- [x] F10. OpenAPI accuracy: remove 410 from `/api/search`; add the 500 response and the `X-Night-Desk-Stale`, `X-Night-Desk-Fixture` and `Retry-After` headers. Headers are `components.headers` references; every error response also documents `Cache-Control: no-store` and `X-Correlation-Id`. Tests in `routes.test.ts` "OpenAPI accuracy". _Requirements: OpenAPI document requirement_
- [x] F11. Add `Cache-Control: no-store` to 401, 429 and 500 responses. Set once in `errorResponse`, so every middleware and handler error gets it; R13.8 added first; property P03.25. _Requirements: R5.9_
- [x] F12. Bind `searchId` to the session that created it. HMAC suffix in `worker/lib/search-binding.ts`, checked by the rooms route; R9.10 added; property P03.18. _Requirements: stream and session binding (R6)_
- [x] F13. Make fixtures differ per hotel and make room totals match search totals. The fixture client derives each hotel's property, images and offers from its own `search.complete.json` entry (`propertyFor`, `imagesFor`, `roomsFor` in `worker/partner/fixtures.ts`); the first offer costs the search total and the rest keep their ratio. R11.13 added; property P03.26. _Requirements: fixtures requirement_
- [x] F14. State the unit of `priceMax` in the schema and OpenAPI. Whole stay, all rooms, major units of the search currency, in the schema description and so in OpenAPI. Also fixed the partner key: the Worker sent `price_max`, which the partner ignores; it now sends `priceMax`. R5.15 added; property P03.21. _Requirements: search request (R2)_
