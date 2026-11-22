// The demo confirmation's deed, built from the stay on the payment page (amended 2026-11-22, owner feedback: "mock
// the standard confirmation page skipping payment"). It is the gallery's booked demo (BOOKED_DEMO, R07.10.8) with this
// stay's real details put in: the hotel, the dates, the guests, the lead guest's name, the total and the cancellation
// terms as the curse clause prints them. Its booking code stays the demo's own, so it can never be read as a real
// booking. Pure: no request, no clock.
import { toTimeline } from "../../../shared/cancellation-timeline";
import type { DeedProps } from "../../../shared/deed";
import { offerTermsCopy } from "../../../shared/offer-terms";
import type { StayView } from "../../../shared/schemas/stay";
import { BOOKED_DEMO } from "../gallery/booked-demo";
import { paymentCopy } from "./copy";
import { leadGuestName } from "./payment-summary";

export function demoDeedFrom(view: Pick<StayView, "hotel" | "search" | "offer" | "travelers" | "total">): DeedProps {
  const adults = view.search.rooms.reduce((n, r) => n + r.adults, 0);
  const children = view.search.rooms.reduce((n, r) => n + r.children.length, 0);
  const terms = toTimeline(view.offer).map((step) => step.text);
  return {
    ...BOOKED_DEMO,
    hotelName: view.hotel.name?.trim() || paymentCopy.stay.nameUnavailable,
    checkIn: view.search.checkIn,
    checkOut: view.search.checkOut,
    nights: view.search.nights,
    party: { adults, children, rooms: view.search.rooms.length },
    leadGuest: leadGuestName(view) ?? paymentCopy.guests.missing,
    total: view.total,
    cancellation: terms.length > 0 ? terms.join("; ") : offerTermsCopy.curseClause.noTerms,
    countersigned: true,
  };
}
