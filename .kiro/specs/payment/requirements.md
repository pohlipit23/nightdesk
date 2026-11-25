# Requirements: Test payment

Spec 08. Status: approved by the owner on 2026-11-25, not started.

## Problem

The Altovo partner API settles every booking from a pre-funded deposit balance. `POST /shopping/book` debits that balance and books the hotel in one call. `GET /shopping/payment/options` always returns one method, `offline` (balance). There is no card step on staging or in production. Night Desk needs its own test payment step in front of `book`.

Today the Pay control is inactive, `PartnerClient` has no `book` call, the state machine rejects the phase 2 edge, and `/confirmation/:stayId` renders only the not-found or lapse state.

## Decisions (owner, 2026-11-25)

- Two providers behind one switch, the `PAYMENT_PROVIDER` var: `none`, `test-balance`, `stripe-test`.
  - `test-balance`: no card. Pay books at once from the partner balance. Ships first.
  - `stripe-test`: Stripe hosted Checkout in test mode, then the same booking path.
- The owner has no Stripe account yet. Stripe is built and tested in fixture mode and goes live only when the owner supplies a Stripe test secret key.
- The existing staging balance and the existing limits (3 open stays per session plus the rate limit) are enough. No new caps and no per-email limit. Each live booking debits the staging balance; the owner accepts that.
- Out of scope: the Stripe webhook, the confirmation email, cancel, the Night Audit job, the coin sound cue, the night porter. WowPay is dropped.
  - Consequence of no webhook: a guest who pays on Stripe and closes the tab is not booked until they return to the confirmation link.
- Confirmed stays are purged after the existing 24 h retention (assumption).

## Requirements

### R08.1 Partner booking calls

1. `PartnerClient` SHALL expose `book`, `bookingByShopping` (`GET /shopping/bookings`) and `getBooking` (`GET /bookings/{code}`), with tolerant schemas and invented fixtures.
2. `book` SHALL use a 240 s timeout and SHALL never be retried automatically. It SHALL send `accept_tnc: true` only when the guest accepted.
3. A 402 `BFF-PAY-INSUFFICIENT`, a `BookingFailed` reply and a 502 that carries a `booking_code` SHALL each map to one existing code in `api-contract.md`, with a guest-safe message. No raw partner text and no key reaches the browser.

### R08.2 Payment states

1. The state machine SHALL add `PAYMENT_CONFIRMED`, `PAYMENT_FAILED`, `RESTART_PAYMENT`, `BOOK_CONFIRMED` and `BOOK_FAILED` with their edges. `BEGIN_PAYMENT` exists.
2. `RESTART_PAYMENT` is the one explicit restart. It SHALL return to `ready_for_payment` only while the hold is alive, otherwise to `expired`.
3. `StayView` SHALL carry `payment: {mode, status}` and `booking: {code, status} | null`. It SHALL NOT carry the shopping id, owner digest, partner search id or any Stripe value.
4. The service SHALL use phase 2 only when `PAYMENT_PROVIDER` is not `none`.

### R08.3 One booking path

1. A Durable Object alarm SHALL run `settle` for both providers.
2. `settle` SHALL write `book_started` to the store before calling `book`, then read `GET /bookings/{code}` until `success` or `failed`.
3. After `book_started`, `settle` SHALL only read the booking and SHALL never post `book` again. It SHALL NOT throw out of the alarm handler once `book` was initiated.
4. A timeout or an unknown outcome SHALL leave the stay in `booking`.
5. `nextAlarmAt` SHALL cover `settle` alongside hold expiry and purge.

### R08.4 Test-balance provider

1. `POST /api/stays/:id/payment` with `{acceptTerms: true}` SHALL move the stay through `paying` to `booking` in one call and schedule `settle` for now. The route has a strict schema, an owner check, `no-store` and the session guard.
2. After booking, the Worker SHALL compare the booking's recorded total with the acknowledged total and log a mismatch without guest data.
3. The registry slot SHALL close correctly on terminal states.
4. `/api/health` SHALL report `PAYMENT_PROVIDER` and be `degraded` on a value it does not know.

### R08.5 Stripe test mode

1. A `PaymentGateway` interface (`createCheckoutSession`, `retrieveSession`, `refund`) in `worker/payment/` SHALL have a fixture and a Stripe implementation. Only `sk_test_` and `rk_test_` keys are accepted; any other key makes health `degraded`.
2. The Checkout Session SHALL last 30 minutes, carry the stay id as `client_reference_id`, and charge the acknowledged total in minor units and its currency, honouring each currency's decimal places. One idempotency key per stay.
3. Payment SHALL be confirmed by the Durable Object retrieving the session from Stripe and checking that it is paid and that amount and currency match. A return URL or query string SHALL only trigger that check.
4. A cancelled, expired or unpaid session SHALL give `payment_failed`. A mismatched amount SHALL be refused.
5. A definite `booking_failed` after a charge SHALL refund it once (idempotent). An unknown outcome SHALL keep the charge and the hold.
6. Card data SHALL never touch Night Desk.

### R08.6 The app

1. `getPaymentProvider(view)` SHALL read `view.payment.mode`. Pay becomes available and Skip payment is hidden when a provider is available.
2. The Pay press SHALL be the guest's acceptance of the terms, and the control's note SHALL say so.
3. `/confirmation/:stayId` SHALL show the live stay: a plain waiting state for `booking`, the Deed with the real booking code for `confirmed`, and a clear message and next step for each failure. The `/gallery` demo path SHALL keep working.
4. `followPaymentStart` SHALL follow only an allowlist of checkout origins (`https://checkout.stripe.com`).
5. A cancelled return SHALL go back to the payment page with "Payment was cancelled. Nothing was charged."
6. All new copy SHALL follow `copy-voice.md`. All styling SHALL follow `night-desk-design.md` (tokens only, blood only where allowed, canvas only in `src/components/blood/`).

### R08.7 Safety and evidence

1. No test calls the live partner API or Stripe. Tests run with `FIXTURE_MODE="true"`.
2. No secret, key-shaped string, real booking code or personal data is committed. No request or response body with guest details is logged.
3. `scripts/predeploy-guard.mjs` SHALL refuse live-key shapes and unknown `PAYMENT_PROVIDER` values.
4. The property tests listed in `tasks.md` are kept as hackathon evidence.
