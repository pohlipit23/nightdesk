# Implementation Plan: Stream 410 on a new search

- [x] 1. Write the regression tests first
  - Add `worker/routes/search-stream.test.ts` with examples for 400 and 404 and the property P03.14. Confirm it fails on the current code.
  - _Requirements: 1.1, 1.2, 1.3, 2.1_
- [x] 2. Remove `searchContext: true` from `postSearchStream`
  - _Requirements: 2.1, 2.2_
- [x] 3. Check unchanged behavior
  - Run `npm run test:worker`. The rooms 410 test and stream tests still pass.
  - _Requirements: 3.1, 3.2, 3.3, 3.4_
- [x] 4. Tick follow-up F1 in `.kiro/specs/partner-proxy/tasks.md`, update `status.md` and the Kiro log
