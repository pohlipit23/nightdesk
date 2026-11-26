# Night Desk

A hotel booking flow on one Cloudflare Worker: a Vite + React 19 SPA served through Workers Static Assets, and a Hono API under `/api/*` on the same origin. Live at https://nightdesk.09-09-09.com.

## Setup

```powershell
npm ci
Copy-Item .dev.vars.example .dev.vars
npm run dev
```

Fill in `.dev.vars` first. For local work use Cloudflare's published Turnstile test keys (see the comments in `.dev.vars.example`).

## Scripts

| Script | Does |
|---|---|
| `npm run dev` | Vite dev server. The Cloudflare Vite plugin runs the Worker in the same process. |
| `npm run build` | Typecheck, build, and check the shell bundle is under 200 KB gzipped. |
| `npm run typecheck` | Strict type check of `src/`, `worker/`, `shared/`. |
| `npm run lint` | ESLint, then `lint:tokens`. |
| `npm run lint:tokens` | Fails on raw colour, spacing or duration values outside `src/theme/`. |
| `npm run contract:live` | Checks the live partner API against our schemas. Manual only, never run in CI. |
| `npm test` | Vitest, three projects: `worker` (Workers runtime), `node` (shared and scripts) and `spa` (jsdom). |
| `npm run test:worker` | Only the Worker project. |
| `npm run e2e` | Playwright with axe against the built app in fixture mode. |
| `npm run deploy` | `wrangler deploy`. CI only. |

### Before you push

CI splits the unit tests into 3 shards and e2e into 8, but a full e2e run still takes several minutes. When a test fails, run only its file locally until it passes, then push:

```powershell
npx playwright test e2e/<file>.spec.ts
npx vitest run <path/to/file>.test.ts
```

Each e2e shard uploads a blob report; the `e2e-report` job merges them into one HTML report, the `playwright-report` artifact of the run.

## Environment

| Name | Kind | Meaning |
|---|---|---|
| `PARTNER_API_KEY` | secret | Partner API key |
| `TURNSTILE_SECRET_KEY` | secret | Turnstile server key |
| `SESSION_SECRET` | secret | Signs the `nd_session` cookie |
| `PARTNER_API_BASE_URL` | secret | Partner API base URL (https). A secret so `wrangler deploy` never overwrites it with an empty value. `/api/health` reports `degraded` while it or the key is missing outside fixture mode. |
| `FIXTURE_MODE` | var | `"true"` serves fixtures instead of the partner API |
| `TURNSTILE_SITE_KEY` | var | Public Turnstile site key |
| `DEFAULT_CURRENCY` | var | Defaults to `USD` |

Local values go in `.dev.vars` (gitignored). The Turnstile site key for the browser is read at build time from the `TURNSTILE_SITE_KEY` environment variable and falls back to Cloudflare's always-pass test key.

## Architecture

See [`docs/handoff/00-plan.md`](docs/handoff/00-plan.md). Short version: `/api/*` runs the Hono app first (correlation id, session guard, rate limit, routes). Everything else is served from static assets with a single-page-app fallback.

## One-time owner steps

1. Create a Turnstile widget for `nightdesk.09-09-09.com` and note the site key and secret.
2. Set the Worker secrets: `npx wrangler secret put PARTNER_API_KEY`, `PARTNER_API_BASE_URL`, `TURNSTILE_SECRET_KEY`, `SESSION_SECRET` (a random string of at least 32 characters). `wrangler deploy` fails if one is missing.
3. Set `vars.TURNSTILE_SITE_KEY` in `wrangler.jsonc` and the `TURNSTILE_SITE_KEY` GitHub variable (used for the browser build).
4. GitHub repository secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `BUMP_TOKEN` (fine-grained token with contents and pull requests write). Repository variables: `HEALTH_URL` (the `workers.dev` address until DNS is confirmed), `SDK_FREEZE` (set to `true` on Dec 2, 2026), `TURNSTILE_SITE_KEY`.
5. Branch protection on `main`: require the jobs `typecheck`, `lint`, `test`, `e2e`, `theme-guard`, and enable auto-merge.
6. DNS: the custom domain in `wrangler.jsonc` needs `09-09-09.com` on the same Cloudflare account. Keep `workers_dev: true` until it resolves.
7. The `namespace_id` values `1001`, `1002`, `1003` in `ratelimits` must not collide with other Workers on the account. Change them if they do.

## Judge instructions

Placeholder. Filled in during phase 2.

## License

MIT

## Status

| Area | State |
|---|---|
| Foundation (Worker, SPA shell, session) | Done |
| Design system (theme, brand lamp, sound, wrapped UI SDK parts) | Done. Browse it at `/gallery` (noindex). |
| Partner proxy (places, search, stream, property, rooms, cache, fixtures) | Done |
| Search door and hall (`/`, `/results`) | Done (Phase 1: talking board, streaming corridor, Lights On flat list) |
| Property page (`/hotel/:id`) | Done (Phase 1: room door, photo mosaic/viewer, offers, cancellation & tax breakdown) |
| Ledger and payment page (`/ledger/:stayId`, `/payment/:stayId`) | Done (Phase 1: signed-in-blood ledger, Book of Accounts payment review, price-shift handling) |
| Deed of stay demo (`/gallery`, Skip payment demo) | Done (Phase 1: confirmation deed and email preview using demo/fixture data; no live charge) |
| Phase 2 (live card payment, booking creation, cancellation, MCP server) | Not started |
