# Design: Test payment

Spec 08. Requirements: `requirements.md`.

## Source facts (https://developers.altovo.io)

- `book` takes `X-Shopping-Id`, `X-Vertical: hotel` and `{vertical: "hotel", accept_tnc: true}`. It returns `{transaction_id, booking_code, status: "processing"}`. `GET /bookings/{code}` then reads `success` or `failed`.
- `book` is not idempotent and can take 240 s. After a timeout, read `GET /shopping/bookings` with the cart's `X-Shopping-Id` and never re-post. A second post can double-debit.
- A short balance returns 402 `BFF-PAY-INSUFFICIENT` and debits nothing. If every product fails, Altovo refunds the debit itself.
- Re-read `openapi.json` on the portal before writing the schemas. Verify Durable Object alarm limits and retry-on-throw in the Cloudflare docs before relying on them (`tech.md`).

## Existing seams

`PaymentProvider.begin()`, `followPaymentStart`, `PaymentPage`'s `staysInApp` seam (plays the hands-on-glass turn for an in-app hand-off), `judge-notice.ts`, the phase 2 state names in `shared/schemas/stay.ts`, `EDGES` containing `ready_for_payment` to `paying`, and `transition(..., {phase: 2})`. `StayView` is re-parsed strictly by the route, so new fields go in the shared schema. Only `worker/partner/` knows partner paths; the new `worker/payment/` owns Stripe.

## States

```mermaid
stateDiagram-v2
    ready_for_payment --> paying: BEGIN_PAYMENT
    paying --> booking: PAYMENT_CONFIRMED
    paying --> payment_failed: PAYMENT_FAILED
    payment_failed --> ready_for_payment: RESTART_PAYMENT (hold alive)
    booking --> confirmed: BOOK_CONFIRMED
    booking --> booking_failed: BOOK_FAILED
    ready_for_payment --> expired: EXPIRE
```

`paying`, `booking`, `confirmed`, `payment_failed` and `booking_failed` are never expired by the hold alarm. `confirmed`, `booking_failed` and `expired` are terminal.

## Flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Worker route
    participant S as StaySession DO
    participant G as PaymentGateway (Stripe)
    participant P as Partner API
    B->>W: POST /api/stays/:id/payment {acceptTerms}
    W->>S: beginPayment
    alt test-balance
        S->>S: paying, then booking, alarm now
    else stripe-test
        S->>G: create Checkout Session (acknowledged total)
        S-->>B: redirect URL, state paying
        B->>G: pays on the hosted page
        B->>W: return to /confirmation, POST payment/check
        S->>G: retrieve session, verify paid, amount, currency
        S->>S: booking, alarm now
    end
    S->>S: write book_started
    S->>P: POST /shopping/book (once only)
    S->>P: GET /bookings/code until success or failed
    S->>S: confirmed, or booking_failed (refund a Stripe charge once)
    B->>W: GET /api/stays/:id (poll)
```

## Worker

- **Partner client** (`worker/partner/partner-client.ts`, `shopping.ts`, `fixtures.ts`): `book`, `bookingByShopping`, `getBooking`; `TIMEOUT_BOOK_MS = 240_000`; no retry (`shouldRetry` already never retries a POST). Fixtures (invented): `shopping-book.processing`, `shopping-book.insufficient`, `bookings.success`, `bookings.processing`, `bookings.failed`, `shopping-bookings.found`, `shopping-bookings.not-found`. Fixture scenarios follow the existing offer-id and cart-id pattern (`scenarioOfShoppingId`).
- **Error mapping** (`worker/partner/errors.ts`): 402 maps to `partner_unavailable` with a message saying nothing was charged. `BookingFailed` and a 502 with a `booking_code` map to existing codes. Partner text never reaches a body.
- **Machine** (`worker/stay/machine.ts`): new events and edges; the service passes `{phase: 2}` when `PAYMENT_PROVIDER` is not `none`. Extend `StayFailure` with `payment_failed` and `booking_failed`.
- **Record** (`worker/stay/store.ts`): add optional `payment` (`mode`, `status`, `stripeSessionId`, `chargeRef`), `bookStartedAt`, `booking` (`code`, `status`) and `settleAt`. `isStayRecord` keeps accepting old records. `toView` exposes only `payment: {mode, status}` and `booking: {code, status} | null`.
- **Service** (`worker/stay/stay-service.ts`): `beginPayment(owner, {acceptTerms}, cid)`, `reconcilePayment(owner, cid)` and `settle()` called from `alarm()`. `nextAlarmAt` takes `settleAt` into account. `settle` never throws after `book_started`; it records the outcome and reschedules.
- **Durable Object** (`worker/stay/StaySession.ts`, `api.ts`): the new methods run inside the serial lock.
- **Routes** (`worker/routes/stays.ts`): `POST /:id/payment` and (Task 3) `POST /:id/payment/check`, both with strict schemas, owner check, `no-store`, session guard and body limit.
- **Config** (`worker/lib/config.ts`, `session.ts`, `health.ts`, `wrangler.jsonc`, `.dev.vars.example`): `PAYMENT_PROVIDER` var (`test-balance` in `wrangler.jsonc` since task 2.4, it was `none` before; the Worker tests bind `test-balance` themselves), `STRIPE_SECRET_KEY` secret (Task 3).
- **Stripe** (`worker/payment/`, Task 3): `PaymentGateway`, fixture gateway, Stripe gateway over `fetch` (form-encoded bodies, `Idempotency-Key` per stay). Amount in minor units from `shared/currency` exponents.

## App

- `src/lib/api/`: `startPayment(stayId)` and `checkPayment(stayId)`.
- `src/features/payment/`: `getPaymentProvider(view)`; `PaymentStart` gains `{kind: "route", path}`; providers `test-balance` and (Task 3) `stripe-test`; `noop` stays for `none`.
- `src/lib/stay/`: `useStay` polls while `booking`; the stay-to-route helper maps `paying`, `booking`, `confirmed`, `payment_failed`, `booking_failed`.
- `src/features/confirmation/`: live view, built on the existing Deed component in `src/components/deed/`.

## Copy (draft, to be checked against `copy-voice.md`)

- Pay note: "Pressing Pay accepts the cancellation terms shown above."
- Judge notice, test-balance: "Test mode. No card is charged."
- Judge notice, Stripe: "Test mode. Use card 4242 4242 4242 4242, any future date, any three digits."
- Waiting: "The desk is confirming your booking with the hotel. This can take a minute."
- Booking failed: "The hotel did not confirm this booking. Nothing was charged. Search again for another room."
- Cancelled return: "Payment was cancelled. Nothing was charged."

## Testing

See `tasks.md`. All tests run in fixture mode; the Stripe fixture gateway stands in for Stripe; Playwright intercepts the navigation to the Stripe origin with `page.route`, so no fixture checkout page ships.

## Risks and open items

- The first live staging book must confirm the open risk about non-lead guests reaching the hotel gateway with `title` and `last_name` null. Needs the owner's go-ahead because it debits the staging balance.
- Without a webhook, a Stripe payment is booked only when the guest returns to the confirmation link.
- The `book` response may carry no total. If the booking record has none, the mismatch check is skipped and logged as unavailable.
- Confirmed stays are purged after 24 h, so the Deed link stops working then.
