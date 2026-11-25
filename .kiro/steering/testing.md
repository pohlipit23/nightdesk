---
inclusion: always
---

# Night Desk - testing

## Tools

| Layer | Tool | Runs against |
|---|---|---|
| Worker routes, PartnerClient, Durable Object | Vitest with the Cloudflare Workers integration | Workers runtime, fixture mode |
| Pure logic and the state machine | Vitest plus fast-check property tests | Node |
| React components | Vitest plus Testing Library, and the UI SDK testing kit for keyboard, focus and ARIA | jsdom |
| Main flow | Playwright plus axe | Built app, fixture mode |

Check the Cloudflare docs MCP for the current Workers test package and config before setting it up. Check the bundled UI SDK docs for its testing kit.

## Hard rules

- CI and local tests run with `FIXTURE_MODE="true"`. No test ever calls the live partner API.
- No test depends on the network, the clock or random values without control. Inject the clock. Seed fast-check failures into a regression case.
- A spec task is not done until its tests pass and `npm run typecheck` is clean.
- Do not delete or weaken a failing test to make a task pass. Fix the code, or ask the owner.
- Keep the property tests Kiro generates from spec correctness properties. They are hackathon evidence.

## Property tests to write

State machine (`worker/stay/`):

- A stay never moves backward except through an explicit restart.
- `prebooked` is reachable only when travelers and contact are both saved.
- `ready_for_payment` is reachable only from a prebook with no error items.
- An acknowledged price is the price carried into `ready_for_payment`.
- From any state, an invalid event leaves the state unchanged and returns `invalid_state`.
- `expired` and `failed` are terminal apart from restart.
- Replaying the same event twice gives the same state as applying it once, for every event that is meant to be idempotent.

Price maths:

- The breakdown lines (room, taxes, fees) sum exactly to the total, in minor units, for any input.
- On-site fees are listed separately and are never included in the amount due now.
- Per-night price times nights equals the room total within the rounding rule, and the rounding rule is stated in one place.
- No breakdown line is negative unless it is a discount line.

Cancellation timeline:

- Segments are ordered by start time and do not overlap.
- Segments cover the whole span from now to check-in with no gaps.
- The cancellation cost never decreases over time.
- "Free cancellation" is shown only if a segment with zero cost exists and its end is in the future.

Dates and occupancy:

- Nights equal the calendar-day difference between check-out and check-in, for any pair of dates and any time zone.
- Check-out is always after check-in in any search request the client builds.
- Every traveler in a request has a `room` that exists in the chosen offer.
- Moon phase (stretch): the phase function is periodic and returns a value in range for any date.

Backend:

- Cache keys: two requests that differ only in parameter order or letter case of the query produce the same key; requests that differ in dates, guests or currency never do.
- Error mapping: any partner error object maps to exactly one code from the list in `api-contract.md`, and the output never contains the partner key or raw upstream text.
- Search progress: for any sequence of results arriving during one search, the number of lit lamps in the hall never decreases and never exceeds the number of results received.

Payment (amended 2026-11-25, payment spec). Each test carries the tag comment `// Feature: payment, Property N: <title>` and runs at least 100 times. No test calls Stripe or the live partner API: the fixture gateway stands in for Stripe.

1. Payment states are reachable only in order: `paying` only from `ready_for_payment`, `booking` only from `paying`, `confirmed` needs a booking code, and `confirmed`, `booking_failed` and `expired` are terminal (`worker/stay/machine.test.ts`).
2. An invalid event leaves the state unchanged and returns `invalid_state`, in both phases (`worker/stay/machine.test.ts`).
3. Replaying `PAYMENT_CONFIRMED` gives the same state as applying it once (`worker/stay/machine.test.ts`).
4. The acknowledged total is the total carried into `booking` (`worker/stay/machine.test.ts`).
5. `book` is posted at most once per stay, under repeated presses, repeated alarms, concurrent calls, restarts and timeouts. A timeout leaves the stay in `booking` and never posts a second `book` (`worker/stay/stay-service.test.ts`).
6. A failed `book` maps to exactly one code from `api-contract.md` with a guest-safe message, and no output contains the partner key, partner text or a booking reference (`worker/partner/errors.test.ts`).
7. The Stripe session amount in minor units equals the acknowledged total, for any amount and currency (`worker/payment/stripe-gateway.test.ts`, `describe("properties")`: 300 runs over 0-, 2- and 3-decimal currencies including ISK and UGX, plus the refusal of an amount the provider would round, before any call).

Also covered (task 3.4, in `worker/stay/hosted-payment.test.ts`, `worker/payment/*.test.ts` and `worker/routes/stays.test.ts`): a cancelled or unpaid session gives `payment_failed`, a mismatched amount is refused and refunded, calling check twice settles once, a refund happens exactly once and only on a definite failure, and no response contains the key or raw Stripe text.

Raked marks:

- Every raked value has an equal text twin: for any value drawn by `RakedText` or `Tally`, the plain text in the DOM equals the value drawn.

## End-to-end

One Playwright suite walks the main flow in fixture mode: session, destination, dates, guests, search, results, property, pick a room, ledger, prebook, payment page.

- Run it at each fright level: `lights-on`, `witching-hour` (amended 2026-11-21, UI redesign): Dusk is removed).
- Run axe on every page of the flow at every level. Zero serious or critical violations.
- (amended 2026-11-22, owner ruling: "ignore the OS setting, always animate") Run it once at Lights On and assert no ambient animation is running, and once with `prefers-reduced-motion: reduce` emulated at Witching Hour and assert the motion still plays (the Walker walks, Walk on runs the track's transform transition). The OS setting never selects the motion-free profile; only Lights On does.
- (amended 2026-11-21, UI redesign) At Lights On (the only reduced-motion state since 2026-11-22) also assert no canvas loop runs and every page turn and the hall camera move are cuts. A guard test fails if `getContext(` or `requestAnimationFrame` appears under `src/` outside `src/components/blood/` and its short list of existing allowances.
- Complete the whole flow by keyboard only in one test.
- The axe run and the keyboard-only run must both pass with the hall at Witching Hour and with the flat list at Lights On (amended 2026-11-21, UI redesign)).
- Assert that every raked value on the page has an equal text twin.
- Cover the unhappy paths: empty results, rate limited with countdown, offer expired, price changed and acknowledged, prebook with error items.
- (amended 2026-11-25, payment spec) The flow continues through Pay to the Deed of stay (`e2e/payment-flow.spec.ts`; the preview Worker runs `PAYMENT_PROVIDER=test-balance` under `ND_E2E`). Unhappy paths: balance short, booking failed, booking pending. For `stripe-test` (task 3.4, `e2e/stripe-payment.spec.ts`, the `stripe-test` Playwright project on a second preview server, PAYMENT_PROVIDER `stripe-test` in fixture mode), Playwright intercepts the navigation to `https://checkout.stripe.com` with `page.route` and fulfils it with a redirect to the success or cancel URL; no checkout page ships. It covers the happy path to a Deed, a cancelled return, an expired and an unpaid session, and a return visited twice, with axe at both levels. The fixture gateway picks its scenario from the trials rooms `nd-fixture-offer-pay-<cancelled|expired|unpaid>`.

## Hooks that run tests

See `docs/handoff/hooks.md`. Worker tests run on save of `worker/**`. The deploy gate blocks `wrangler deploy` unless typecheck and all tests pass.
