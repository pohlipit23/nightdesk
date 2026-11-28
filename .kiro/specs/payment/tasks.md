# Implementation Plan: Test payment

## Overview

Four tasks. Task 1 is the Worker, Task 2 is the app plus deploy with the test-balance provider, Task 3 is Stripe test mode (fixture-first, live when the owner supplies a key), Task 4 is the close-out. Status checked 2026-11-26: the code for 1.1 to 3.4 is committed on `main` (fc755b2) and merged with `nightdesk/main` (d59ce3e), not pushed and not deployed. The full gate passed (4.2). The live steps need the owner (a go-ahead and a Stripe test key). Requirements: `requirements.md`. Design: `design.md`.

Conventions that apply to every task:

- All tests and CI run with `FIXTURE_MODE="true"`. No test calls the live partner API or Stripe. Inject the clock; seed fast-check regressions; keep property tests as hackathon evidence (tag comment `// Feature: payment, Property N: <title>`, at least 100 runs).
- A task is done only when its tests pass and `npm run typecheck` and `npm run lint` are clean. Do not delete or weaken a failing test.
- Do not edit `src/theme/tokens.css`, `tokens.ts`, `fonts.css` or `fonts/`.
- No secrets, key-shaped strings, `.dev.vars` content, real booking codes, supplier references or real personal data in the diff. Do not log request or response bodies that contain guest details.
- Commands shown to the owner are single-line PowerShell. Scripts run on Windows and Linux.
- Keep `status.md` accurate after each task and append one line per meaningful session to `docs/kiro-log.md`.

## Tasks

- [x] 1. Worker: book calls, payment states and test-balance payment
  - Objective: take a stay from `ready_for_payment` to `confirmed` through the API in fixture mode.
  - [x] 1.1 Partner calls
    - Re-read `openapi.json` on the portal. Add `book`, `bookingByShopping` and `getBooking` to `PartnerClient` with tolerant schemas in `worker/partner/shopping.ts`, and the invented fixtures listed in `design.md`.
    - `book` has a 240 s timeout and no automatic retry. Send `accept_tnc: true` only when the guest accepted.
    - Map 402 `BFF-PAY-INSUFFICIENT`, `BookingFailed` and a 502 carrying a `booking_code` to existing error codes with guest-safe messages.
    - _Requirements: R08.1_
  - [x] 1.2 State machine and view
    - Add `PAYMENT_CONFIRMED`, `PAYMENT_FAILED`, `RESTART_PAYMENT`, `BOOK_CONFIRMED` and `BOOK_FAILED` with their edges in `worker/stay/machine.ts`. Extend `StayFailure` and `StayView` (`payment`, `booking`). Phase 2 only when `PAYMENT_PROVIDER` is not `none`.
    - _Requirements: R08.2_
  - [x] 1.3 Route and service
    - Add the `PAYMENT_PROVIDER` var (default `test-balance` in `wrangler.jsonc`, env schema, health report, `.dev.vars.example`).
    - Add `POST /api/stays/:id/payment {acceptTerms: true}`, `beginPayment` and `settle` in the service and Durable Object. Check Durable Object alarm behaviour in the Cloudflare docs first. Extend `nextAlarmAt` for `settleAt`.
    - After booking, compare the booking's recorded total with the acknowledged total and log a mismatch without guest data. Close the registry slot on terminal states.
    - _Requirements: R08.3, R08.4_
  - [x] 1.4 Docs
    - Amend the route table in `docs/handoff/00-plan.md` and `.kiro/steering/api-contract.md`. Record Stripe replacing WowPay in `product.md`, `00-plan.md` and `status.md`. Add `PAYMENT_PROVIDER` to `tech.md`.
  - [x]* 1.5 Property tests
    - **Property 1: Payment states are reachable only in order.** `paying` only from `ready_for_payment`; `booking` only from `paying`; `confirmed` needs a booking code; `confirmed`, `booking_failed` and `expired` are terminal.
    - **Property 2: An invalid event leaves the state unchanged and returns `invalid_state`.**
    - **Property 3: Replaying `PAYMENT_CONFIRMED` gives the same state as applying it once.**
    - **Property 4: The acknowledged total is the total carried into `booking`.**
    - **Property 5: `book` is called at most once per stay** under repeated `beginPayment`, repeated alarms, concurrent calls and timeouts. A timeout leaves the stay in `booking` and never posts a second `book`.
    - **Property 6: Any partner error object maps to exactly one code in `api-contract.md`** and never leaks the key or raw upstream text.
    - Route tests: schema, ownership, 404 on another session's stay. 402 gives `booking_failed` with no refund wording.
  - Demo: a Vitest integration test walks a held stay to `confirmed` with a fixture booking code. `npm run test:worker` and `npm run typecheck` pass.

- [ ] 2. App: Pay, confirmation page and end-to-end flow, then deploy
  - Objective: a guest in fixture mode presses Pay and reaches the Deed with a booking code.
  - [x] 2.1 Provider and payment page
    - `startPayment(stayId)` in `src/lib/api/`. `getPaymentProvider(view)` reads `view.payment.mode`. Add `{kind: "route"}` to `PaymentStart` and the `test-balance` provider; keep `noop` for `none`. Pay becomes available and `SkipPayment` is hidden. The in-app hand-off uses the `staysInApp` seam.
    - The Pay note says that pressing Pay accepts the terms. Judge notice: "Test mode. No card is charged."
    - _Requirements: R08.6.1, R08.6.2_
  - [x] 2.2 Stay routing and confirmation page
    - Extend `useStay` and the stay-to-route helper in `src/lib/stay/` for the five new states.
    - Wire `/confirmation/:stayId` to the live `StayView`. Read `src/features/confirmation/index.tsx` and `demo-state.ts` first and keep the `/gallery` demo working.
    - All strings follow `copy-voice.md`. All styling follows `night-desk-design.md`.
    - _Requirements: R08.6.3, R08.6.6_
  - [x]* 2.3 Tests
    - Component tests for the provider factory, Pay and the confirmation states.
    - Extend the Playwright main flow through payment to the Deed at `lights-on` and `witching-hour`: axe on the new page (zero serious or critical), one keyboard-only run, the Lights On motion assertions. Unhappy paths: balance short, booking failed, booking pending.
  - [x] 2.4 Deploy configuration and local check
    - `PAYMENT_PROVIDER` in `wrangler.jsonc` set from `none` (its value until task 2.4) to `test-balance`. `npm run dev` in fixture mode completes search to Deed.
    - _Requirements: R08.4.4_
  - [x] 2.5 Deploy through CI (owner go-ahead; done 2026-11-26 with `stripe-test`, commit a33b58d, so the deployed build never ran `test-balance`)
    - After 4.2 is green and the work is committed, deploy through CI with `PAYMENT_PROVIDER=test-balance`. Once deployed, any session can press Pay and debit the staging balance, so wait for the owner's go-ahead. Check `/api/health` reports `paymentProvider` `test-balance` and status ok.
    - _Requirements: R08.4.4, R08.7.3_
  - [ ] 2.6 One real staging booking (owner go-ahead)
    - Run one real booking from the deployed or local app against staging. It debits the staging balance and tests the open risk that non-lead guests reach the hotel gateway with `title` and `last_name` null. Record the result, with no real booking code, in `status.md` and `docs/kiro-log.md`.

- [ ] 3. Stripe test mode (fixture-first, live when the owner has a key)
  - Objective: add hosted Checkout as the `stripe-test` provider.
  - [x] 3.1 Worker
    - `worker/payment/` with `PaymentGateway`, a fixture gateway and a Stripe gateway. `beginPayment` for `stripe-test` moves to `paying`, stores the session id and returns `{kind: "redirect", url}`.
    - `reconcilePayment` retrieves the session, verifies paid plus amount plus currency, moves to `booking` and reuses `settle`. Add `POST /api/stays/:id/payment/check`.
    - `STRIPE_SECRET_KEY` secret, validated as `sk_test_` or `rk_test_`; health `degraded` otherwise. Refund once on a definite `booking_failed` after a charge; never on an unknown outcome.
    - Extend `scripts/predeploy-guard.mjs` to refuse live-key shapes and unknown `PAYMENT_PROVIDER` values.
    - _Requirements: R08.5, R08.7.3_
  - [x] 3.2 App
    - `stripe-test` provider whose `begin` posts to `/payment` and returns a redirect. Restrict `followPaymentStart` to `https://checkout.stripe.com`.
    - On return, the confirmation page calls `payment/check`, then polls. It never trusts the URL. A cancelled return goes back to the payment page with "Payment was cancelled. Nothing was charged." using `RESTART_PAYMENT`.
    - Judge notice with the test card. Confirm the CSP in `public/_headers` needs no change for a top-level redirect.
    - _Requirements: R08.6.4, R08.6.5_
  - [x] 3.3 Docs
    - Amend `api-contract.md` (new route), `tech.md` (`STRIPE_SECRET_KEY`), `structure.md` (`worker/payment/`), `security.md` (test keys only), `testing.md` (new properties) and `status.md`.
  - [x]* 3.4 Tests
    - **Property 7: The Stripe session amount in minor units equals the acknowledged total** for any amount and currency.
    - Cancelled or unpaid session gives `payment_failed`; a mismatched amount is refused; calling check twice settles once; the refund happens exactly once and only on a definite failure; no response contains the key or raw Stripe text.
    - Playwright intercepts the navigation to the Stripe origin with `page.route` and fulfils it with a redirect to the success URL. Cover cancel, expired and a double return.
  - Demo, fixture part (done): the fixture e2e passes.
  - [ ] 3.5 Live Stripe test (the Worker has a test key and the live build uses `stripe-test`; the result of the live run is not recorded, owner step)
    - The owner creates a Stripe account and gives me a test secret key (`sk_test_` or `rk_test_`). Set it with `wrangler secret put STRIPE_SECRET_KEY` using own CLI access, giving the owner a single-line PowerShell command for any step that is theirs. Flip `PAYMENT_PROVIDER` to `stripe-test`.
    - Run a real hosted-checkout test payment (card 4242 4242 4242 4242) that ends on a Deed with a staging booking code. Also try a cancelled return and a closed tab, and record what happens.
    - _Requirements: R08.5, R08.6.4, R08.6.5_

- [x] 4. Close-out
  - Objective: leave the repository green and committed so the live steps can run.
  - [x] 4.1 Resolve the merge conflict markers in `playwright.config.ts`
    - Done 2026-11-26. The merge of `nightdesk/main` conflicted with the two-server Stripe e2e setup. Kept the two servers and the `stripe-test` project, and took the incoming CI build command (`npx vite build` plus the bundle size check in CI, `npm run build` locally) for the main server. `npm run typecheck` is clean.
    - _Requirements: R08.7.1_
  - [x] 4.2 Run the full gate
    - `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:worker` and `npm run test:e2e` all pass with `FIXTURE_MODE="true"`. The `stay-gate` unit tests have timed out under load before; rerun them alone before treating one as a failure. Update `status.md` with the results.
    - Done 2026-11-26 on the merged tree: `typecheck` and `lint` clean; `npm run test:worker` 711 passed; `npm test` 3135 passed (215 files); `npm run test:e2e` 266 passed and 8 failed in the 15.5 min run, and all 8 passed on a rerun alone, so they were load flakes (`hall-motion-visible` walk-in, `ledger-scenarios` hold to sign, `performance` hall restore, `property` 410, two in `search`, two in `stay-flow`).
    - _Requirements: R08.7.1, R08.7.2_
  - [x] 4.3 Finish the merge and review the diff
    - Resolve the remaining conflict in `docs/kiro-log.md` (keep both sides' rows), then complete the merge commit. Check the diff for key-shaped strings, `.dev.vars` content and real personal data (`security.md`). Do not push without the owner's go-ahead.
    - Done 2026-11-26: both conflicts resolved (`playwright.config.ts`, `docs/kiro-log.md` with both sides kept), merge commit d59ce3e, key-shaped string scan of the diff found nothing. Not pushed. Three files stay modified and uncommitted that are not part of this spec: `src/components/blood/page-turn.css`, `src/features/payment/payment.css`, `src/theme/theme.test.ts` (the owner's motion audit work). Open: 13 hook rows in `docs/kiro-log.md` carry a local Windows path (`c:\Users\...`); clean them before pushing.
    - _Requirements: R08.7.2_

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. The testing steering rule asks to keep the property tests, so keep them.
- Each task references specific requirements for traceability.
- Tasks 2.6 and 3.5 are owner-gated (2.5 is done, see its line): 2.6 debits the staging balance, and 3.5 is the live Stripe run, which the owner has not recorded.
- There is no Stripe webhook. A guest who pays on Stripe and closes the tab is booked only when they return to the confirmation link (`payment/check`).
- Properties P1 to P7 are tagged `// Feature: payment, Property N` in the test files named in `status.md`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["1.4", "1.5"] },
    { "id": 4, "tasks": ["2.1"] },
    { "id": 5, "tasks": ["2.2"] },
    { "id": 6, "tasks": ["2.3", "2.4"] },
    { "id": 7, "tasks": ["3.1"] },
    { "id": 8, "tasks": ["3.2"] },
    { "id": 9, "tasks": ["3.3", "3.4"] },
    { "id": 10, "tasks": ["4.1"] },
    { "id": 11, "tasks": ["4.2"] },
    { "id": 12, "tasks": ["4.3"] },
    { "id": 13, "tasks": ["2.5"] },
    { "id": 14, "tasks": ["2.6"] },
    { "id": 15, "tasks": ["3.5"] }
  ]
}
```