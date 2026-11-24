---
inclusion: always
---

# Night Desk - current status

This is the single place for current project status. Keep it accurate after every spec task. Plain hyphens only.
Last updated: 2026-11-24 (Deploy pipeline green; earlier: UI redesign built and integrated, specs 04 to 06 built outside Kiro). Hooks 1 to 5 plus a status-update hook exist in `.kiro/hooks/`; steering reconciled with the code.

## Phase 1

- Deadline: Nov 26 (payment page with an inactive Pay control).
- Specs 01 to 06 are done and built on `main`, which is in sync with GitHub (`nightdesk/main`). Deploy run 45360324499 (2026-11-24, d65ce7b) was green end to end with 249 e2e passed and `https://nightdesk.09-09-09.com/api/health` returned status ok, fixtureMode false. Specs 04 to 06 were written and built by Claude Code outside Kiro on 2026-11-20 and 21 (`external` rows in `docs/kiro-log.md`).
- The Pay control is present and inactive. The WowPay or Stripe decision is due Nov 27.
- Live staging check 2026-11-21: one cart + prebook flow passed; findings in spec 06 tasks 5.12.
- `.kiro/specs/night-desk/requirements.md` is superseded. Do not implement from it.

## Owner UAT 1 (2026-11-21, built outside Kiro)

- Local dev runs against real staging: `.dev.vars` has `FIXTURE_MODE=false`. Tests and e2e stay in fixture mode.
- Search door: price ceiling and hotel name filters removed; the calendar opens when a date input takes focus; boxed fields. `filter.name` stays in the API for the property page stopgap.
- Ledger: only the lead guest's title, given name, family name and email. Other guests send `type`, `room`, `age` only; no phone, address, country or birthday is sent. Spec 06 records the partner evidence.
- Witching Hour now differs from Dusk in the hall and on room door, ledger, payment and notices. The search door has no touch yet. (Superseded by the UI redesign below: Dusk is removed and the door is the talking board.)
- Back from the ledger shows the hall at Witching Hour and the plain list at Lights On, as designed (e2e added; Dusk was removed by the UI redesign).

## Owner UAT 2 (2026-11-21)

- Any rate can be booked: only an expired offer is blocked; non-refundable and closed-window rates show their terms on the fob. The Worker no longer refuses them. Specs 05 and 06 requirements still say refundable only and need amending.
- Session hint cookie `nd_session_hint=1` (readable, no id) is set with the session; the SPA makes the session first when it is absent.
- The hall now turns on the ambient bed; it was never started before.

## UI redesign (2026-11-21)

- Spec written: `.kiro/specs/ui-redesign/` (`requirements.md`, `design.md`, `tasks.md`, spec 07), from `docs/plans/2026-11-21-ui-redesign-plan.md`. Steering amended the same day (marked "(amended 2026-11-21, UI redesign)"): `night-desk-design.md`, `copy-voice.md`, `product.md`, `testing.md`, `structure.md` and the property-and-key-rack spec.
- W1 to W5 are built and merged to local `main` (built outside Kiro by Claude Code in worktrees, `external` rows in `docs/kiro-log.md`): W1 two fright levels and the hidden brand lamp; W2 talking board search door; W3 light under the doors and the camera walk-in; W4 blood engine, hands on the glass, signed ledger, countersigned payment, Deed of stay component and email template; W5 integration, an ocr review of the whole redesign (two rounds, 156 findings triaged, every real one fixed) and the docs. Dusk and the fright dial are gone; the lamp (name "Lights on, plain list, no motion" / "Lights off, the hall", no `aria-pressed`) is the only fright control. Not pushed.
- Left for the redesign: the Deed of stay page and the confirmation email are built but not wired. `/confirmation/:stayId` renders only the not-found or lapse state, `shared/email/deed-email.ts` has no send path, and the payment to confirmation page turn is unreachable until a provider returns in-app. All three are phase 2 (shown in `/gallery` from the fixture-only booked demo). Also left: task 5.5, the manual browser pass (a screenshot of each scene at both levels and at phone width), and the manual screen reader pass.
- Rules changed: Dusk removed (two levels); `--nd-blood-wet` allowed in `src/components/blood/` and, for marks only (fill, stroke, background, border, shadow), in the ledger, payment and confirmation features (the token lint keeps it off money and body text, as built at W5); the gore ban narrowed to "no wounds on people, no faces, no threats to the guest"; a documented 44 px exception for the hidden lamp; canvas animation allowed in `src/components/blood/` only.
- Whole-number prices (amended 2026-11-22, owner request): every price a guest sees is a whole major unit, rounded to the nearest unit with halves up, for display only (`formatMoney(m, { whole: true })`): the results hall and list, the room door (plates, keys, reserve bar, closet, curse clause), the ledger stay summary and its price shift notice. The payment page keeps exact cents. The deed of stay and its email also keep exact amounts (a receipt of the charge) until the owner says otherwise. Partner text lines "due at the hotel" are shown as sent.
- Owner review: the 24 px lamp on touch, and whether "Countersigned by the night desk" is the desk's voice (design.md "Open for owner").
- Owner decisions: the Deed of stay page and the confirmation email are designed now and wired in phase 2 (shown in `/gallery` and a fixture-only booked demo); initial JS may rise from 200 KB to 215 KB gzip only if the board still overshoots after its costume loads as its own chunk.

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
- GitHub Actions secret `BUMP_TOKEN` for the scheduled "UI SDK bump" workflow (checkout fails with "Input required and not supplied: token" without it). The Cloudflare deploy secrets and variables are set and the deploy works.
- Kiro credits, to request before Dec 1.

## Owner review (details in each spec's `design.md` "Open for owner")

- WCAG 2.5.3 naming: costume controls are named costume word plus plain meaning (for example "Knock, search hotels"), which deviates from the plan's literal name "Search hotels".
- Restored mock scenery: the figure's eyes at Witching Hour (versus "no faces"), raked COME IN, claw marks on doors, tallies bound to nights, the hall-mouth sconce.
- 05 OQ1: the "search again" stopgap, because the proxy rejects `property_id`. OQ2: the `UNZONED_LABEL` wording.
- 06: the title option key and the five staging values; 24 h retention; 3 open stays; an unknown-outcome hold keeps its slot up to 24 h. Child traveler fields are closed by the minimal checkout.
- 06 supplier risk: non-lead guests reach the hotel gateway with `title` and `last_name` null; the gateway may reject after the balance debit. The first live staging book must confirm.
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

Hooks live in `.kiro/hooks/` and are specified in `docs/handoff/hooks.md`. Scripts: `scripts/secret-guard.mjs`, `scripts/deploy-gate.mjs`, `scripts/kiro-log.mjs`, `scripts/hook-run.mjs`. Hook 6 (accessibility check on agent stop) is not created. The status-update hook (`update-documentation-after-task.json`, on PostTaskExec) is not in `hooks.md`.
