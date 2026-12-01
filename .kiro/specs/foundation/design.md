# Design Document: Foundation

## Overview

Foundation stands up the empty Night Desk project: one Cloudflare Worker that serves a Vite + React 19 + TypeScript SPA through Workers Static Assets and a Hono API under `/api/*` on the same origin. It adds a Turnstile-verified, HMAC-signed session cookie, per-session rate limiting, one JSON error envelope, an app shell with the five flow routes, a Vitest/fast-check/Playwright test stack, and GitHub Actions for CI, deploy to `https://nightdesk.09-09-09.com`, and a daily UI SDK bump. No booking features exist yet.

Source of truth: `docs/handoff/01-foundation.md` (brief) and `docs/handoff/00-plan.md` (master plan, wins on conflict). Requirement IDs `R01.x.x` and property IDs `P01.x` are kept verbatim. Notation: TypeScript (React, Hono and Workers are TypeScript stacks; no pseudocode is used).

Out of scope: partner API calls (brief 03), themed components and token work (brief 02), `StaySession` logic (brief 06; only the binding and an empty class here), payment, booking, Night Audit, MCP server, night porter.

### Hard constraint: design tokens

The files `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css` and `src/theme/fonts/` are built outside Kiro. The scaffold SHALL NOT create, edit, reformat, overwrite or delete them, whether or not they exist. Consequences for this design:

- The shell is unstyled and does not import anything from `src/theme/`.
- No scaffold script, template or `.gitignore` edit touches `src/theme/`.
- A guard check (`scripts/check-theme-untouched.mjs`, run in CI) fails if a diff against `main` modifies `src/theme/` in a PR that is not from the owner's external change. See the Testing Strategy.

### Cloudflare documentation check (done before writing config)

Verified against current Cloudflare docs on the date of this spec. Re-confirm through the Cloudflare docs MCP when implementing, because the plan asks for it.

| Topic | Confirmed finding | Design consequence |
|---|---|---|
| Static Assets | `assets.not_found_handling = "single-page-application"` returns root `index.html` for non-matching paths. `assets.run_worker_first` accepts an array of route patterns. The Vite plugin fills `assets.directory` from the client build, so it is not set by hand. | `assets: { not_found_handling: "single-page-application", run_worker_first: ["/api/*"], binding: "ASSETS" }`. Satisfies R01.2.2 and R01.2.3. |
| Vite plugin | `@cloudflare/vite-plugin` runs the Worker inside `vite dev`; `vite build` emits a generated `wrangler.json`. | `npm run dev` is one `vite` process. The steering file says "Vite dev server plus `wrangler dev`"; the plugin makes the second process unnecessary. Log this in `docs/kiro-log.md`. |
| Rate Limiting binding | Config key is `ratelimits` with `name`, account-unique integer-string `namespace_id`, `simple: { limit, period }`. `period` must be 10 or 60. `limit({ key })` returns `{ success }`. Needs Wrangler 4.36.0 or later. Counts are approximate and per location. | `RL_SEARCH` 6 per 10 s and `RL_GENERAL` 30 per 10 s are valid. R01.4.2 needs 5 per 60 s, so a third binding `RL_SESSION` is added (see Data Models). Limits are a soft guard, not an exact quota. |
| Required secrets | `secrets.required` in the Wrangler config. `wrangler deploy` fails when a listed secret is missing; `wrangler types` generates typed bindings from it. In local dev only listed keys are loaded from `.dev.vars`. | Satisfies R01.7.1. All required secrets listed (amended 2026-12-01: `STRIPE_SECRET_KEY` added). |
| Vitest integration | `@cloudflare/vitest-plugin` (successor to `@cloudflare/vitest-pool-workers`) needs Vitest 4.1 or later and uses the `cloudflareTest()` plugin with `wrangler.configPath`. Types come from `@cloudflare/vitest-plugin/types`. | Pin `vitest@^4.1`. Worker project uses `cloudflareTest()`; SPA project uses jsdom. Do not upgrade to Vitest 5 until the plugin supports it. |
| Turnstile test keys | Cloudflare publishes dummy keys: site key `1x00000000000000000000AA` and secret `1x0000000000000000000000000000000AA` always pass; secret `2x0000000000000000000000000000000AA` always fails. | Used in `.dev.vars.example` comments, Vitest bindings and e2e (R01.3.6). Real keys never appear in tests. |

## Architecture

```mermaid
graph TD
    Browser["Browser: React 19 SPA"] -->|"same origin"| Edge["Cloudflare edge"]
    Edge -->|"path starts with /api/"| Worker["Worker: Hono app (worker/index.ts)"]
    Edge -->|"any other path"| Assets["Static Assets: dist client, SPA fallback"]
    Worker --> MW1["1 correlation id"]
    MW1 --> MW2["2 session guard"]
    MW2 --> MW3["3 rate limit"]
    MW3 --> Routes["routes: session, health, 404"]
    Worker -.-> Err["onError: internal envelope"]
    Routes --> Turnstile["Turnstile siteverify"]
    MW3 --> RL["Rate Limiting bindings"]
    Worker -.-> DO["StaySession DO (empty class)"]
```

### Request pipeline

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

### Design decisions and rationale

- Worker-first only for `/api/*` keeps static assets free of Worker invocations (R01.2.3) while the SPA fallback handles deep links (R01.2.2).
- Session guard runs before rate limiting because limits are keyed on the session id. `POST /api/session` and `GET /api/health` bypass the guard; `POST /api/session` is limited by client IP instead (R01.4.2).
- An unknown `/api/` route reached without a cookie yields 401, not 404, because the guard runs first. R01.2.4 is asserted with a valid cookie.
- The cookie carries only `sid` and `iat`, so nothing sensitive leaves the Worker and rotation of `SESSION_SECRET` simply invalidates sessions.
- Every pure function takes the clock as a parameter (`nowSec`) so property tests control time.

## Decisions already made (do not change)

- The design token and font files under `src/theme/` (`tokens.css`, `tokens.ts`, `fonts.css`, `fonts/`) are built outside Kiro. The scaffold must not create, overwrite or delete them, whether or not they exist yet.

- One Cloudflare Worker (Hono) serves the SPA through Workers Static Assets and `/api/*` on the same origin. Workers Paid plan.
- Vite, React 19, TypeScript, client-rendered SPA. No server-side rendering.
- Turnstile-verified session cookie; Rate Limiting binding keyed on the session.
- Vitest with the Cloudflare Workers integration, fast-check, Playwright with axe, GitHub Actions.
- UI SDK tracks the latest beta through a daily bump that must pass the suite; freeze on Dec 2.
- Public repo, MIT license, `/.kiro` committed, no secrets in the repo.
- Public URL `https://nightdesk.09-09-09.com`.

## Files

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

Additions required by the design (supporting files, not changes to the layout above):

```
vitest.config.ts                       (two projects: worker, spa)
playwright.config.ts
eslint.config.js
.gitignore                             (extend only: .dev.vars, .env*, dist, .wrangler, test-results, playwright-report)
scripts/sdk-bump.mjs                   (R01.10.1)
scripts/check-theme-untouched.mjs      (guards src/theme/)
worker/lib/paths.ts                    (isApiPath, isSearchPath: pure, used by index.ts and P01.4)
worker/**/*.test.ts, src/**/*.test.tsx (colocated tests)
```

`.gitignore` already exists and is only extended. `.kiro` and its sub-folders are never listed (R01.1.3).

## Components and Interfaces

### Component 1: Worker entry (`worker/index.ts`)

**Purpose**: Build the Hono app, register middleware in the required order, export the Worker and the `StaySession` class.

```ts
import { Hono } from "hono";
import type { Env } from "./lib/session";

export type AppEnv = { Bindings: Env; Variables: { correlationId: string; sid: string } };

export function createApp(): Hono<AppEnv>;
export default { fetch: (req: Request, env: Env, ctx: ExecutionContext) => Promise<Response> };
export { StaySession } from "./stay/StaySession";
```

**Responsibilities**:
- Order: correlation id, session guard, rate limit, routes, `notFound`, `onError` (R01.2.1, R01.5.3).
- Mount `/api/session` and `/api/health`.
- `app.notFound` returns the envelope with `not_found` (R01.2.4).

### Component 2: Session (`worker/lib/session.ts`, `worker/routes/session.ts`)

**Purpose**: Sign, verify and issue the `nd_session` cookie.

```ts
export interface SessionPayload { sid: string; iat: number }   // sid: 32 hex chars, iat: epoch seconds
export const SESSION_TTL_SEC = 12 * 60 * 60;
export const COOKIE_NAME = "nd_session";

export function signSession(payload: SessionPayload, secret: string): Promise<string>;
export function verifySession(token: string, secret: string, nowSec: number): Promise<SessionPayload | null>;
export function newSessionPayload(nowSec: number): SessionPayload;
export function buildCookie(token: string, opts: { secure: boolean }): string;
export const sessionGuard: MiddlewareHandler<AppEnv>;
```

**Responsibilities**:
- Token format `base64url(JSON payload) + "." + base64url(HMAC-SHA-256)` (R01.3.3).
- `verifySession` uses `crypto.subtle.verify` (constant-time) and rejects `iat` older than 12 hours or more than 60 seconds in the future.
- `sid` comes from `crypto.getRandomValues` (128 bits).
- Cookie attributes: HttpOnly, SameSite=Lax, Path=/, Max-Age 43200, `Secure` unless the request host is `localhost` or `127.0.0.1` (R01.3.1).

### Component 3: Turnstile verification (`worker/lib/turnstile.ts`)

```ts
export type TurnstileResult = { ok: true } | { ok: false; reason: "missing" | "rejected" | "unavailable" };
export function verifyTurnstile(token: string | undefined, secret: string, remoteIp: string | undefined,
                                fetchImpl?: typeof fetch): Promise<TurnstileResult>;
```

**Responsibilities**: POST `secret`, `response`, `remoteip` to `https://challenges.cloudflare.com/turnstile/v0/siteverify`; treat a network failure or non-200 as `unavailable`, which maps to 403 `session_rejected` (fail closed). Token and secret are never logged. With a non-test secret it also requires `hostname` to equal the request hostname and `action` to equal `session` (R01.3.7); the widget renders with that action. Cloudflare's test secrets answer `example.com` and no action, so the check is skipped for them.

### Component 4: Rate limiting (`worker/lib/rateLimit.ts`)

```ts
export function rateLimit(): MiddlewareHandler<AppEnv>;                 // keyed on sid; picks RL_PLACES, RL_SEARCH or RL_GENERAL
export function ipRateLimit(): MiddlewareHandler<AppEnv>;               // POST /api/session, keyed on CF-Connecting-IP
export function retryAfterFor(period: 10 | 60): number;                 // whole seconds, = period
```

**Responsibilities**: `/api/places` uses `RL_PLACES` (10 per 10 s, so typing in the destination box cannot starve a search). The other search-type routes (`/api/search`, `/api/search/stream`, `/api/search/:id/rooms`) use `RL_SEARCH`; all others use `RL_GENERAL` (R01.4.1). On failure respond 429 `rate_limited` with `Retry-After` and `retryAfter` equal (R01.4.3). The binding gives no remaining-window value, so `retryAfter` is the binding period, a safe upper bound.

### Component 5: Errors (`shared/errors.ts`, `worker/lib/errors.ts`)

```ts
// shared/errors.ts
export type ApiErrorCode =
  | "not_found" | "session_required" | "session_rejected" | "rate_limited"
  | "invalid_request" | "internal";            // later briefs extend this union
export interface ApiError { code: ApiErrorCode; message: string; retryAfter?: number; correlationId: string }
export interface ApiErrorBody { error: ApiError }

// worker/lib/errors.ts
export function errorResponse(c: Context<AppEnv>, status: number, code: ApiErrorCode,
                              message: string, retryAfter?: number): Response;
export const onError: ErrorHandler<AppEnv>;   // logs {correlationId, name}, never the message body or secrets
export function newCorrelationId(): string;    // crypto.randomUUID()
```

### Component 6: Routes (`worker/routes/session.ts`, `worker/routes/health.ts`)

```ts
// POST /api/session  body {token: string}  ->  204 + Set-Cookie | 403 session_rejected | 429 | 400 invalid_request
// GET  /api/health   ->  200 {status: "ok", version: string, fixtureMode: boolean}   (no session, no outbound call)
declare const __APP_VERSION__: string;         // Vite define: GITHUB_SHA or "dev" (R01.9.5)
```

### Component 7: Path classification (`worker/lib/paths.ts`)

```ts
export function isApiPath(pathname: string): boolean;     // pathname === "/api" ? false : startsWith("/api/")
export function isSearchPath(pathname: string): boolean;  // /^\/api\/(places|search)(\/|$)/
export const SESSION_EXEMPT: readonly string[];           // ["/api/session", "/api/health"]
```

### Component 8: `StaySession` Durable Object (`worker/stay/StaySession.ts`)

```ts
import { DurableObject } from "cloudflare:workers";
export class StaySession extends DurableObject<Env> {}   // empty placeholder, logic arrives in brief 06
```

### Component 9: SPA shell (`src/app/*`, `src/features/*`)

```ts
export const ROUTES: readonly { path: string; name: string; Component: React.ComponentType }[];
//  "/" "Front desk", "/results" "Results", "/hotel/:id" "Hotel", "/ledger/:stayId" "Ledger", "/payment/:stayId" "Payment"
export function Shell(): JSX.Element;            // skip link first, header (name, dial slot, sound slot), <main id="main" tabIndex={-1}>
export function useRouteAnnouncer(pageName: string): void;   // sets document.title, focuses the page h1
export class ErrorBoundary extends React.Component {}        // "Back to the desk" link
export function NotFound(): JSX.Element;                     // link to "/"
```

**Responsibilities**: React Router (`react-router`, data-less `createBrowserRouter`). Each placeholder page renders one unique `h1` with `tabIndex={-1}`. Header contains `<a class="skip-link" href="#main">Skip to content</a>` as the first focusable element, then product name, then empty `<div data-slot="fright-dial">` and `<div data-slot="sound-control">` (R01.6.4). Styling is minimal and uses no theme tokens.

### Component 10: API client and Turnstile widget (`src/lib/api/*`)

```ts
export class ApiClientError extends Error { constructor(public readonly body: ApiError, public readonly status: number) }
export function apiFetch<T>(path: string, init?: RequestInit): Promise<T>;
export function ensureSession(): Promise<void>;                       // single-flight
export function getTurnstileToken(siteKey: string): Promise<string>;  // explicit render, loads api.js once
```

**Responsibilities**: On 401 `session_required`, call `ensureSession()` then retry the original request exactly once (R01.3.5). Concurrent 401s share one session bootstrap. A second 401 surfaces as `ApiClientError`. The site key is read from `GET /api/health`-independent build config: injected through the Vite `define` from `TURNSTILE_SITE_KEY` at build time, falling back to the test key in dev.

## Data Models

### Shared shapes (verbatim from the brief)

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
  STAY_SESSION: DurableObjectNamespace; RL_SEARCH: RateLimit; RL_PLACES: RateLimit; RL_GENERAL: RateLimit; ASSETS: Fetcher;
}
```

**Addition to `Env`**: `RL_SESSION: RateLimit`. R01.4.1 names two bindings, but R01.4.2 needs a 5 per 60 s limit, and a binding has a single fixed period. Adding a third binding is the smallest change that satisfies both. `Env` is generated by `wrangler types`; the hand-written interface above stays the documented contract.

### Wrangler configuration (`wrangler.jsonc`)

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "nightdesk",
  "main": "worker/index.ts",
  "compatibility_date": "<set at scaffold time to the current date>",
  "compatibility_flags": ["nodejs_compat"],
  "workers_dev": false,                                 // amended 2026-12-01: DNS confirmed (R01.9.3)
  "routes": [{ "pattern": "nightdesk.09-09-09.com", "custom_domain": true }],
  "assets": {
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  },
  "vars": {
    "PARTNER_API_BASE_URL": "",                         // owner supplies from the developer portal
    "FIXTURE_MODE": "false",
    "TURNSTILE_SITE_KEY": "",                           // owner supplies; test key in dev
    "DEFAULT_CURRENCY": "USD"
  },
  "secrets": { "required": ["PARTNER_API_KEY", "TURNSTILE_SECRET_KEY", "SESSION_SECRET"] },
  "ratelimits": [
    { "name": "RL_SEARCH",  "namespace_id": "1001", "simple": { "limit": 6,  "period": 10 } },
    { "name": "RL_PLACES",  "namespace_id": "1004", "simple": { "limit": 10, "period": 10 } },
  { "name": "RL_GENERAL", "namespace_id": "1002", "simple": { "limit": 30, "period": 10 } },
    { "name": "RL_SESSION", "namespace_id": "1003", "simple": { "limit": 5,  "period": 60 } }
  ],
  "durable_objects": { "bindings": [{ "name": "STAY_SESSION", "class_name": "StaySession" }] },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["StaySession"] }],
  "observability": { "enabled": true }
}
```

**Validation rules**:
- Secrets are never placed in `vars` (R01.7.1, R01.7.4).
- `namespace_id` values are account-unique integers; confirm they do not collide with other Workers on the owner account.
- `.dev.vars.example` lists every variable name from `Env` (secrets and vars) with empty values, and carries comments pointing to the Turnstile test keys. `.dev.vars` and `.env*` are gitignored.

### Cookie model

| Field | Value |
|---|---|
| Name | `nd_session` |
| Value | `base64url(JSON {sid, iat}).base64url(HMAC-SHA-256(secret, first part))` |
| Attributes | HttpOnly; SameSite=Lax; Path=/; Max-Age=43200; Secure outside local dev |

### Package scripts (R01.1.4)

| Script | Command |
|---|---|
| `dev` | `vite` (Cloudflare plugin runs the Worker in the same process) |
| `build` | `tsc -b && vite build` |
| `typecheck` | `tsc -b --noEmit` over `src/`, `worker/`, `shared/` (strict) |
| `lint` | `eslint .` |
| `test` | `vitest run` (projects `worker` and `spa`) |
| `e2e` | `playwright test` (web server starts the app with `FIXTURE_MODE=true`) |
| `deploy` | `wrangler deploy` (CI only) |
| `test:worker`, `test:e2e` | Aliases for the steering contract: `vitest run --project worker`, `npm run e2e` |

All scripts must work in PowerShell and on Linux CI: logic lives in `scripts/*.mjs`, no `rm -rf`, no `export`, no POSIX-only chains.

## Algorithmic Pseudocode

### Sign and verify

```ts
async function signSession(payload: SessionPayload, secret: string): Promise<string> {
  const body = b64url(utf8(JSON.stringify({ sid: payload.sid, iat: payload.iat })));
  const key = await importHmacKey(secret);                       // HMAC, SHA-256, sign+verify
  const sig = await crypto.subtle.sign("HMAC", key, utf8(body));
  return `${body}.${b64url(new Uint8Array(sig))}`;
}

async function verifySession(token: string, secret: string, nowSec: number): Promise<SessionPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const sigBytes = tryB64urlDecode(sig);
  if (sigBytes === null) return null;
  const key = await importHmacKey(secret);
  const ok = await crypto.subtle.verify("HMAC", key, sigBytes, utf8(body));   // constant-time
  if (!ok) return null;
  const payload = tryParse(body);                                              // JSON, then shape check
  if (!isSessionPayload(payload)) return null;                                 // sid /^[0-9a-f]{32}$/, iat integer
  if (nowSec - payload.iat > SESSION_TTL_SEC) return null;                     // expired
  if (payload.iat - nowSec > 60) return null;                                  // issued in the future
  return payload;
}
```

**Preconditions**: `secret` is a non-empty string. `nowSec` is epoch seconds.
**Postconditions**: `verifySession(await signSession(p, s), s, p.iat) = p` for any valid `p`. Any string that is not a token signed with `s` returns `null`. No exception escapes; malformed input returns `null`.
**Loop invariants**: N/A.

### Session guard middleware

```ts
const sessionGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (SESSION_EXEMPT.includes(path)) return next();
  const token = getCookie(c, COOKIE_NAME);
  const payload = token ? await verifySession(token, c.env.SESSION_SECRET, nowSec()) : null;
  if (!payload) return errorResponse(c, 401, "session_required", "A session is required.");
  c.set("sid", payload.sid);
  return next();
};
```

**Preconditions**: correlation id middleware already ran.
**Postconditions**: Either the response is 401 `session_required`, or `c.get("sid")` holds a verified session id.

### Rate limit middleware

```ts
const rateLimit = (): MiddlewareHandler<AppEnv> => async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (SESSION_EXEMPT.includes(path)) return next();
  const limiter = isPlacesPath(path) ? c.env.RL_PLACES : isSearchPath(path) ? c.env.RL_SEARCH : c.env.RL_GENERAL;
  const { success } = await limiter.limit({ key: c.get("sid") });
  if (!success) return rateLimited(c, 10);          // sets Retry-After header and body.retryAfter to the same integer
  return next();
};
```

**Postconditions**: A rejected call always has equal `Retry-After` and `retryAfter`, both whole seconds, and the response carries `correlationId`.

### `POST /api/session`

```ts
async function postSession(c: Context<AppEnv>): Promise<Response> {
  // the IP rate limit middleware (RL_SESSION, key = CF-Connecting-IP) has already run
  const body = await c.req.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : undefined;
  const result = await verifyTurnstile(token, c.env.TURNSTILE_SECRET_KEY, c.req.header("CF-Connecting-IP"));
  if (!result.ok) return errorResponse(c, 403, "session_rejected", "Verification failed.");
  const cookie = buildCookie(await signSession(newSessionPayload(nowSec()), c.env.SESSION_SECRET), { secure: !isLocal(c) });
  return new Response(null, { status: 204, headers: { "Set-Cookie": cookie } });
}
```

**Postconditions**: On any failure no `Set-Cookie` header is present (R01.3.2). A malformed body is treated as a missing token (403), not a 500.

### Client retry

```ts
async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let res = await fetch(path, { ...init, credentials: "same-origin" });
  if (res.status === 401 && (await peekCode(res)) === "session_required") {
    await ensureSession();                       // single-flight: shared promise for concurrent callers
    res = await fetch(path, { ...init, credentials: "same-origin" });   // exactly one retry
  }
  if (!res.ok) throw new ApiClientError(await parseErrorBody(res), res.status);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
```

**Postconditions**: The original request is sent at most twice. `parseErrorBody` returns a synthetic `internal` envelope if the body is not an `ApiErrorBody`, so the UI never crashes on a non-JSON failure.

### Route announcer

```ts
function useRouteAnnouncer(pageName: string): void {
  useEffect(() => {
    document.title = `${pageName} - Night Desk`;
    document.querySelector<HTMLElement>("h1")?.focus();
  }, [pageName]);
}
```

### SDK bump workflow

```ts
// scripts/sdk-bump.mjs (Node, cross-platform)
//   deps = names in package.json that start with "@ui-sdk/"
//   IF deps is empty THEN exit 0 (nothing to bump)
//   FOR each dep: latest = highest version on the "beta" dist-tag (fallback: highest prerelease)
//   run `npm install dep@latest ...` ; write the new version to $GITHUB_OUTPUT if package-lock.json changed
```

**Loop invariant**: Dependencies already processed are pinned to their newest beta.

### `sdk-bump.yml` and CI behaviour

- `sdk-bump.yml`: `schedule: cron "0 1 * * *"`; job `if: vars.SDK_FREEZE != 'true'` (R01.10.4); runs the script; if the lockfile changed, opens a PR titled `UI SDK bump <version>` using a fine-grained token secret `BUMP_TOKEN` (pull requests created with the default `GITHUB_TOKEN` do not trigger other workflows, so CI would never run); then enables auto-merge (`gh pr merge --auto --squash`). Branch protection requires the CI jobs, so a failing PR stays open (R01.10.2, R01.10.3).
- `ci.yml`: on `pull_request` and `push`; jobs `typecheck`, `lint`, `test`, `e2e` (installs Playwright browsers), and `theme-guard`. Also `workflow_call` so `deploy.yml` can reuse it.
- `deploy.yml`: on push to `main`; `needs` the CI jobs; runs `wrangler deploy` with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; sets `GITHUB_SHA` for `__APP_VERSION__` at build; then `curl --fail` `GET $HEALTH_URL/api/health` and checks `status = ok` and `version = $GITHUB_SHA` (R01.9.4, R01.9.5). `HEALTH_URL` is a repository variable, defaulting to the `workers.dev` address until DNS is confirmed.

## Key Functions with Formal Specifications

### `verifySession(token, secret, nowSec)`

**Preconditions**: `secret` non-empty; `nowSec` finite integer.
**Postconditions**: Returns a `SessionPayload` if and only if the token has exactly two parts, the HMAC verifies, the payload shape is valid, and `0 <= nowSec - iat <= 43200` (allowing up to 60 s of future skew). Otherwise `null`. No side effects.
**Loop invariants**: N/A.

### `isApiPath(pathname)`

**Preconditions**: `pathname` is a URL path beginning with `/`.
**Postconditions**: Returns `true` if and only if `pathname` starts with `/api/`. `/api` and `/apix` return `false`.

### `isSearchPath(pathname)`

**Postconditions**: `true` if and only if `pathname` matches `/api/places` or `/api/search` or begins with `/api/places/` or `/api/search/`. Implies `isApiPath(pathname)`.

### `errorResponse(c, status, code, message, retryAfter?)`

**Postconditions**: The body parses as `ApiErrorBody`; `error.correlationId` is non-empty and equals `c.get("correlationId")`; the status equals `status`; if `retryAfter` is set, the header `Retry-After` equals `String(retryAfter)`.

### `apiFetch(path, init)`

**Postconditions**: At most two network requests. On final non-2xx, throws `ApiClientError` carrying a valid `ApiError`.

## Example Usage

```ts
// Worker wiring
const app = createApp();
app.use("*", correlationId());
app.use("/api/*", sessionGuard);
app.use("/api/*", rateLimit());
app.use("/api/session", ipRateLimit());
app.post("/api/session", postSession);
app.get("/api/health", health);
app.notFound((c) => errorResponse(c, 404, "not_found", "This corridor leads nowhere."));
app.onError(onError);

// SPA usage
const places = await apiFetch<Place[]>("/api/places?q=pra");   // bootstraps a session transparently

// Worker test (Workers runtime)
const res = await SELF.fetch("https://example.com/api/health");
expect(await res.json()).toMatchObject({ status: "ok", fixtureMode: true });
```

Note on ordering: `app.use("/api/session", ipRateLimit())` must be registered before the session route. The session guard and the per-session limiter skip `SESSION_EXEMPT` paths. Registration order in the real file follows the brief: correlation id, session, rate limit, routes, error handler.

## Error Handling

Every `/api/` error is `{error: {code, message, retryAfter?, correlationId}}` (R01.5.2). The user-facing treatment is in the table below (verbatim from the brief).

| Condition | What the guest sees in costume | Plain meaning | Recovery |
|---|---|---|---|
| Turnstile fails or is blocked | "The night clerk needs to see your face" | We could not verify you are human | Button "Try again" re-runs the widget; after 3 failures show a plain help text |
| 401 after one retry | "Your room key has gone cold" | Session could not be created | Full-page message with "Reload" |
| 429 rate limited | "The spirits are restless" with countdown | Too many requests | Auto-enable retry when `retryAfter` reaches zero |
| 500 internal | "Something stirred behind the desk" | Unexpected error, with correlation id shown small | "Back to the desk" link |
| Unknown path | "This corridor leads nowhere" | Page not found | Link to `/` |

Server mapping:

| Scenario | Status | Code |
|---|---|---|
| Unknown `/api/` route | 404 | `not_found` |
| Missing, tampered or expired cookie | 401 | `session_required` |
| Missing, expired or rejected Turnstile token, or Turnstile unreachable | 403 | `session_rejected` |
| Limit exceeded | 429 | `rate_limited` |
| Unreadable request body on a route that requires one (later briefs) | 400 | `invalid_request` |
| Unhandled exception | 500 | `internal` |

The 500 handler logs one line with `correlationId` and the error class name only. No cookie value, Turnstile token, secret or request body is logged.

## Testing Strategy

### Unit testing approach

Vitest `^4.1` with two projects in `vitest.config.ts`:

- `worker`: `cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" }, miniflare: { bindings: { TURNSTILE_SECRET_KEY, SESSION_SECRET, FIXTURE_MODE: "true", ... } } })`. Covers `worker/**/*.test.ts` and `shared/**/*.test.ts`. Turnstile `fetch` is stubbed; the pass and fail secrets come from Cloudflare's published test keys (R01.3.6).
- `spa`: jsdom with Testing Library, `src/**/*.test.tsx`. Covers routes, title and focus, not-found, error boundary, skip link order, API client retry.

Key cases: cookie attributes and 204 on success; 403 with no `Set-Cookie` on failure; 401 for missing, tampered and 13-hour-old cookies; 429 envelope with equal header and field; health without session and without outbound `fetch`; unknown `/api/x` with a valid cookie returns 404 `not_found`; thrown error returns 500 `internal` with matching `correlationId`; `apiFetch` retries once and no more; concurrent 401s trigger one `POST /api/session`.

### Property-based testing approach

**Property Test Library**: fast-check.

| Property | Test |
|---|---|
| P01.1 | For arbitrary `{sid, iat}`, `verify(sign(p)) = p`. For arbitrary index into the token and arbitrary replacement character differing from the original, verification returns `null`. Include a base64url-aware single-byte tamper of the decoded signature. |
| P01.2 | For arbitrary `iat` and `nowSec` with `nowSec - iat > 43200`, `verifySession` returns `null`; the integration test asserts 401 through the middleware with an injected clock. |
| P01.3 | For arbitrary thrown values (Error subclasses, strings, `null`, objects), a route that throws yields a body that parses as `ApiErrorBody` with a non-empty `correlationId` and status 500. |
| P01.4 | For arbitrary path strings starting with `/`, `isApiPath(p) = p.startsWith("/api/")`; through the Worker integration, API paths never reach assets and non-API paths yield an asset or the `index.html` fallback. |

Failing seeds are kept as regression cases. Tests never read the real clock or `Math.random` without injection.

### Integration and end-to-end testing approach

- `e2e/smoke.spec.ts`: Playwright starts the app with `FIXTURE_MODE=true` and Turnstile test keys, opens `/`, runs axe and asserts zero `serious` or `critical` violations (R01.8.4). It also visits each of the five routes and a bogus path.
- `scripts/check-theme-untouched.mjs`: fails if the scaffold branch diff touches `src/theme/` (owner-authored changes land on their own branch).
- CI runs `typecheck`, `lint`, `test` and `e2e` on every pull request and blocks merge on failure (R01.9.1).

## Correctness Properties

### Property 1: P01.1 Session cookie round trip and tamper rejection

*For any* session payload, `verify(sign(payload)) = payload`; for any signed cookie, changing any single character makes verification fail.

**Validates: Requirements 3.3, 3.4** (R01.3.3, R01.3.4)

### Property 2: P01.2 Expired sessions are rejected

*For any* cookie with `iat` older than 12 hours, the session middleware responds 401.

**Validates: Requirements 3.4** (R01.3.4)

### Property 3: P01.3 Errors always use the envelope

*For any* thrown error type in a route, the response body parses as `ApiErrorBody` and carries a non-empty `correlationId`.

**Validates: Requirements 5.2** (R01.5.2)

### Property 4: P01.4 API routing is decided by the `/api/` prefix

*For any* generated path, it is handled by the API if and only if it starts with `/api/`; otherwise it yields an asset or the SPA fallback.

**Validates: Requirements 2.1, 2.2** (R01.2.1, R01.2.2)

## Non-functional

- Cold load of `/` on a mid-range phone over 4G: Largest Contentful Paint under 2.5 s; initial JS under 200 KB gzipped for the shell.
- Session and rate-limit middleware add under 5 ms CPU per request.
- All shell pages pass axe with zero serious or critical violations; header controls reachable by keyboard in DOM order.
- No secret, cookie value or Turnstile token is ever written to logs.

Design measures: route-level code splitting through `React.lazy` for the four feature placeholders; no UI SDK import in the shell; a bundle-size check in CI (`vite build` plus gzip size assertion at 200 KB); HMAC key import is the only crypto cost per request and is memoised per isolate.

## Security Considerations

- The partner key never reaches the browser; it is declared as a required secret and unused until brief 03.
- Cookie is HttpOnly, SameSite=Lax and Secure in production; HMAC verification is constant-time.
- Turnstile failure paths fail closed. Test keys are only reachable through local config, never committed as production values.
- Rate limits are approximate and per location (Cloudflare documents this); they are a cost guard for the shared partner key, not a hard quota.
- `.dev.vars` and `.env*` are gitignored; `.dev.vars.example` contains names only.

## Dependencies

None on other briefs. Briefs 02 to 06 depend on this one.

Runtime: `hono`, `react@19`, `react-dom@19`, `react-router`. Dev: `vite`, `@vitejs/plugin-react`, `@cloudflare/vite-plugin`, `wrangler` (4.36.0 or later), `typescript`, `vitest@^4.1`, `@cloudflare/vitest-plugin`, `fast-check`, `jsdom`, `@testing-library/react`, `@playwright/test`, `@axe-core/playwright`, `eslint` with `typescript-eslint` and `eslint-plugin-jsx-a11y`. Versions are resolved at scaffold time and pinned by the lockfile.

External: Cloudflare Workers Paid plan, Turnstile site, GitHub Actions secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `BUMP_TOKEN`, repository variables `SDK_FREEZE` and `HEALTH_URL`. Tailwind v4 is not installed here; brief 02 owns styling.

## Open questions

- GitHub repo name, DNS record for the subdomain and the Turnstile site key must come from the owner (plan section 9).
- The numeric limits in R01.4.1 and R01.4.2 are starting values chosen for this brief; tune them once the raised partner rate limit is known (plan section 9).
- Added by this design: `RL_SESSION` as a third Rate Limiting binding (see Data Models); the `BUMP_TOKEN` secret so bump pull requests trigger CI; and the `beta` dist-tag assumption for `@ui-sdk/*`, to confirm once the packages are installed. The owner should approve or veto these.
