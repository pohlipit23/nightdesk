// What the confirmation page says about a live stay (spec 08, R08.6.3), in the night staff's voice (copy-voice.md).
// Every costume line has its plain meaning beside it. Money, dates and terms are the deed's and stay typeset there.
import type { PaymentView } from "../../../shared/schemas/stay";

export const confirmationCopy = {
  waiting: {
    costume: "The desk is on the line",
    plain: "Confirming your booking",
    note: "The desk is confirming your booking with the hotel. This can take a minute.",
    hint: "This page updates by itself.",
  },
  paying: {
    costume: "The desk is on the line",
    plain: "Confirming your payment",
    note: "The desk is confirming your payment. This can take a minute.",
    hint: "This page updates by itself.",
  },
  confirmed: {
    announcement: "Your booking is confirmed. The deed of stay is below.",
    again: "Start a new search",
  },
  failed: {
    costume: "The desk could not book it",
    plain: "Booking not confirmed",
    announcement: "The hotel did not confirm this booking.",
    action: "Search again",
  },
} as const;

// The floor dial above the lift gate (Witching Hour only, hidden from assistive technology): the stay's state as a
// floor. The notice heading says the same in words.
export const liftCopy = {
  dial: { paying: "Paying", booking: "Booking", ground: "G" },
  // (amended 2026-12-01, owner) The plate low on the full-screen car: the only words the waiting lift shows. It is
  // hidden from assistive technology, which reads the notice's heading and notes instead.
  plate: {
    paying: "Confirming your payment. This can take a few minutes. Nothing more to do.",
    booking: "Booking your room. This can take a few minutes. Nothing more to do.",
  },
} as const;

const NOT_CONFIRMED = "The hotel did not confirm this booking.";
const SEARCH_AGAIN = "Search again for another room.";

/**
 * The note under a refused booking. The money is said only as far as the stay knows it: with no card involved
 * (`none`, `test-balance`) nothing was charged; a refund is claimed only once the stay records one; a card payment
 * with no refund recorded says so and nothing more.
 */
export function bookingFailedNote(payment: Pick<PaymentView, "mode" | "status">): string {
  if (payment.status === "refunded") return `${NOT_CONFIRMED} Your payment was refunded. ${SEARCH_AGAIN}`;
  if (payment.mode === "stripe-test") return `${NOT_CONFIRMED} No refund is recorded on this stay yet. ${SEARCH_AGAIN}`;
  return `${NOT_CONFIRMED} Nothing was charged. ${SEARCH_AGAIN}`;
}
