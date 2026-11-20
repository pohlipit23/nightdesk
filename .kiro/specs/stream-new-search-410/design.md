# Bugfix Design

## Root cause

`postSearchStream` calls `guarded(c, "search_stream", run, { searchContext: true })`. The option marks the partner failure as "about an existing search", and `mapPartnerFailure` then maps HTTP 400, 404, 410 and 422 to 410 `search_expired`. The stream body has no `searchId`, so the option is wrong for this route. The rooms route is the only caller that names a `searchId`, and it sets the flag in `partner-client.ts` (`rooms`, `searchContext: true`) and in the fixture client.

## Fix

Remove `{ searchContext: true }` from `postSearchStream`. No change to `mapPartnerFailure`: the mapping is correct for rooms. The stream now maps like `POST /api/search`, which does not pass the option either.

A future call that continues a search (for example a stream that resumes a `searchId`) must pass `searchContext: true`. Nothing in the current route table does.

## Tests

- Route-level property P03.14: for any partner HTTP status from 100 to 599 and any retry header, the stream route and `POST /api/search` return the same status and error code, and the stream route never returns `search_expired`.
- Example tests for 400 and 404 on a fresh stream (1.1, 1.2).
- Existing tests keep covering rooms 410 (3.1), the stream upstream failure (3.2) and the success path (3.3).
- The test is written first and must fail against the current code.
