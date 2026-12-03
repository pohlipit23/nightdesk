# Night Desk

A hotel booking flow on one Cloudflare Worker: a Vite + React 19 SPA served through Workers Static Assets, and a Hono API under `/api/*` on the same origin. Live at https://nightdesk.09-09-09.com.

Built for [Kiroween 2026](https://kiroween.devpost.com) (Costume Contest): a real hotel booking site dressed as a haunted hotel corridor, where every spooky mechanic carries real booking data and a one-click Lights On mode gives a plain list.

## How Kiro was used

- `.kiro/specs/`: twelve specs (ten feature, two bugfix: `stream-new-search-410` and `cancellation-unconfirmed`), each with requirements, design and tasks with numbered correctness properties. A thirteenth folder, `night-desk`, holds only a superseded requirements file.
- `.kiro/steering/`: nine steering files (six always, two fileMatch, one auto).
- `.kiro/hooks/`: six agent hooks (secret guard, deploy gate, Worker tests on save, token lint, Kiro log entry, status update), each backed by a tested script in `scripts/`.
- `.kiro/settings/mcp.json`: the Cloudflare docs MCP server.
- `docs/kiro-log.md`: every session, tagged by type. Sessions tagged `external` were done in Claude Code and are disclosed there and in the Devpost write-up.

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
| `PAYMENT_PROVIDER` | var | `none`, `test-balance` or `stripe-test`. The deployed build uses `stripe-test`. |
| `STRIPE_SECRET_KEY` | secret | Stripe test-mode key (`sk_test_` or `rk_test_` only). Optional. Used only by `stripe-test` outside fixture mode. |

Local values go in `.dev.vars` (gitignored). The Turnstile site key for the browser is read at build time from the `TURNSTILE_SITE_KEY` environment variable and falls back to Cloudflare's always-pass test key.

## Architecture

See [`docs/handoff/00-plan.md`](docs/handoff/00-plan.md). Short version: `/api/*` runs the Hono app first (correlation id, session guard, rate limit, routes). Everything else is served from static assets with a single-page-app fallback.

## One-time owner steps

1. Create a Turnstile widget for `nightdesk.09-09-09.com` and note the site key and secret.
2. Set the Worker secrets: `npx wrangler secret put PARTNER_API_KEY`, `PARTNER_API_BASE_URL`, `TURNSTILE_SECRET_KEY`, `SESSION_SECRET` (a random string of at least 32 characters). `wrangler deploy` fails if one is missing.
3. Set `vars.TURNSTILE_SITE_KEY` in `wrangler.jsonc` and the `TURNSTILE_SITE_KEY` GitHub variable (used for the browser build).
4. GitHub repository secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `BUMP_TOKEN` (fine-grained token with contents and pull requests write). Repository variables: `HEALTH_URL` (`https://nightdesk.09-09-09.com/api/health`), `SDK_FREEZE` (set to `true` on Dec 2, 2026), `TURNSTILE_SITE_KEY`.
5. Branch protection on `main`: require the jobs `typecheck`, `lint`, `test`, `e2e`, `theme-guard`, and enable auto-merge.
6. DNS: the custom domain in `wrangler.jsonc` needs `09-09-09.com` on the same Cloudflare account. Keep `workers_dev: true` until it resolves.
7. The `namespace_id` values `1001` to `1004` in `ratelimits` must not collide with other Workers on the account. Change them if they do.

## Judge instructions

The app is live at https://nightdesk.09-09-09.com and needs no account.

1. Open the site. You may see a short Cloudflare Turnstile check first. The brand lamp on the dot of the i in "Night Desk" switches between Witching Hour (the default, with motion and sound) and Lights On (a plain list, no motion).
2. Search for a destination, dates and guests. Walk the hall (or use the flat list) and open a hotel.
3. Pick a room key, fill in the guest ledger and hold the thumbprint to sign (Enter or Space signs at once).
4. On the payment page press Pay. Payment is in Stripe test mode and no real card is charged. The payment page shows the Stripe test-card details to use; they are also in the private notes of the submission form.
5. You come back to the confirmation page, where the ferry crosses while the booking confirms, then the Deed of stay shows the booking code. The booking is made on the partner's staging system.

Nothing in the haunting blocks or delays the booking. Hotel names, photographs and terms are the partner's own; the invented text about the house is fiction.

The last free minute sits in each key's cancellation terms on a hotel page: the last minute you can cancel at the current fee, and what cancelling costs from the minute after. Pressing "Take this key" accepts those terms; at Witching Hour the clock strikes the deadline and the clerk stamps "Accepted" into the ledger while the booking moves on. A fixed sample is at https://nightdesk.09-09-09.com/gallery#last-free-minute, on any date: the clock stands at 8 Dec 2026, 17:59 UTC, with USD 162 to cancel from 18:00. Press "Take this key (sample)" to hear the strike and see the stamp; it books nothing.

The design system, including a demonstration Deed of stay, is at `/gallery`.

## License

MIT. See [LICENSE](LICENSE).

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
| Payment, booking and confirmation (Stripe test mode, booking on the partner's staging system, the ferry and the Deed of stay) | Done. The Night Audit job, cancelling a booking and a partner API MCP server were dropped by the owner on 2026-11-26. Where the partner cannot confirm a cancellation deadline, the app says so instead of guessing (bugfix spec `cancellation-unconfirmed`). |
