# Bugfix Requirements Document

## Introduction

`POST /api/search/stream` starts a new search. When the partner answers that call with 400 or 404, the Worker returns 410 `search_expired`. A guest then sees "these prices have expired" for a search that never existed. `POST /api/search` maps the same partner answers to 400 `invalid_request` and 404 `not_found`. This is finding 03(a) of the 2026-11-20 audit, under partner-proxy requirements R2.3, R2.4 and R6.

Cause: `worker/routes/search-stream.ts` passes `{ searchContext: true }` to `guarded`. `mapPartnerFailure` in `worker/partner/errors.ts` turns an HTTP 400, 404, 410 or 422 with `searchContext` into 410 `search_expired`. That flag is only meaningful for a call that names an existing `searchId`. The stream request carries no `searchId`, so it can never be an expired search.

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN the partner answers `POST /api/search/stream` with status 400, THEN the Proxy responds 410 `search_expired` instead of 400 `invalid_request`.
1.2 WHEN the partner answers `POST /api/search/stream` with status 404, THEN the Proxy responds 410 `search_expired` instead of 404 `not_found`.
1.3 WHEN the partner answers `POST /api/search/stream` with status 410 or 422, THEN the Proxy responds 410 `search_expired`, where `POST /api/search` responds 502 `partner_unavailable`.

### Expected Behavior (Correct)

2.1 WHEN the partner answers a fresh `POST /api/search/stream` with any failure, THEN the Proxy SHALL respond with the same status and code that `POST /api/search` gives for the same partner failure (R2.3, R2.4, R2.12).
2.2 THE Proxy SHALL return `search_expired` only for a call that continues an existing `searchId`. Today that is `GET /api/search/:searchId/rooms`.

### Unchanged Behavior (Regression Prevention)

3.1 WHEN the partner reports the `searchId` of a rooms call as unknown or expired, THEN the Proxy SHALL CONTINUE TO respond 410 `search_expired` (R5.5).
3.2 WHEN a stream fails before its first frame with 429, 5xx, a timeout or a network error, THEN the Proxy SHALL CONTINUE TO respond with the same mapped JSON error as before.
3.3 WHEN a stream succeeds, THEN the Proxy SHALL CONTINUE TO send the frames in order and close after `done`.
3.4 Error responses SHALL CONTINUE TO carry `Cache-Control: no-store` and never contain partner text or the partner key.
