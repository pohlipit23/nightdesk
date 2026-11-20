import type { StayView } from "../../../shared/schemas/stay";
import { hotelHref } from "../handoff/hotel-nav-state";

/**
 * The hotel page for this stay's hotel, for "Search again", "Choose another room" and "Start again with this hotel".
 * A partial search state with dates, rooms and currency only: no location, and never the searchId (front-desk-search
 * hand-over, coordinator 2026-11-20). Navigate to it with no navigation state; the hotel page opens its Check rates
 * form prefilled.
 */
export function hotelUrl(view: Pick<StayView, "hotel" | "search">): string {
  // hotelHref cannot keep "." or ".." as a path segment; such an id has no hotel page, so go to the front desk.
  if (view.hotel.id === "." || view.hotel.id === "..") return "/";
  const { checkIn, checkOut, rooms, currency } = view.search;
  return hotelHref(view.hotel.id, {
    checkIn,
    checkOut,
    rooms: rooms.map((r) => ({ adults: r.adults, children: [...r.children] })),
    currency,
  });
}
