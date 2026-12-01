---
inclusion: always
---

# Night Desk - tech

## Stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | Vite, React 19, TypeScript, client-rendered SPA | Simple to host on a Worker. No server rendering to debug. |
| Components | UI SDK (`@ui-sdk/react`, Vercel Labs) | Headless, so the heavy theme never fights the library. Keeps keyboard and screen reader behaviour. Ships an agent bridge used later by the night porter. |
| Styling | Tailwind v4 plus one tokens file (`src/theme/tokens.css`) | Tokens are the only source of colour, spacing and motion values. The token and font files are built outside Kiro and are read-only; see `night-desk-design.md`. |
| Backend | One Cloudflare Worker with Hono | Serves the SPA and `/api/*` on the same origin, so there is no CORS. |
| State | One SQLite-backed Durable Object per stay (`StaySession`), plus one `StayRegistry` per browser session that counts open stays | Strong consistency for the booking state machine and the per-session stay limit. |
| Cache | Cache API with ETag revalidation | Hotel content comes live from the partner API. No KV store. |
| Abuse control | Turnstile session cookie, Rate Limiting binding | One partner key is shared by every visitor. |
| Tests | Vitest with the Cloudflare Workers integration, fast-check, Playwright with axe | See `testing.md`. |
| CI and deploy | GitHub Actions, Wrangler | Deploy only from CI after checks pass. |

Plan: Workers Paid. Do not design around Free plan limits, but keep subrequests per request low.

## UI SDK rules

The library was released in November 2026 and is absent from model training data. Do not write UI SDK code from memory.

1. Before writing or changing any UI SDK code, read `node_modules/@ui-sdk/react/docs/llms.txt` and the skill in `node_modules/@ui-sdk/core/skills/`. These docs match the installed version.
2. Import each component from its own path, for example `@ui-sdk/react/date-picker`. There is no root import.
3. React 19 or newer is required.
4. Parts are unstyled. Style them through `data-slot` and state attributes such as `data-open`, `data-selected`, `data-invalid`.
5. Version policy: track the latest beta. A daily automated bump must pass the full test suite before merging. No upgrades after the Dec 2 freeze.
6. If a component misbehaves, check the installed docs and the upstream issue tracker before working around it. Record any workaround in a code comment with the issue link.

## Browser baseline

(amended 2026-11-28, frontend review follow-ups) Supported browsers: Safari 16.4, iOS 16.4, Chrome 111 and Edge 111, and newer. Firefox is not supported. `build.target` in `vite.config.ts` is `chrome111`, `edge111`, `safari16.4`, `ios16.4`, so the build fails on syntax above it. CSS must also work on that baseline or degrade without loss (for example, scrollbar styling has a `::-webkit-scrollbar` fallback for Safari before 18.2). Hashed files under `/assets/*` are served `immutable` for a year (`public/_headers`).
## Cloudflare rules

Verify any Cloudflare API, config key or package name through the Cloudflare docs MCP server before using it. Do not rely on memory.

- Workers Static Assets serves the built SPA. Use the single-page-application fallback for unknown paths, and run the Worker first only for `/api/*`.
- Hono handles routing. Generate binding types with `wrangler types`.
- `StaySession` is a SQLite-backed Durable Object. One instance per stay, addressed by stay id.
- `StayRegistry` is a SQLite-backed Durable Object. One instance per session, addressed by a digest of the session id. It enforces the open-stay limit.
- Cache API only. Do not add KV, D1, R2 or Queues without asking the owner.
- Turnstile is verified server-side in `POST /api/session`. Use Cloudflare's published test keys in local dev and tests.
- Rate Limiting binding is keyed on the session id, not on IP.
- Secrets are set with `wrangler secret put` or a CI secrets file. Never in `vars`.
- (amended 2026-11-25, payment spec) Stripe is called from `worker/payment/` only, over `fetch` with form bodies, a bearer key, an `Idempotency-Key` and a 15 s timeout, never retried. Test mode only. Verify any Stripe API detail against the Stripe docs before using it; do not rely on memory.

## Configuration names

| Name | Kind | Meaning |
|---|---|---|
| `PARTNER_API_KEY` | secret | Partner API key |
| `SESSION_SECRET` | secret | Signs the session cookie |
| `TURNSTILE_SECRET_KEY` | secret | Turnstile server key |
| `PARTNER_API_BASE_URL` | secret | Partner API staging base URL, from the developer portal. Required. Never in `vars`: Wrangler rejects a name that is both. |
| `FIXTURE_MODE` | var | `"true"` serves `fixtures/partner/` instead of calling the partner API |
| `TURNSTILE_SITE_KEY` | var | Public Turnstile site key. The only source for the SPA build; dev and e2e use Cloudflare's test key |
| `TURNSTILE_HOSTNAME` | var | (amended 2026-12-01, owner: Cloudflare config check) The one hostname Turnstile siteverify must report, `nightdesk.09-09-09.com`. `POST /api/session` compares against it; when absent (local dev, tests) it compares against the request's own host. |
| `DEFAULT_CURRENCY` | var | Currency sent as `X-Currency` when a request names none. `USD` |
| `PAYMENT_PROVIDER` | var | (amended 2026-11-25, payment spec) `none`, `test-balance` or `stripe-test`. Absent or empty reads as `none`, and an unknown value reads as `none` and makes `/api/health` `degraded` with `payment_provider`. `test-balance` books at once from the partner's staging balance, so a deployed build lets any session debit it through `POST /api/stays/:id/payment`. `wrangler.jsonc` holds `stripe-test` since commit a33b58d (2026-11-26) and that build is live; Worker tests and e2e set `test-balance` themselves. A var, never a secret. |
| `STRIPE_SECRET_KEY` | secret | (amended 2026-11-25, payment spec) Stripe test-mode secret key, used only when `PAYMENT_PROVIDER` is `stripe-test` outside fixture mode. (amended 2026-12-01, owner: Cloudflare config check) It is in `secrets.required` in `wrangler.jsonc`, so a deploy without it fails and `wrangler dev` loads it from `.dev.vars`. Only the `sk_test_` and `rk_test_` shapes are accepted (`isStripeTestKey` in `worker/payment/key.ts`). A key of any other shape is never used, and `/api/health` is `degraded` with `stripe_key` (the name only, never the value); so it is when `stripe-test` runs outside fixture mode with no key. Set it with `wrangler secret put STRIPE_SECRET_KEY`. Never in `vars`. Fixture mode uses the fixture gateway and needs no key. |

Local values go in `.dev.vars`, which is gitignored.

## Commands

These script names are the contract. The foundation spec creates them.

| Command | Does |
|---|---|
| `npm run dev` | Vite dev server. The Cloudflare Vite plugin runs the Worker in the same process |
| `npm run build` | Typecheck, build the SPA into `dist/`, then check bundle sizes (`scripts/check-bundle-size.mjs`) |
| `npm run typecheck` | `tsc --noEmit` for app and Worker |
| `npm test` | All unit and property tests |
| `npm run test:worker` | Worker tests in the Workers runtime |
| `npm run test:e2e` | Playwright with axe, against fixture mode |
| `npm run lint:tokens` | Fails on raw colour, spacing or duration values in components |
| `npm run deploy` | `wrangler deploy`, used by CI only. `predeploy` (`scripts/predeploy-guard.mjs`) first refuses a `FIXTURE_MODE=true` build |
| `npm run lint` | ESLint plus `lint:tokens` |
| `npm run contract:live` | Manual check of the live staging API. Not part of CI |
| `npm run types` | `wrangler types` |

## Shell portability

The owner works on Windows with PowerShell, and CI runs on Linux.

- Every script must run in both. Put logic in npm scripts and Node scripts (`scripts/*.mjs`), never in bash files.
- Do not use `&&` chains with POSIX-only commands, `rm -rf`, `export`, or `/tmp` in scripts. Use Node APIs or cross-platform packages.
- Commands shown to the owner are single-line PowerShell.

## Code conventions

- TypeScript strict mode. No `any` in committed code.
- Validate every external input with a schema in `shared/` or `worker/partner/`: browser requests, partner API responses, environment variables.
- Pure logic (price maths, cancellation timeline, state transitions, moon phase) lives in pure functions with property tests.
- No comments that restate the code. Comment only the reason for something non-obvious.

