# 01 - Foundation

## Goal

Stand up the empty Night Desk project so every later brief has a place to land: one Cloudflare Worker that serves a Vite + React 19 + TypeScript SPA and a Hono API on the same origin, a Turnstile-verified session with rate limiting, an app shell with the five flow routes, a working test stack, and CI that deploys to `https://nightdesk.09-09-09.com`. No booking features yet.

## Out of scope

- Any partner API call (brief 03), any themed component or token work beyond an unstyled shell (brief 02).
- The `StaySession` Durable Object logic (brief 06). Only its binding and an empty class exist here.
- Payment, booking, Night Audit, MCP server, night porter (phase 2).

## Requirements

### Story 1 - Repository scaffold
As the entrant, I want a clean public repo that satisfies the hackathon rules from the first commit.

- R01.1.1 THE SYSTEM SHALL contain an MIT `LICENSE` file at the repo root and a `README.md` with the sections Setup, Scripts, Environment, Architecture (link to `docs/handoff/00-plan.md`) and Judge instructions (placeholder text until phase 2).
- R01.1.2 WHEN a developer runs `npm ci` and then `npm run dev` on a fresh clone with `.dev.vars` filled in THE SYSTEM SHALL serve the SPA and `/api/*` from one local origin.
- R01.1.3 THE SYSTEM SHALL keep `/.kiro` committed and SHALL NOT list `.kiro` or any sub-folder of it in `.gitignore` (the `.gitignore` file already exists; only extend it).
- R01.1.4 THE SYSTEM SHALL follow the directory layout in the Design section, with `package.json` scripts `dev`, `build`, `typecheck`, `lint`, `test`, `e2e`, `deploy`.

### Story 2 - One Worker for app and API
As a guest, I want the site and its API on one origin so nothing is blocked by cross-origin rules.

- R01.2.1 WHEN a request path starts with `/api/` THE SYSTEM SHALL route it to the Hono app in `worker/index.ts`.
- R01.2.2 WHEN a GET request targets a path that is neither a built asset nor under `/api/` THE SYSTEM SHALL respond 200 with the SPA `index.html` (single-page-application fallback).
- R01.2.3 THE SYSTEM SHALL serve built static assets without invoking Worker code (worker-first limited to `/api/*`).
- R01.2.4 WHEN a request targets an unknown `/api/` route THE SYSTEM SHALL respond 404 with the JSON error envelope and code `not_found`.

### Story 3 - Turnstile session
As the operator, I want every API caller to hold a verified session so anonymous traffic cannot burn the shared partner key.

- R01.3.1 WHEN `POST /api/session` receives a Turnstile token that passes server-side verification THE SYSTEM SHALL set a signed cookie `nd_session` (HttpOnly, SameSite=Lax, Secure outside local dev, Path=/, lifetime 12 hours) and respond 204.
- R01.3.2 IF the Turnstile token is missing, expired or rejected THEN THE SYSTEM SHALL respond 403 with code `session_rejected` and set no cookie.
- R01.3.3 THE SYSTEM SHALL sign the cookie with HMAC-SHA-256 using the `SESSION_SECRET` secret; the payload holds a random 128-bit session id and an issued-at timestamp, and nothing else.
- R01.3.4 WHEN any `/api/` route other than `/api/session` and `/api/health` is called without a valid, unexpired cookie THE SYSTEM SHALL respond 401 with code `session_required`.
- R01.3.5 WHEN the SPA API client receives 401 `session_required` THE SYSTEM SHALL obtain a fresh Turnstile token, call `POST /api/session`, and retry the original request exactly once.
- R01.3.6 WHILE running in local dev, unit tests or e2e tests THE SYSTEM SHALL use Cloudflare's published Turnstile test keys so no human challenge is required.

### Story 4 - Rate limiting
As the operator, I want per-session limits far below the partner limits, because every visitor shares one key.

- R01.4.1 THE SYSTEM SHALL apply two Rate Limiting bindings keyed on the session id: `RL_SEARCH` at 6 requests per 10 seconds for search-type routes (places, search, search stream, rooms) and `RL_GENERAL` at 30 requests per 10 seconds for all other routes.
- R01.4.2 THE SYSTEM SHALL limit `POST /api/session` to 5 requests per 60 seconds per client IP.
- R01.4.3 IF a limit is exceeded THEN THE SYSTEM SHALL respond 429 with code `rate_limited`, a `Retry-After` header in whole seconds, and the same value as `retryAfter` in the error envelope.

### Story 5 - Health and error envelope
As a monitor, I want a cheap liveness check and one error shape for every failure.

- R01.5.1 WHEN `GET /api/health` is called THE SYSTEM SHALL respond 200 with `{status: "ok", version, fixtureMode}` without a session and without any outbound call.
- R01.5.2 THE SYSTEM SHALL return every `/api/` error as `{error: {code, message, retryAfter?, correlationId}}` using the `ApiError` type in `shared/errors.ts`.
- R01.5.3 IF an unhandled exception occurs in a route THEN THE SYSTEM SHALL respond 500 with code `internal`, a generic message, and a generated `correlationId` that also appears in the log line.

### Story 6 - App shell and routes
As a guest, I want stable URLs for each step of the stay.

- R01.6.1 THE SYSTEM SHALL register client-side routes `/` (front desk), `/results`, `/hotel/:id`, `/ledger/:stayId` and `/payment/:stayId`, each rendering a placeholder page with a unique `h1`.
- R01.6.2 WHEN the route changes THE SYSTEM SHALL set `document.title` to "<page name> - Night Desk" and move focus to the page `h1`.
- R01.6.3 WHEN an unknown path is opened THE SYSTEM SHALL show a not-found page with a link back to `/`.
- R01.6.4 THE SYSTEM SHALL render a header on every route with the product name, a slot for the fright dial and a slot for the sound control (filled by brief 02), plus a "Skip to content" link as the first focusable element.
- R01.6.5 IF a route component throws while rendering THEN THE SYSTEM SHALL show an error boundary page with a "Back to the desk" link instead of a blank screen.

### Story 7 - Configuration and secrets
As the entrant, I want a deploy to fail loudly if a secret is missing and no secret to ever reach the repo.

- R01.7.1 THE SYSTEM SHALL declare the required secrets `PARTNER_API_KEY`, `TURNSTILE_SECRET_KEY` and `SESSION_SECRET` in the Wrangler config so a deploy fails when one is absent.
- R01.7.2 THE SYSTEM SHALL declare the plain vars `PARTNER_API_BASE_URL`, `FIXTURE_MODE`, `TURNSTILE_SITE_KEY` and `DEFAULT_CURRENCY` (default `USD`).
- R01.7.3 THE SYSTEM SHALL declare a Durable Object binding `STAY_SESSION` for class `StaySession` (SQLite-backed, with its migration) whose class is an empty placeholder in this brief.
- R01.7.4 THE SYSTEM SHALL commit `.dev.vars.example` listing variable names with empty values, and SHALL NOT commit `.dev.vars` or any `.env` file.

### Story 8 - Test stack
As Kiro, I want every test type runnable from day one so later specs can add tests, not tooling.

- R01.8.1 WHEN `npm run typecheck` runs THE SYSTEM SHALL type-check `src/`, `worker/` and `shared/` in strict mode with zero errors.
- R01.8.2 WHEN `npm test` runs THE SYSTEM SHALL execute Vitest with two projects: Worker tests inside the Workers runtime (Cloudflare Vitest integration) and SPA tests in a DOM environment.
- R01.8.3 THE SYSTEM SHALL include at least one fast-check property test (session cookie sign and verify round trip, and rejection of any single-byte tamper) to prove the wiring.
- R01.8.4 WHEN `npm run e2e` runs THE SYSTEM SHALL start the app with `FIXTURE_MODE=true`, open `/` in Playwright and assert zero serious or critical axe violations.

### Story 9 - CI and deploy
As the entrant, I want main to always be deployable and deployed.

- R01.9.1 WHEN a pull request is opened or updated THE SYSTEM SHALL run typecheck, lint, unit tests and e2e tests in GitHub Actions and block merge on failure.
- R01.9.2 WHEN a commit lands on `main` and all checks pass THE SYSTEM SHALL deploy with Wrangler using the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets.
- R01.9.3 THE SYSTEM SHALL attach the custom domain `nightdesk.09-09-09.com` to the Worker and keep a `workers.dev` address enabled until DNS is confirmed.
- R01.9.4 WHEN a deploy finishes THE SYSTEM SHALL call `GET /api/health` on the deployed URL and fail the job if the status is not 200.
- R01.9.5 THE SYSTEM SHALL expose the deployed git commit as `version` in the health response.

### Story 10 - Daily UI SDK bump
As the entrant, I want new UI SDK betas adopted automatically but never at the cost of a broken main.

- R01.10.1 WHEN the scheduled workflow runs (daily, 01:00 UTC) THE SYSTEM SHALL update every `@ui-sdk/*` dependency to the latest published beta and refresh the lockfile.
- R01.10.2 IF the update changes the lockfile THEN THE SYSTEM SHALL open a pull request titled "UI SDK bump <version>" and run the full check suite on it.
- R01.10.3 WHEN all checks on a bump pull request pass THE SYSTEM SHALL merge it automatically; IF any check fails THEN it SHALL stay open with the failing job linked.
- R01.10.4 WHILE the repository variable `SDK_FREEZE` equals `true` THE SYSTEM SHALL skip the bump workflow (set on Dec 2, 2026).

## Design

### Files

```
LICENSE, README.md, package.json, tsconfig*.json, vite.config.ts, wrangler.jsonc
.dev.vars.example
.github/workflows/ci.yml, deploy.yml, sdk-bump.yml
src/main.tsx
src/app/App.tsx, routes.tsx, Shell.tsx, ErrorBoundary.tsx, NotFound.tsx
src/features/{search,property,ledger,payment}/index.tsx   (placeholders)
src/lib/api/client.ts        (fetch wrapper: session bootstrap, one retry, ApiError parsing)
src/lib/api/turnstile.ts
worker/index.ts              (Hono app, middleware order: correlation id, session, rate limit, routes, error handler)
worker/routes/session.ts, health.ts
worker/lib/session.ts, rateLimit.ts, errors.ts, turnstile.ts
worker/stay/StaySession.ts   (empty Durable Object class)
shared/errors.ts
e2e/smoke.spec.ts
```

Before writing config, confirm against the Cloudflare docs MCP: the current Wrangler keys for Workers Static Assets (`assets.directory`, `not_found_handling`, `run_worker_first`), the Cloudflare Vite plugin for running the Worker inside `vite dev`, the Rate Limiting binding config shape and allowed periods, the Vitest integration package name and minimum Vitest version, and how required secrets are declared.

### Data shapes

```ts
// shared/errors.ts
export type ApiErrorCode =
  | "not_found" | "session_required" | "session_rejected" | "rate_limited"
  | "invalid_request" | "internal";            // later briefs extend this union
export interface ApiError { code: ApiErrorCode; message: string; retryAfter?: number; correlationId: string }
export interface ApiErrorBody { error: ApiError }

// worker/lib/session.ts
export interface SessionPayload { sid: string; iat: number }   // sid: 32 hex chars, iat: epoch seconds
export interface Env {
  PARTNER_API_KEY: string; TURNSTILE_SECRET_KEY: string; SESSION_SECRET: string;
  PARTNER_API_BASE_URL: string; FIXTURE_MODE: string; TURNSTILE_SITE_KEY: string; DEFAULT_CURRENCY: string;
  STAY_SESSION: DurableObjectNamespace; RL_SEARCH: RateLimit; RL_GENERAL: RateLimit; ASSETS: Fetcher;
}
```

### Session bootstrap

```mermaid
sequenceDiagram
  participant B as Browser SPA
  participant W as Worker /api
  participant T as Turnstile siteverify
  B->>W: GET /api/places?q=... (no cookie)
  W-->>B: 401 session_required
  B->>B: run Turnstile widget, get token
  B->>W: POST /api/session {token}
  W->>T: verify token + secret
  T-->>W: success
  W-->>B: 204 Set-Cookie nd_session
  B->>W: retry original request (cookie)
  W-->>B: 200
```

### Error handling

| Condition | What the guest sees in costume | Plain meaning | Recovery |
|---|---|---|---|
| Turnstile fails or is blocked | "The night clerk needs to see your face" | We could not verify you are human | Button "Try again" re-runs the widget; after 3 failures show a plain help text |
| 401 after one retry | "Your room key has gone cold" | Session could not be created | Full-page message with "Reload" |
| 429 rate limited | "The spirits are restless" with countdown | Too many requests | Auto-enable retry when `retryAfter` reaches zero |
| 500 internal | "Something stirred behind the desk" | Unexpected error, with correlation id shown small | "Back to the desk" link |
| Unknown path | "This corridor leads nowhere" | Page not found | Link to `/` |

## Non-functional

- Cold load of `/` on a mid-range phone over 4G: Largest Contentful Paint under 2.5 s; initial JS under 200 KB gzipped for the shell.
- Session and rate-limit middleware add under 5 ms CPU per request.
- All shell pages pass axe with zero serious or critical violations; header controls reachable by keyboard in DOM order.
- No secret, cookie value or Turnstile token is ever written to logs.

## Correctness properties

- P01.1 (R01.3.3, R01.3.4) For any session payload, `verify(sign(payload)) = payload`; for any signed cookie, changing any single character makes verification fail.
- P01.2 (R01.3.4) For any cookie with `iat` older than 12 hours, the session middleware responds 401.
- P01.3 (R01.5.2) For any thrown error type in a route, the response body parses as `ApiErrorBody` and carries a non-empty `correlationId`.
- P01.4 (R01.2.1, R01.2.2) For any generated path, it is handled by the API if and only if it starts with `/api/`; otherwise it yields an asset or the SPA fallback.

## Dependencies

None. Briefs 02 to 06 depend on this one.

## Decisions already made (do not change)

- The design token and font files under `src/theme/` (`tokens.css`, `tokens.ts`, `fonts.css`, `fonts/`) are built outside Kiro. The scaffold must not create, overwrite or delete them, whether or not they exist yet.

- One Cloudflare Worker (Hono) serves the SPA through Workers Static Assets and `/api/*` on the same origin. Workers Paid plan.
- Vite, React 19, TypeScript, client-rendered SPA. No server-side rendering.
- Turnstile-verified session cookie; Rate Limiting binding keyed on the session.
- Vitest with the Cloudflare Workers integration, fast-check, Playwright with axe, GitHub Actions.
- UI SDK tracks the latest beta through a daily bump that must pass the suite; freeze on Dec 2.
- Public repo, MIT license, `/.kiro` committed, no secrets in the repo.
- Public URL `https://nightdesk.09-09-09.com`.

## Open questions

- GitHub repo name, DNS record for the subdomain and the Turnstile site key must come from the owner (plan section 9).
- The numeric limits in R01.4.1 and R01.4.2 are starting values chosen for this brief; tune them once the raised partner rate limit is known (plan section 9).
