# Requirements Document

## Introduction

The partner proxy is the backend-for-frontend layer between the Night Desk SPA and the Altovo Partner API. It consists of a `PartnerClient` that owns the partner key, headers, response envelope and error handling, plus the read routes for places, search, search stream, property content, property images and room offers. It adds edge caching to protect the one partner rate limit shared by all visitors, and a fixture mode so tests and the demo run without the partner. The browser never sees the partner key or a raw partner response.

Source brief: `docs/handoff/03-partner-proxy.md`. Partner paths, fields and limits come only from the public developer portal at `https://developers.altovo.io`. Where a requirement says "verify on the developer portal", the shape is confirmed there and against the staging API before coding.

Out of scope: `POST /api/session` and `GET /api/health` (brief 01); every `/api/stays*` route and the cart, travelers, contact and prebook calls (brief 06), except that `PartnerClient` must be able to send the `X-Shopping-Id` and `X-Vertical` headers; booking, payment and cancel (phase 2). No KV store is used for content.

Constraints from workspace steering that apply to every requirement below:
- Only `worker/partner/` knows partner paths, headers and response shapes. Routes call `PartnerClient` methods.
- Schemas shared with the SPA live in `shared/`. Partner response schemas live in `worker/partner/`.
- Only the Cache API is used for caching. No KV, D1, R2 or Queues.
- Tests run with `FIXTURE_MODE="true"` and never call the live partner API. Clock and randomness are injected.
- Fixtures are hand-written with invented data. No real hotel brands, no recorded live responses.
- Partner text is untrusted and rendered as text, never as HTML.
- Logs carry route, status, duration and correlation id only, never bodies.

## Glossary

- **Partner_API**: The Altovo Partner API, reached server to server from the Worker.
- **Partner_Client**: The module in `worker/partner/` that sends every request to the Partner_API and parses its responses.
- **Proxy**: The set of Worker routes under `/api/` described in this document, together with the Partner_Client.
- **Partner_Key**: The secret `PARTNER_API_KEY` used to authenticate to the Partner_API.
- **Envelope**: The partner response wrapper of the form `{"data": ...}`.
- **Partner_Error**: The flat partner error object with fields `errorId`, `httpStatus`, `message`, `context` and `correlationId`.
- **Api_Error**: The error body the Proxy returns to the browser, carrying a code from the list in `api-contract.md`, a guest-safe message and optionally `retryAfter` and `correlationId`.
- **Error_Mapper**: The module that converts a Partner_Error, a timeout or a network failure into an Api_Error.
- **Supported_Currencies**: The allowlist constant `SUPPORTED_CURRENCIES` of currency codes the Proxy accepts.
- **Default_Currency**: The constant `DEFAULT_CURRENCY`, with value USD.
- **Place**: A destination suggestion with an id, a name and a `locationType` of `place_id`, `city_code` or `airport_code`. Night Desk searches destinations, never a single property.
- **Search_Request**: The validated browser request to search hotels, with location, dates, rooms, paging, sort and filter.
- **Search_Page**: The normalized search response with `searchId`, `progress`, results, paging data and `ignoredFilters`.
- **Hotel_Summary**: The normalized search result for one hotel.
- **Search_Stream**: The server-sent event response from `POST /api/search/stream`, with frame types `meta`, `results`, `done` and `error`.
- **Property_Content**: The normalized hotel content: name, address, descriptions, amenities, fees, on-site payments and policies.
- **Offer**: A normalized room offer with total price, tax, cancellation steps and rooms.
- **Money**: An object with `amount` as an integer in minor units and a `currency` code.
- **Cache_Layer**: The helpers in `worker/lib/cache.ts` that read and write the Cache API.
- **Stale_Copy**: A cached entry past its 24 hour freshness that is served because the Partner_API is failing.
- **Fixture_Mode**: The state where the `FIXTURE_MODE` variable equals `true` and every partner call is served from `fixtures/partner/`.
- **Fixture_Store**: The module `worker/partner/fixtures.ts` and the JSON files in `fixtures/partner/`.
- **Contract_Script**: The manual script `scripts/contract-live.mjs`, run through `npm run contract:live`.
- **Call_Logger**: The component that writes one structured log line per partner call.
- **OpenAPI_Document**: The JSON document served at `GET /api/openapi.json`, generated from the route schemas.
- **Session_Guard**: The Turnstile-verified signed session cookie check and Rate Limiting binding applied to `/api/*` routes by brief 01.

## Requirements

### Requirement 1: PartnerClient core

**User Story:** As the operator, I want one module to hold the key and speak the partner protocol, so that no other code needs to know how the Partner_API works.

#### Acceptance Criteria

1. WHEN the Partner_Client sends a request to the Partner_API, THE Partner_Client SHALL include the headers `Authorization: Bearer <Partner_Key>`, `User-Agent: NightDesk/<version> (+https://nightdesk.09-09-09.com)`, `Accept: application/json` and `X-Currency`.
2. WHEN a route supplies a `currency` input that is in Supported_Currencies, THE Partner_Client SHALL send that currency in `X-Currency`.
3. WHEN a route supplies no `currency` input, or a `currency` input that is not in Supported_Currencies, THE Partner_Client SHALL send Default_Currency in `X-Currency` and SHALL NOT reject the call.
4. WHEN the Partner_API returns a successful response, THE Partner_Client SHALL unwrap the Envelope and return only the `data` value to the calling route.
5. IF a successful Partner_API response body is not valid JSON or does not contain an Envelope with a `data` value, THEN THE Partner_Client SHALL return an error that maps to the `partner_contract` code, without retrying and without exposing the raw body.
6. THE Partner_Client SHALL apply a timeout of 10 seconds to places, property content and property image calls.
7. THE Partner_Client SHALL apply a timeout of 20 seconds to search and room offer calls.
8. IF a call exceeds its timeout, THEN THE Partner_Client SHALL abort the upstream request and return an error that maps to the `partner_timeout` code.
9. WHILE a Search_Stream upstream connection is open, THE Partner_Client SHALL treat 30 seconds without a received frame as an idle timeout, close the upstream connection, and return an error that maps to the `partner_timeout` code.
10. IF `PARTNER_API_BASE_URL` does not start with `https://`, THEN THE Proxy SHALL make no Partner_API call and SHALL respond 500 with code `internal`.
11. WHEN a GET call fails with status 502, 503 or 504 or with a network error, THE Partner_Client SHALL retry the call once after 250 ms, and SHALL return the outcome of the retry whether it succeeds or fails.
12. IF a call is a POST or the partner response status is 429, THEN THE Partner_Client SHALL return the first outcome without a retry.
13. WHERE a caller supplies a shopping id and a vertical, THE Partner_Client SHALL send them as `X-Shopping-Id` and `X-Vertical` headers.
14. THE Proxy SHALL exclude the Partner_Key, the `Authorization` header and raw partner error bodies from every response and every log line.

### Requirement 2: Error mapping

**User Story:** As the SPA, I want one error vocabulary whatever the Partner_API does, so that the interface can show a clear recovery path for each failure.

#### Acceptance Criteria

1. WHEN the Partner_API returns a Partner_Error, THE Error_Mapper SHALL produce an Api_Error whose status and code follow the error table in this requirement and whose `correlationId` equals the partner `correlationId`.
2. IF the Partner_Error carries no `correlationId`, THEN THE Error_Mapper SHALL produce an Api_Error with a newly generated `correlationId` that is a non-empty string of at most 64 characters.
3. WHEN the Partner_API returns status 400, THE Error_Mapper SHALL produce status 400 with code `invalid_request`.
4. WHEN the Partner_API returns status 404, THE Error_Mapper SHALL produce status 404 with code `not_found`.
5. WHEN the Partner_API reports a search as unknown or expired, THE Error_Mapper SHALL produce status 410 with code `search_expired`.
6. WHEN the Partner_API returns status 429 with a `Retry-After` value that is an integer from 1 to 3600 seconds, THE Error_Mapper SHALL produce status 429 with code `rate_limited` and copy that value to both the `Retry-After` response header and the `retryAfter` field.
7. IF the Partner_API returns status 429 without a `Retry-After` header, or with a `Retry-After` value that is not an integer from 1 to 3600, THEN THE Error_Mapper SHALL produce status 429 with code `rate_limited` and use 10 seconds for both `retryAfter` and the `Retry-After` response header.
8. IF a partner call receives no complete response within the Partner_Client timeout, THEN THE Error_Mapper SHALL produce status 504 with code `partner_timeout`.
9. IF the Partner_API returns status 401 or 403, THEN THE Error_Mapper SHALL produce status 502 with code `partner_unavailable` and a generic guest-safe message, and SHALL write one error-level log entry containing the route, the partner status and the `correlationId` and containing neither the Partner_Key nor the partner message text.
10. IF the Partner_API returns a 5xx status or a network error occurs, THEN THE Error_Mapper SHALL produce status 502 with code `partner_unavailable`.
11. IF the Partner_API returns a response whose shape fails schema validation, THEN THE Error_Mapper SHALL produce status 502 with code `partner_contract`.
12. IF the Partner_API returns a status or error condition not listed in the error table, THEN THE Error_Mapper SHALL produce status 502 with code `partner_unavailable`.
13. THE Error_Mapper SHALL write its own guest-safe `message` of 1 to 200 characters for each Api_Error code, and SHALL NOT include the Partner_Key, partner message text, partner field names or stack traces in any Api_Error field.
14. FOR ALL partner error objects and statuses, THE Error_Mapper SHALL produce exactly one code from the Api_Error code list in `api-contract.md`, a status matching the error table, and a message containing no substring of the partner message of 8 or more characters (property P03.2).

The error table:

| Partner condition | Status | Code |
|---|---|---|
| 400 validation | 400 | `invalid_request` |
| 404 | 404 | `not_found` |
| Search unknown or expired | 410 | `search_expired` |
| 429 | 429 | `rate_limited` |
| 401 or 403 | 502 | `partner_unavailable` |
| 5xx or network | 502 | `partner_unavailable` |
| Timeout | 504 | `partner_timeout` |
| Unexpected shape | 502 | `partner_contract` |
| Any other status or condition | 502 | `partner_unavailable` |

### Requirement 3: Schemas, validation and OpenAPI

**User Story:** As Kiro, I want the API contract generated from the same schemas that validate requests, so that the SPA client, the Worker and the documentation cannot drift apart.

#### Acceptance Criteria

1. THE Proxy SHALL define exactly one Zod request schema and exactly one Zod response schema, both located in `shared/`, for every `/api/` route owned by this feature.
2. THE Proxy SHALL derive every TypeScript request and response type used by the Worker and by the SPA client from those Zod schemas, with zero hand-written duplicates of those types, and `npm run typecheck` SHALL report zero errors.
3. IF a route input fails validation, THEN THE Proxy SHALL respond 400 with code `invalid_request` and a message that names the path of the first failing field in schema order, SHALL NOT echo the rejected value, and SHALL leave stay state unchanged.
4. THE Partner_Client SHALL parse partner responses with tolerant schemas in `worker/partner/schemas.ts` that ignore unknown fields, require only the fields Night Desk uses, and never strip or reject a response solely because it carries extra fields.
5. IF a partner response is missing a required field or a required field has the wrong type, THEN THE Proxy SHALL respond 502 with code `partner_contract`, SHALL log only the route, the failing field path and the correlation id, and SHALL NOT include the payload, the Partner_Key or raw upstream text in the log or in the response body.
6. WHEN `GET /api/openapi.json` is called, THE Proxy SHALL return an OpenAPI_Document with a 200 response, a JSON content type and a body that lists every `/api/` route owned by this feature with its method, request schema and response schema, all generated from the same Zod schemas as criteria 1 and 2.
7. IF a request to a write route contains a field not defined in that route's request schema, THEN THE Proxy SHALL respond 400 with code `invalid_request`, SHALL name the unknown field in the message, and SHALL NOT process any part of the request.
8. FOR ALL valid partner envelopes generated from the partner schemas, THE Proxy SHALL normalize them without throwing, and the normalized result SHALL parse successfully with the route response schema (property P03.1).
9. FOR ALL Hotel_Summary and Offer values returned by the Proxy, THE Proxy SHALL carry every money amount as an integer number of minor units, SHALL set each Offer `refundable` to the negation of the partner non-refundable flag, and SHALL preserve the room `idx` values in the same order as in the partner response (property P03.4).
10. WHEN the Proxy builds the OpenAPI_Document, THE Proxy SHALL produce a document that is byte-identical across two consecutive builds from the same schemas.

### Requirement 4: Places

**User Story:** As a guest, I want destination suggestions while I type, so that I can pick a place without knowing its code.

#### Acceptance Criteria

1. WHEN `GET /api/places?q=` is called with `q` of 3 to 80 characters after trimming leading and trailing whitespace, THE Proxy SHALL call `GET /hotels/places` and return `{places: Place[]}`, with an empty array when nothing matches. The partner `properties` list is not returned.
2. IF `q` is missing, is shorter than 3 characters, or is longer than 80 characters after trimming, THEN THE Proxy SHALL respond 400 with code `invalid_request` without calling the Partner_API.
3. THE Proxy SHALL translate each partner place `type` into a search `locationType` of `place_id`, `city_code` or `airport_code` on the server, using the mapping confirmed on the developer portal: `airport` with a code becomes `airport_code`, `city` or `multi_city_vicinity` with a code becomes `city_code`, and every other type, including types the mapping does not name, becomes `place_id`.
4. IF a partner place row has type `property`, or is an `airport` without a code, THEN THE Proxy SHALL omit that row from the response and still return the remaining rows (property P03.20).
5. WHEN a places call to the Partner_API succeeds, THE Cache_Layer SHALL store the response for 1 hour (3600 seconds) keyed on the trimmed, lowercased query and the language `en-US`.
6. WHEN a places request has a cached response younger than 1 hour for its key, THE Proxy SHALL return the cached response without calling the Partner_API.
7. IF the Partner_API call fails or does not answer within 10 seconds, THEN THE Proxy SHALL respond with the matching error code from the Api_Error code list, SHALL NOT store anything in the Cache_Layer for that query, and SHALL NOT include the Partner_Key or raw upstream text in the response.

### Requirement 5: Search (single page)

**User Story:** As a guest, I want to search hotels for my dates and party, so that I see priced results.

#### Acceptance Criteria

1. WHEN `POST /api/search` receives a valid Search_Request, THE Proxy SHALL call `POST /hotels/search` with `location_id`, `location_type`, `check_in_date`, `check_out_date`, `rooms`, `page`, `per_page`, `sort` and `filter`, and return a Search_Page containing the Hotel_Summary list, the `progress` value, the page number and `ignoredFilters`.
2. IF check-in is earlier than the current calendar date in the westernmost time zone in use (UTC-12), so that a check-in on the guest's own local today is accepted in every time zone, THEN THE Proxy SHALL reject the Search_Request with code `invalid_request`, SHALL NOT call the Partner_API, and SHALL NOT create or modify any stay state.
3. IF check-out is not after check-in, or the stay exceeds 30 nights, THEN THE Proxy SHALL reject the Search_Request with code `invalid_request`, SHALL NOT call the Partner_API, and SHALL NOT create or modify any stay state.
4. IF the Search_Request has fewer than 1 or more than 4 rooms, any room with fewer than 1 or more than 6 adults, any room with more than 4 children, or any child age outside 0 to 17, THEN THE Proxy SHALL reject the Search_Request with code `invalid_request` and SHALL NOT call the Partner_API.
5. IF `perPage` is less than 1 or exceeds 50, or `page` is less than 1, THEN THE Proxy SHALL reject the Search_Request with code `invalid_request` and SHALL NOT call the Partner_API.
6. THE Proxy SHALL pass the partner `progress` value through unchanged, as a number from 0 to 1 inclusive, so the client can repeat the same request while `progress` is below 1.
7. THE Proxy SHALL normalize each result to a Hotel_Summary and omit supplier fields.
8. WHEN the Partner_API reports `ignored_filters`, THE Proxy SHALL return them as `ignoredFilters`, and WHEN the Partner_API reports none, THE Proxy SHALL return `ignoredFilters` as an empty list.
9. THE Proxy SHALL send `Cache-Control: no-store` on every search response, including error responses, and SHALL NOT store them in the Cache_Layer.
10. THE Proxy SHALL convert the partner coordinate pair `[lon, lat]` into `{lat, lon}` in each Hotel_Summary, with `lat` taken from the second element and `lon` from the first.
11. FOR ALL Search_Requests, THE validator SHALL accept the request if and only if every date, night, room, adult, child, child age, `perPage` and `page` rule above holds (property P03.3).
12. FOR ALL Search_Requests the client builds, THE Proxy SHALL treat check-out as strictly after check-in.
13. IF the Partner_API call fails or times out, THEN THE Proxy SHALL return a single code from the Api_Error code list, SHALL NOT include the Partner_Key or raw upstream text in the response, and SHALL leave the client free to repeat the same request.
14. IF the Partner_API returns an empty result list with `progress` equal to 1, THEN THE Proxy SHALL return a Search_Page with zero Hotel_Summary entries and a success response.
15. THE Search_Request `filter.priceMax` SHALL be the highest price for the whole stay, all rooms together, in major units of the search currency, and THE Proxy SHALL send it to the Partner_API unchanged under the partner filter key `priceMax` (property P03.21).
16. THE Search_Request `location.type` SHALL be `place_id`, `city_code` or `airport_code`; IF it is any other value, including `property_id`, THEN THE Proxy SHALL reject the request with code `invalid_request` and SHALL NOT call the Partner_API.
17. THE Proxy SHALL label every search and stream amount with the currency the Partner_API reports (`currency` on the search response or on the stream `meta` frame) when it is a three-letter code, and with the requested currency only when the Partner_API reports none (property P03.22).

### Requirement 6: Search stream

**User Story:** As a guest, I want results to arrive as they are found, so that the VACANCY sign shows real search progress.

#### Acceptance Criteria

1. WHEN `POST /api/search/stream` receives a valid Search_Request, THE Proxy SHALL call `POST /hotels/search/stream` and respond with `Content-Type: text/event-stream` and `Cache-Control: no-store`, and SHALL forward each upstream chunk to the browser without waiting for later chunks.
2. THE Proxy SHALL forward the frame types `meta`, `results`, `done` and `error`, using the payload shapes confirmed on the developer portal.
3. IF the Partner_API sends a frame whose type is not `meta`, `results`, `done` or `error`, THEN THE Proxy SHALL drop that frame, keep the stream open, and continue forwarding later frames.
4. WHEN a `results` frame arrives, THE Proxy SHALL normalize each hotel payload in it to a Hotel_Summary value and include `progress` where the Partner_API provides it.
5. IF a hotel payload in a `results` frame fails schema validation, THEN THE Proxy SHALL omit that hotel from the forwarded frame, forward the remaining valid hotels, and keep the stream open.
6. WHEN a partner frame arrives, THE Proxy SHALL forward it to the browser within 50 ms of receipt.
7. WHILE the Search_Stream is open and no frame has been sent for 15 seconds, THE Proxy SHALL send an SSE comment line as a heartbeat, and SHALL repeat it after every further 15 seconds without a frame.
8. WHEN the browser disconnects, THE Proxy SHALL abort the upstream partner request within 1 second and send no further frames.
9. IF the upstream fails before the first frame is sent, THEN THE Proxy SHALL respond with a JSON Api_Error and no event stream, so the client can fall back to `POST /api/search`.
   The first frame is the first complete upstream frame of type `meta`, `results` or `done`. Comment lines and frames of other types do not count. IF an `error` frame, the end of the stream, or a 30 second wait comes before the first frame, THEN THE Proxy SHALL respond with the JSON Api_Error for that failure and open no event stream.
10. IF the upstream fails, or sends no data for 30 seconds, after the first frame is sent, THEN THE Proxy SHALL emit exactly one `error` frame carrying an Api_Error, abort the upstream request, and close the stream. Heartbeat comment lines sent by the Proxy do not count as upstream data.
11. WHEN the Partner_API sends a `done` frame, THE Proxy SHALL forward it and then close the stream.
12. FOR ALL non-decreasing sequences of partner `progress` values, THE Proxy SHALL forward `progress` values that are non-decreasing, so that the count of lit letters on the VACANCY sign is monotonic.

### Requirement 7: Property content

**User Story:** As a guest, I want the hotel page to load fast and keep working during a short partner outage, so that I can read about a hotel before choosing a room.

#### Acceptance Criteria

1. WHEN `GET /api/properties/:id` is called with a property id and language, THE Proxy SHALL return a Property_Content built from `GET /hotels/properties/{id}`.
2. WHEN a property content call to the Partner_API succeeds, THE Cache_Layer SHALL store the result for 24 hours keyed on property id and language, together with the partner `ETag`.
3. WHEN a cached property entry is older than 24 hours, THE Proxy SHALL revalidate it with `If-None-Match` using the stored `ETag`.
4. WHEN revalidation returns 304 Not Modified, THE Cache_Layer SHALL keep the cached content and store it again for a new 24-hour period, and THE Proxy SHALL serve it without the `X-Night-Desk-Stale` header.
5. IF revalidation fails with a timeout or a 5xx status and a cached copy younger than 7 days exists, THEN THE Proxy SHALL serve the Stale_Copy with the header `X-Night-Desk-Stale: 1`.
6. IF revalidation or a first fetch fails with a timeout or a 5xx status and no cached copy younger than 7 days exists, THEN THE Proxy SHALL respond with the matching error code from the Api_Error code list, and SHALL NOT include the Partner_Key or raw upstream text in the response.
7. WHILE the Partner_API answers a property request successfully, THE Proxy SHALL serve fresh content and no Stale_Copy, and SHALL omit the `X-Night-Desk-Stale` header.
8. FOR ALL sequences of fetches with arbitrary partner outcomes and clock advances, THE Cache_Layer SHALL never serve content older than 7 days and never serve a Stale_Copy when the partner answered successfully (property P03.6).
9. THE Proxy SHALL convert every description, policy and fee text to plain text with markup stripped and cap each at 4000 characters.
10. FOR ALL input texts, THE sanitizer SHALL produce output with no `<` followed by a tag name and a length no greater than 4000 characters (property P03.5).
11. IF the Partner_API reports the property as not found, THEN THE Proxy SHALL respond 404 with code `not_found` and SHALL NOT store a cache entry for that property id.
12. THE Proxy SHALL return property fees as `{mandatory: string[], optional: string[]}`, one plain-text line per partner list item, paragraph or line, and on-site payment as `{currency, types}`, where `currency` is the partner `onsite_payments.currency` as an upper-case three-letter code or null. The partner sends fees as text only, so THE Proxy SHALL NOT derive fee amounts from that text (property P03.24).
12. WHEN a Property_Content is returned, THE Proxy SHALL return coordinates as `{lat, lon}` with lat in -90 to 90 and lon in -180 to 180, and SHALL return fees and on-site payments as separate lists, each list being empty rather than absent when the partner supplies none.

### Requirement 8: Property images

**User Story:** As a guest, I want to page through hotel photos, so that I can judge the property.

#### Acceptance Criteria

1. WHEN `GET /api/properties/:id/images?page=&perPage=` is called with an integer `page` of 1 or more and an integer `perPage` from 1 to 50, THE Proxy SHALL return `{images, hasMore, totalCount}` from `GET /hotels/properties/{id}/images`, with `images` in the order the Partner_API returned them and at most `perPage` entries.
2. IF `page` or `perPage` is not an integer, `page` is below 1, `perPage` is below 1, or `perPage` is above 50, THEN THE Proxy SHALL respond 400 with code `invalid_request` and SHALL NOT call the Partner_API.
3. WHEN an images call to the Partner_API succeeds, THE Cache_Layer SHALL store the page for 24 hours keyed on property id, page, `perPage` and language, and SHALL serve a repeat request with the same key within those 24 hours without calling the Partner_API.
4. IF an image has any URL that does not start with `https://`, THEN THE Proxy SHALL omit that image from the response and SHALL return `hasMore` and `totalCount` exactly as the Partner_API reported them.
5. THE Proxy SHALL convert each image caption to plain text by removing all markup and decoding HTML entities, and SHALL truncate any caption longer than 200 characters to its first 200 characters.
6. IF the Partner_API reports the property as not found, THEN THE Proxy SHALL respond 404 with code `not_found` and SHALL NOT cache the result.
7. IF the Partner_API call fails for any reason other than not found, including timeout, rate limiting or an error response, THEN THE Proxy SHALL respond with the matching error code from the Api_Error code list, SHALL NOT include the Partner_Key or raw upstream text in the response, and SHALL NOT cache the result.
8. WHEN the requested page lies beyond the last page or the property has no images, THE Proxy SHALL return an empty `images` array, `hasMore` set to `false`, and the Partner_API's `totalCount` (0 when the property has no images).

### Requirement 9: Room offers

**User Story:** As a guest, I want live room offers for one hotel in my search, so that I see the real price and cancellation terms before I choose.

#### Acceptance Criteria

1. WHEN `GET /api/search/:searchId/rooms?propertyId=` is called with a non-empty `propertyId` of at most 128 characters, THE Proxy SHALL call `GET /hotels/search/{search_id}/rooms?hotel_id=` and return `{offers: Offer[], boardLabels}`.
2. THE Proxy SHALL normalize each partner offer to an Offer, set `refundable` to the negation of the partner `non_refundable` flag, and keep each room `idx` unchanged from the partner value.
3. THE Proxy SHALL convert each partner cancellation entry into a CancellationStep with `from`, `to` (null when the partner gives no end, or an empty one) and a Money fee, where each Money value is an integer amount in minor units with a currency code, and THE Proxy SHALL return the steps of one Offer ordered by `from` ascending.
4. THE Proxy SHALL send `Cache-Control: no-store` on room offer responses and SHALL NOT store offers in the Cache_Layer.
5. IF the Partner_API reports the search as unknown or expired, THEN THE Proxy SHALL respond 410 with code `search_expired` and SHALL NOT return any offers.
6. IF `propertyId` is missing, empty, or longer than 128 characters, THEN THE Proxy SHALL respond 400 with code `invalid_request` and SHALL NOT call the Partner_API.
7. FOR ALL request sequences, THE Cache_Layer SHALL receive writes only for places, property content and property image responses (property P03.7).
8. IF the Partner_API returns zero offers for the hotel, THEN THE Proxy SHALL respond with `offers` as an empty array and the same response headers as a non-empty result.
9. IF the Partner_API call fails for any reason other than an unknown or expired search, or if a partner offer fails schema validation, THEN THE Proxy SHALL respond with exactly one code from the Api_Error code list, and the response SHALL NOT contain the Partner_Key or raw upstream text.
10. THE Proxy SHALL bind every `searchId` it returns (from `POST /api/search` and the stream `meta` frame) to the session that ran the search, and IF the rooms route receives a `searchId` that was not issued to the current session, THEN THE Proxy SHALL respond 410 with code `search_expired` and SHALL NOT call the Partner_API (property P03.18).
11. THE Proxy SHALL label room offer amounts with the currency it sent as `X-Currency`, because the rooms response carries no currency of its own and the portal states its amounts are in the request currency.

### Requirement 10: Caching behavior

**User Story:** As the operator, I want caching to protect the shared partner rate limit without risking stale prices, so that all visitors stay within the one partner key's budget.

#### Acceptance Criteria

1. THE Cache_Layer SHALL use only the Cache API and no KV, D1, R2 or Queues store.
2. WHEN two requests differ only in query parameter order or in letter case of the query text, THE Cache_Layer SHALL produce the same cache key.
3. WHEN two requests differ in at least one of check-in date, check-out date, number of adults, number of children, children's ages, number of rooms or currency, THE Cache_Layer SHALL produce different cache keys.
4. THE Proxy SHALL make no more than 2 partner calls for any single browser request, counting retries as calls.
5. THE Proxy SHALL exclude guest details (names, email address, phone number and postal address) from every cache entry, including cache keys.
6. FOR ALL pairs of cache-key inputs, THE Cache_Layer SHALL produce equal keys if and only if the inputs differ only in parameter order or letter case of the query text.
7. THE Cache_Layer SHALL NOT store room offers, prices, cancellation terms or stay responses, so that every price shown to a visitor comes from a partner response fetched for that visitor's request.
8. WHEN a cached hotel content entry is older than 24 hours, THE Cache_Layer SHALL revalidate it with the partner before serving it.
9. IF a cache read or write fails, THEN THE Proxy SHALL serve the request from a direct partner call within the limit in criterion 4 and SHALL NOT return an error to the browser solely because of the cache failure.

### Requirement 11: Fixture mode

**User Story:** As the entrant, I want tests and an outage fallback that need no partner, so that CI is deterministic and the demo never depends on live inventory.

#### Acceptance Criteria

1. WHILE Fixture_Mode is on, THE Fixture_Store SHALL serve every partner call from JSON files in `fixtures/partner/`, shaped as partner Envelopes so the same parsing path runs.
2. THE Fixture_Store SHALL ship fixtures made only of invented people, invented hotels and invented data, with no real hotel brand names, real personal data, real booking codes, supplier references or correlation ids.
3. THE Fixture_Store SHALL include at least 3 destinations with results, 1 destination with zero results, 8 hotels, and 3 offers per hotel, of which at least 1 per hotel is non-refundable.
4. THE Fixture_Store SHALL include one search stream script of at least 4 frames and one error fixture each for rate limited (429) and upstream failure (500).
5. THE Fixture_Store SHALL name every fixture file `<endpoint>.<case>.json`, in lowercase kebab-case for the endpoint and case parts.
6. WHILE Fixture_Mode is on, THE Proxy SHALL add the response header `X-Night-Desk-Fixture: 1` to every response served from fixtures.
7. WHILE Fixture_Mode is on, THE Proxy SHALL emit Search_Stream frames 400 ms apart, with a tolerance of plus or minus 50 ms, measured with an injected clock in tests.
8. WHEN a request uses a reserved destination id, THE Fixture_Store SHALL serve the matching 429 or 500 error fixture instead of search results, and THE Proxy SHALL map it to the same error code the live path would return.
9. IF a request uses a destination id that is not reserved, THEN THE Fixture_Store SHALL serve a non-error fixture.
10. WHEN any test runs, THE test suite SHALL run with `FIXTURE_MODE` equal to `true` and make no live partner call.
11. IF Fixture_Mode is on and a request needs a fixture file that does not exist, THEN THE Fixture_Store SHALL return an error indicating the fixture is missing, SHALL NOT fall back to a live partner call, and SHALL NOT include the Partner_Key or raw upstream text in the response.
12. IF `FIXTURE_MODE` is set to any value other than `true` while a test runs, THEN THE test suite SHALL fail before making any partner call and SHALL report that fixture mode is required.
13. WHEN the Fixture_Store serves property content, images or room offers for a hotel listed in `search.complete.json`, THE Fixture_Store SHALL use that hotel's own name, stars, address, coordinates and image paths and offer ids unique to that hotel, and the first offer's total SHALL equal that hotel's search total, with the other offers, taxes and cancellation fees keeping their ratio to it (property P03.26).

### Requirement 12: Contract tests and logging

**User Story:** As the entrant, I want drift between fixtures, schemas and the live API to be visible, so that I find a partner change before the demo does.

#### Acceptance Criteria

1. WHEN `npm test` runs, THE test suite SHALL parse every fixture file with the partner schemas and compare the normalized output of each fixture with its stored snapshot.
2. IF a fixture fails to parse with its partner schema, THEN THE test suite SHALL fail that test and report the fixture file name and the path of each field that failed validation.
3. IF a normalized fixture output differs from its stored snapshot, THEN THE test suite SHALL fail that test and SHALL leave the stored snapshot unchanged.
4. WHEN `npm run contract:live` is run and the Partner_Key is present in the local environment, THE Contract_Script SHALL call places, search and rooms once each on the partner staging API and report every schema mismatch by field path.
5. WHEN `npm run contract:live` finishes, THE Contract_Script SHALL exit with code 0 if no schema mismatch was found, and with a non-zero code if any mismatch was found or any call failed.
6. IF the Partner_Key is absent from the local environment, THEN THE Contract_Script SHALL make no partner call, print a message stating that the key is missing, and exit with a non-zero code.
7. IF a call made by `npm run contract:live` fails with a network error, a timeout after 10 seconds, or a non-success response, THEN THE Contract_Script SHALL report which of places, search or rooms failed, SHALL continue with the remaining calls, and SHALL exit with a non-zero code.
8. THE Contract_Script SHALL write no partner response data to disk and SHALL print no response values, only field paths and schema error kinds.
9. WHEN `npm run contract:live` runs, THE Contract_Script SHALL read the Partner_Key from the local environment and not from a committed file, and SHALL NOT print the key.
10. WHEN a partner call completes, whether it succeeds or fails, THE Call_Logger SHALL write exactly one structured log line containing route name, status, duration in milliseconds and correlation id.
11. THE Call_Logger SHALL exclude request and response bodies, query strings, and the Partner_Key from every log line.
12. THE Proxy SHALL include no guest details (names, email, phone, address) in any log line, including log lines written for failed calls.

### Requirement 13: Access control and response safety

**User Story:** As the operator, I want every proxy route to sit behind the shared abuse controls, so that one visitor cannot exhaust the shared partner key.

#### Acceptance Criteria

1. WHEN a request reaches any route in this feature except `GET /api/openapi.json`, THE Session_Guard SHALL verify the signed session cookie before the Proxy makes any call to the Partner_API.
2. IF the session cookie is missing, has an invalid signature, or has expired, THEN THE Session_Guard SHALL reject the request with an error indicating that a session is required, THE Proxy SHALL make zero calls to the Partner_API for that request, and THE Proxy SHALL leave any existing stay data unchanged.
3. WHEN a request with a valid session reaches a search or stream route, THE Proxy SHALL apply the Rate Limiting binding keyed on the session id and not on the client IP address.
4. IF the Rate Limiting binding denies a search or stream request, THEN THE Proxy SHALL reject the request with an error indicating the rate limit was reached and the number of whole seconds to wait before retrying, THE Proxy SHALL make zero calls to the Partner_API for that request, and THE Proxy SHALL leave the visitor's other sessions and any existing stay data unaffected.
5. THE Proxy SHALL return partner text such as hotel names, descriptions and policies as JSON string values, so that the SPA renders them as text and never as HTML.
6. THE Proxy SHALL include in each response only the normalized fields defined for that route, SHALL omit every other field of the Partner_API response, and SHALL NOT include the Partner_Key or any raw Partner_API response body.
7. IF a Partner_API response fails validation against the expected schema, THEN THE Proxy SHALL return an error with code `partner_contract`, SHALL NOT forward any part of the invalid response body to the browser, and SHALL NOT include the Partner_Key or raw upstream text in the error.
8. THE Proxy SHALL send `Cache-Control: no-store` on every error response under `/api/`, including 401 `session_required`, 404 `not_found`, 429 `rate_limited` from the Rate Limiting binding and 500 `internal`, so that no browser or intermediate cache keeps an error (property P03.25).

### Requirement 14: Performance

**User Story:** As a guest, I want pages and results to feel fast, so that the theme never slows the booking.

#### Acceptance Criteria

1. THE Proxy SHALL use no more than 20 ms of Worker CPU time per request, measured at the 95th percentile over a window of at least 1,000 requests and excluding time spent waiting for the Partner_API.
2. WHEN a property content or image response is served from the Cache_Layer, THE Proxy SHALL send the first byte of the response in under 100 ms, measured at the 95th percentile at the edge from request receipt.
3. WHEN a partner stream frame arrives, THE Proxy SHALL forward the frame to the client within 50 ms of its arrival, measured at the 95th percentile.
4. IF a cached response is not available in the Cache_Layer, THEN THE Proxy SHALL fetch the content from the Partner_API and serve it, and THE Proxy SHALL NOT apply the 100 ms limit from criterion 2 to that response.
5. WHILE a partner stream is open, THE Proxy SHALL forward frames in the order received and SHALL NOT hold a frame back to batch it with later frames.
6. IF a request exceeds the 20 ms CPU limit, THEN THE Proxy SHALL complete the request unchanged and record the route, duration and correlation id, without recording request or response bodies.

### Requirement 15: Property tests and verification

**User Story:** As the entrant, I want the correctness properties kept as executable tests, so that the Kiro usage is visible as evidence.

#### Acceptance Criteria

1. THE test suite SHALL include exactly one fast-check property test for each of the properties P03.1 to P03.7 as defined in Requirements 2, 3, 5, 7 and 9, with the property identifier in the test title and each test running at least 100 generated cases.
2. WHEN a fast-check run fails, THE test suite SHALL record the failing seed and the shrunk counterexample as a permanent regression case that runs on every later test run.
3. THE test suite SHALL supply the current time and all random values from injected sources, so that two runs with the same seed produce identical results.
4. WHEN a spec task for this feature is marked complete, THE test suite and `npm run typecheck` SHALL both finish with zero failing tests and zero type errors.
5. THE test suite SHALL cover the success path and every error path of the route behaviors in Requirements 4 to 9 in the Workers runtime in Fixture_Mode.
6. IF a test attempts a network call to the live partner API, THEN THE test suite SHALL fail that test and report the attempted call.
7. IF a test fails, THEN THE test suite SHALL keep the test unchanged, with no deletion, skipping or weakened assertion, until the code under test is fixed or the owner approves the change.