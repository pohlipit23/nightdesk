---
inclusion: always
---

# Night Desk - current status

This is the single place for current project status. Keep it accurate after every spec task. Plain hyphens only.
Last updated: 2026-11-21 (specs 04 to 06 built outside Kiro). Hooks 1 to 5 exist in `.kiro/hooks/`.

## Phase 1

- Deadline: Nov 26 (payment page with an inactive Pay control).
- Specs 01 to 06 are done and built on local `main`. Nothing is pushed. Specs 04 to 06 were written and built by Claude Code outside Kiro on 2026-11-20 and 21 (`external` rows in `docs/kiro-log.md`).
- The Pay control is present and inactive. The WowPay or Stripe decision is due Nov 27.
- Live staging check 2026-11-21: one cart + prebook flow passed; findings in spec 06 tasks 5.12.
- `.kiro/specs/night-desk/requirements.md` is superseded. Do not implement from it.

## Changed outside Kiro on 2026-11-20

- All four Worker secrets are set on Cloudflare. `PARTNER_API_BASE_URL` is a required secret, not a var. Do not add it to `vars` in `wrangler.jsonc` (Wrangler rejects a name that is both).
- `/api/health` returns `status: "degraded"` plus `problems` (setting names only) when live config is incomplete. The deploy health check requires status ok and `fixtureMode: false`.
- `npm run deploy` runs `scripts/predeploy-guard.mjs` first and refuses a `FIXTURE_MODE=true` build.
- The Turnstile site key comes only from `wrangler.jsonc` vars (test key for dev and e2e; a production build without a key fails).
- `public/_headers` sets CSP and security headers for assets; Hono `secureHeaders` covers `/api/*`. Update the CSP for new image hosts or scripts.
- `contract:live` loads under Node type stripping. Do not use TypeScript parameter properties in files it imports.

## Owner blockers

- Staging destinations that return refundable hotels.
- WowPay or Stripe decision, due Nov 27.
- GitHub Actions secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and variable `HEALTH_URL`. Every deploy run so far has failed.
- Kiro credits, to request before Dec 1.

## Owner review (details in each spec's `design.md` "Open for owner")

- WCAG 2.5.3 naming: costume controls are named costume word plus plain meaning (for example "Knock, search hotels"), which deviates from the plan's literal name "Search hotels".
- Restored mock scenery: the figure's eyes at Witching Hour (versus "no faces"), raked COME IN, claw marks on doors, tallies bound to nights, the hall-mouth sconce.
- 05 OQ1: the "search again" stopgap, because the proxy rejects `property_id`. OQ2: the `UNZONED_LABEL` wording.
- 06: the title option key and the five staging values; 24 h retention; 3 open stays; child traveler fields; an unknown-outcome hold keeps its slot up to 24 h.
- Tax above the total and negative totals: how to flag and where to reject.
- Token requests pending in `docs/handoff/token-requests.md`: nail size, 3px rule width, 15px and 17px text sizes.
- `.kiro/settings/permissions.yaml` history (67f6f63, 5e4a5a5) contains a local Windows user path. The current file is clean; history is not rewritten.

## Unresolved design questions

- `--nd-gouge` versus R02.8.9 (mark shadow tokens).
- Confirm the motion flag in RakedText (design-system design.md, open questions).
- Whether the primary Button using `--nd-blood` at Lights On breaks the "no blood" rule.

## Open findings

- 05 task 5.5: the manual screen reader pass (NVDA and VoiceOver) and the contrast check from real token values are not done.
- 03 partner-proxy: F1 to F14 fixed. The flaky P03.26 is fixed (exact minor-unit maths at half-cent ties, merge c0c9989).
- 03 for the SPA: pass `searchId` back exactly as received (session bound, and since 2026-11-21 bound to dates, party and currency); places returns `{places}` only; search rejects `property_id`; `filter.priceMax` is the whole-stay price in major units; `fees` is `{mandatory, optional}`; `CancellationStep.to` can be null.
- 01 foundation: F1 to F7 fixed. The siteverify hostname and action check is only exercised on the deployed site with the real key.
- 02 design-system: F1 to F10 fixed. Open: at Lights On and under reduced motion the dialog backdrop is a 0s cut (conflicts with R02.3.6, token request); ambient bed CPU use is a manual check.

## Hooks

Hooks live in `.kiro/hooks/` and are specified in `docs/handoff/hooks.md`. Scripts: `scripts/secret-guard.mjs`, `scripts/deploy-gate.mjs`, `scripts/kiro-log.mjs`.
