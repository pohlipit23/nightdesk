# Implementation Plan: Foundation

## Overview

Build the Night Desk scaffold in dependency order: repo and config, shared error types, Worker core (session, rate limit, errors, routes), SPA shell and API client, test stack, CI and deploy. Every task keeps `src/theme/` untouched. Before writing config in task 2, confirm the Wrangler keys, Cloudflare Vite plugin, Rate Limiting binding and Vitest integration details against the Cloudflare docs MCP (design lists the findings so far). All scripts must run in PowerShell and on Linux CI.

## Tasks

- [x] 1. Scaffold the repository
  - [x] 1.1 Create `LICENSE` (MIT), `README.md` with Setup, Scripts, Environment, Architecture (link to `docs/handoff/00-plan.md`) and Judge instructions placeholder
    - _Requirements: R01.1.1_
  - [x] 1.2 Create `package.json` with scripts `dev`, `build`, `typecheck`, `lint`, `test`, `e2e`, `deploy` plus aliases `test:worker` and `test:e2e`; install pinned dependencies listed in the design
    - Do not create or touch anything under `src/theme/`
    - _Requirements: R01.1.4, R01.8.1_
  - [x] 1.3 Create `tsconfig.json` project references (`tsconfig.app.json`, `tsconfig.worker.json`, `tsconfig.node.json`) in strict mode, and `eslint.config.js`
    - _Requirements: R01.8.1_
  - [x] 1.4 Extend the existing `.gitignore` with `.dev.vars`, `.env*`, `dist`, `.wrangler`, `test-results`, `playwright-report`; verify `.kiro` is not listed
    - _Requirements: R01.1.3, R01.7.4_
  - [x] 1.5 Create `.dev.vars.example` with all `Env` variable names, empty values, and comments pointing to Cloudflare's Turnstile test keys
    - _Requirements: R01.7.4, R01.3.6_

- [x] 2. Configure Cloudflare and Vite
  - [x] 2.1 Re-confirm config keys with the Cloudflare docs MCP (static assets, Vite plugin, `ratelimits`, `secrets.required`, Vitest plugin), then record the result in `docs/kiro-log.md`
    - _Requirements: R01.2.3, R01.4.1, R01.7.1_
  - [x] 2.2 Write `wrangler.jsonc` per the design: assets with SPA fallback and `run_worker_first: ["/api/*"]`, vars, `secrets.required`, three `ratelimits` bindings, `STAY_SESSION` binding with SQLite migration `v1`, custom domain and `workers_dev: true`
    - _Requirements: R01.2.2, R01.2.3, R01.4.1, R01.4.2, R01.7.1, R01.7.2, R01.7.3, R01.9.3_
  - [x] 2.3 Write `vite.config.ts` with `@vitejs/plugin-react`, `@cloudflare/vite-plugin`, and `define` for `__APP_VERSION__` (`GITHUB_SHA` or `dev`) and the Turnstile site key
    - _Requirements: R01.1.2, R01.9.5_
  - [x] 2.4 Run `wrangler types` and commit the generated type file; confirm `Env` matches the design contract plus `RL_SESSION`
    - _Requirements: R01.7.1_

- [x] 3. Implement shared and Worker core
  - [x] 3.1 Create `shared/errors.ts` with `ApiErrorCode`, `ApiError`, `ApiErrorBody` verbatim from the design
    - _Requirements: R01.5.2_
  - [x] 3.2 Create `worker/lib/paths.ts` with `isApiPath`, `isSearchPath`, `SESSION_EXEMPT`
    - _Requirements: R01.2.1, R01.4.1_
  - [x]* 3.3 Write property test for API path classification
    - **Property 4: API routing is decided by the `/api/` prefix (P01.4)**
    - **Validates: Requirements R01.2.1, R01.2.2**
  - [x] 3.4 Create `worker/lib/errors.ts` with `newCorrelationId`, `errorResponse`, `onError` (logs correlation id and error class only)
    - _Requirements: R01.5.2, R01.5.3_
  - [x]* 3.5 Write property test that any thrown value yields a valid `ApiErrorBody` with a non-empty `correlationId`
    - **Property 3: Errors always use the envelope (P01.3)**
    - **Validates: Requirements R01.5.2**
  - [x] 3.6 Create `worker/lib/session.ts`: `signSession`, `verifySession` (constant-time, 12-hour expiry, 60 s future skew), `newSessionPayload`, `buildCookie`, `sessionGuard`
    - _Requirements: R01.3.1, R01.3.3, R01.3.4_
  - [x]* 3.7 Write property test for sign and verify round trip and single-character tamper rejection
    - **Property 1: Session cookie round trip and tamper rejection (P01.1)**
    - **Validates: Requirements R01.3.3, R01.3.4, R01.8.3**
  - [x]* 3.8 Write property test that cookies older than 12 hours are rejected, with an injected clock, including through the middleware
    - **Property 2: Expired sessions are rejected (P01.2)**
    - **Validates: Requirements R01.3.4**
  - [x] 3.9 Create `worker/lib/turnstile.ts` with `verifyTurnstile` (fail closed on network error, injectable `fetch`)
    - _Requirements: R01.3.1, R01.3.2, R01.3.6_
  - [x] 3.10 Create `worker/lib/rateLimit.ts` with `rateLimit` (session-keyed, `RL_SEARCH` or `RL_GENERAL`), `ipRateLimit` (`RL_SESSION`, `CF-Connecting-IP`), 429 envelope with equal `Retry-After` and `retryAfter`
    - _Requirements: R01.4.1, R01.4.2, R01.4.3_
  - [x] 3.11 Create `worker/routes/health.ts` and `worker/routes/session.ts`
    - Health makes no outbound call and needs no session; session route treats a malformed body as a missing token
    - _Requirements: R01.3.1, R01.3.2, R01.5.1, R01.9.5_
  - [x] 3.12 Create `worker/stay/StaySession.ts` as an empty Durable Object class
    - _Requirements: R01.7.3_
  - [x] 3.13 Create `worker/index.ts` with middleware order: correlation id, session guard, rate limit, routes, `notFound`, `onError`; export `StaySession`
    - _Requirements: R01.2.1, R01.2.4, R01.5.2, R01.5.3_

- [x] 4. Checkpoint: Worker tests
  - Run `npm run typecheck` and `npm test --project worker`; ensure all pass, ask the user if questions arise.

- [x] 5. Worker tests in the Workers runtime
  - [x] 5.1 Configure `vitest.config.ts` with two projects and `cloudflareTest()` for the worker project (`vitest@^4.1`, `@cloudflare/vitest-plugin`), test bindings using Turnstile test keys
    - _Requirements: R01.8.2, R01.3.6_
  - [x]* 5.2 Write session route tests: 204 with cookie attributes; 403 with no cookie for missing, bad and unreachable Turnstile; 429 after 5 requests per IP
    - _Requirements: R01.3.1, R01.3.2, R01.4.2_
  - [x]* 5.3 Write guard and limiter tests: 401 for missing, tampered and expired cookie; exempt paths; 429 envelope and header equality; search routes use `RL_SEARCH`
    - _Requirements: R01.3.4, R01.4.1, R01.4.3_
  - [x]* 5.4 Write routing tests: health body and no outbound `fetch`; unknown `/api/x` with valid cookie returns 404 `not_found`; non-API path returns the SPA fallback; thrown route returns 500 `internal` and the correlation id appears in the log line
    - _Requirements: R01.2.2, R01.2.4, R01.5.1, R01.5.3_

- [x] 6. Implement the SPA shell
  - [x] 6.1 Create `src/main.tsx`, `src/app/App.tsx`, `routes.tsx` with the five routes and lazy placeholder pages in `src/features/{search,property,ledger,payment}/index.tsx`, each with a unique `h1`
    - Import nothing from `src/theme/`
    - _Requirements: R01.6.1_
  - [x] 6.2 Create `Shell.tsx` with skip link first, header with product name, `data-slot="fright-dial"` and `data-slot="sound-control"` slots, and `useRouteAnnouncer` (title and h1 focus)
    - _Requirements: R01.6.2, R01.6.4_
  - [x] 6.3 Create `NotFound.tsx` and `ErrorBoundary.tsx` with "Back to the desk" link
    - _Requirements: R01.6.3, R01.6.5_
  - [x] 6.4 Create `src/lib/api/turnstile.ts` and `client.ts` with single-flight `ensureSession`, one retry on 401 `session_required`, `ApiClientError`, synthetic `internal` envelope for non-JSON failures
    - _Requirements: R01.3.5, R01.3.6_
  - [x]* 6.5 Write SPA tests: five routes render unique `h1`; title and focus on navigation; not-found link; error boundary; skip link is first focusable; `apiFetch` retries exactly once and concurrent 401s trigger one session call
    - _Requirements: R01.3.5, R01.6.1, R01.6.2, R01.6.3, R01.6.4, R01.6.5_

- [x] 7. Checkpoint: unit tests
  - Run `npm run typecheck`, `npm run lint` and `npm test`; ensure all pass, ask the user if questions arise.

- [x] 8. End-to-end and guard scripts
  - [x] 8.1 Create `playwright.config.ts` (web server starts the app with `FIXTURE_MODE=true` and Turnstile test keys) and `e2e/smoke.spec.ts` with axe on `/`, the other four routes and an unknown path
    - _Requirements: R01.8.4, R01.6.1_
  - [x] 8.2 Create `scripts/check-theme-untouched.mjs` (Node, cross-platform) that fails when a diff touches `src/theme/`; confirm no scaffold file under `src/theme/` exists or changed
    - _Requirements: R11.1, R11.2_
  - [x] 8.3 Add a gzip size check for the shell bundle (200 KB budget) to the build pipeline
    - _Requirements: Non-functional (initial JS under 200 KB gzipped)_

- [x] 9. CI, deploy and SDK bump
  - [x] 9.1 Write `.github/workflows/ci.yml` with `typecheck`, `lint`, `test`, `e2e`, `theme-guard` jobs, triggered on pull request and push, and exposed through `workflow_call`
    - _Requirements: R01.9.1_
  - [x] 9.2 Write `.github/workflows/deploy.yml`: on push to `main`, require CI, build with `GITHUB_SHA`, `wrangler deploy` using `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, then health check that fails on non-200 or version mismatch
    - _Requirements: R01.9.2, R01.9.3, R01.9.4, R01.9.5_
  - [x] 9.3 Write `scripts/sdk-bump.mjs` and `.github/workflows/sdk-bump.yml`: daily 01:00 UTC, skipped when `vars.SDK_FREEZE == 'true'`, opens "UI SDK bump <version>" PR with `BUMP_TOKEN`, enables auto-merge, no-op when no `@ui-sdk/*` dependency exists
    - _Requirements: R01.10.1, R01.10.2, R01.10.3, R01.10.4_
  - [x] 9.4 Document in `README.md` the one-time owner steps: `wrangler secret put` for the three secrets, GitHub secrets and variables, branch protection requiring CI jobs, DNS record, namespace id collision check
    - _Requirements: R01.1.1, R01.7.1, R01.9.2_

- [x] 10. Final checkpoint
  - Run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` and `npm run e2e` from a clean state; verify `git status` shows no change under `src/theme/`; add the session entry to `docs/kiro-log.md`. Ensure all pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are test tasks; keep them, because property tests are hackathon evidence.
- Requirement 11 criteria have no brief ID; they are referenced as R11.1 and R11.2.
- Pin `vitest@^4.1` until `@cloudflare/vitest-plugin` supports Vitest 5.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4", "1.5"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "3.1", "3.2"] },
    { "id": 3, "tasks": ["2.4", "3.3", "3.4", "3.9", "3.12"] },
    { "id": 4, "tasks": ["3.5", "3.6", "3.10", "3.11"] },
    { "id": 5, "tasks": ["3.7", "3.8", "3.13", "5.1"] },
    { "id": 6, "tasks": ["5.2", "5.3", "5.4", "6.1", "6.4"] },
    { "id": 7, "tasks": ["6.2", "6.3"] },
    { "id": 8, "tasks": ["6.5", "8.1", "8.2", "8.3"] },
    { "id": 9, "tasks": ["9.1", "9.3"] },
    { "id": 10, "tasks": ["9.2", "9.4"] }
  ]
}
```


## Follow-ups from 2026-11-20 audit

- [x] F1. Add `/api/openapi.json` to `SESSION_EXEMPT`, cache the generated document, and rate-limit the route. _Requirements: R3, R4_
- [x] F2. Add an e2e for Turnstile, then session, then retry. _Requirements: R3_
- [x] F3. Build the guest-facing error states from design.md: Turnstile help after 3 failures, room key gone cold, the 429 countdown. _Requirements: R3, R4, R6_
- [x] F4. Make the ErrorBoundary cover the Shell itself. _Requirements: R6_
- [x] F5. Check hostname and action in the siteverify response. _Requirements: R3_
- [x] F6. Make `isLocalHost` accept `[::1]`. _Requirements: R7_
- [x] F7. Stop CI running twice on every push to main. _Requirements: R9_


## Follow-ups from 2026-11-20 audit

- [x] F1. Add `/api/openapi.json` to `SESSION_EXEMPT`, cache the generated document, and rate-limit the route. _Requirements: R3, R4_
- [x] F2. Add an e2e for Turnstile, then session, then retry. _Requirements: R3_
- [x] F3. Build the guest-facing error states from design.md: Turnstile help after 3 failures, room key gone cold, the 429 countdown. _Requirements: R3, R4, R6_
- [x] F4. Make the ErrorBoundary cover the Shell itself. _Requirements: R6_
- [x] F5. Check hostname and action in the siteverify response. _Requirements: R3_
- [x] F6. Make `isLocalHost` accept `[::1]`. _Requirements: R7_
- [x] F7. Stop CI running twice on every push to main. _Requirements: R9_
