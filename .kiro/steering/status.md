---
inclusion: always
---

# Night Desk - current status

This is the single place for current project status. Keep it accurate after every spec task. Plain hyphens only.
Last updated: 2026-11-20 (partner-proxy follow-ups done). Hooks 1 to 5 exist; they load on the next session start.

## Phase 1

- Deadline: Nov 26 (payment page with an inactive Pay control).
- Specs 01 foundation, 02 design-system and 03 partner-proxy are done and committed.
- Briefs 04 (search), 05 (property) and 06 (ledger and payment) have no spec yet. Do not start them without the owner.
- `.kiro/specs/night-desk/requirements.md` is superseded. Do not implement from it.

## Changed outside Kiro on 2026-11-20

- `PARTNER_API_BASE_URL` is a required secret, not a var.
- `/api/health` returns `status: "degraded"` plus `problems` (setting names only) when live mode lacks the partner base URL or key, or `SESSION_SECRET` is under 32 characters. The deploy health check requires status ok and `fixtureMode: false`.
- `npm run deploy` runs `scripts/predeploy-guard.mjs` first. It refuses a build with `FIXTURE_MODE=true`.
- The Turnstile site key comes only from `wrangler.jsonc` vars. Dev and e2e builds use the test key. A production build without a key fails.
- `public/_headers` sets CSP, HSTS, nosniff, Referrer-Policy and Permissions-Policy for assets. Hono `secureHeaders` covers `/api/*`. When adding partner image hosts or third-party scripts, update the CSP.
- `contract:live` loads under Node type stripping. Do not use TypeScript parameter properties in files it imports.

## Owner blockers

- None for partner access: the staging key and base URL are set locally and on Cloudflare.
- Staging destinations that return refundable hotels.
- WowPay or Stripe decision, due Nov 27.
- GitHub Actions secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and variable `HEALTH_URL`. Every deploy run so far has failed.
- Kiro credits, to request before Dec 1.

## Unresolved design questions

- `--nd-gouge` versus R02.8.9 (mark shadow tokens).
- Confirm the motion flag in RakedText (design-system design.md, open questions).
- Whether the primary Button using `--nd-blood` at Lights On breaks the "no blood" rule.

## Open findings

Each is a task under "Follow-ups from 2026-11-20 audit" in that spec's `tasks.md`.

- 03 partner-proxy: all follow-ups F1 to F14 fixed on 2026-11-20 (F9 by owner rule: destinations only, unknown types search by place id). Properties now run to P03.26.
- 03 partner-proxy behaviour changes for the SPA: `searchId` is now bound to the session (pass it back exactly as received), places returns `{places}` only, search rejects `location.type` `property_id`, and `filter.priceMax` is the whole-stay price in major units. Property `fees` is `{mandatory, optional}`, `onsitePayments` is `{currency, types}`, and `CancellationStep.to` can be null.
- Staging key checked on 2026-11-20: `contract:live` is clean for places, search and rooms (one rooms call timed out at the script's 10 s limit on the first run, then passed). A one-off check of 5 staging properties confirmed the F6 shape: `fees` is an object, `mandatory` is null or `<li>` HTML, `optional` is `<li>` HTML, `onsite_payments.currency` is a 3-letter code and `types` is a list. `contract:live` does not call property content yet.
- All four Worker secrets are set on Cloudflare (`PARTNER_API_KEY`, `PARTNER_API_BASE_URL`, `SESSION_SECRET`, `TURNSTILE_SECRET_KEY`). Do not add `PARTNER_API_BASE_URL` to `vars` in `wrangler.jsonc`: Wrangler rejects a name that is both a var and a required secret.
- 01 foundation: all fixed on 2026-11-20 (F1 to F7). The siteverify hostname and action check (R01.3.7) is skipped for test secrets, so it is only exercised for real on the deployed site with the real key.
- 02 design-system: follow-ups F1 to F10 fixed on 2026-11-20. Tailwind theme names are now single-prefixed (`rounded-1`, `font-ui`, `shadow-focus`). Still open: (c) at Lights On and under reduced motion the dialog backdrop is a 0s cut, which conflicts with R02.3.6 (token request in `docs/handoff/token-requests.md`, owner decision); the CPU use of the ambient bed is a manual check, not measured.
- Flaky test, partner-proxy: property P03.26 in `worker/partner/fixtures.test.ts` fails now and then on floating point at the 0.005 boundary (seed -1827988378, counterexample 5593.05).

## Hooks

Hooks live in `.kiro/hooks/` and are specified in `docs/handoff/hooks.md`. Scripts: `scripts/secret-guard.mjs`, `scripts/deploy-gate.mjs`, `scripts/kiro-log.mjs`.
