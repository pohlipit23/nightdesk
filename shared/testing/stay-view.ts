// A valid StayView with invented data, for tests on both sides (routes, stay client, stay UI). Override any part.
import type { Offer } from "../schemas/offer";
import type { StayView } from "../schemas/stay";

export const SAMPLE_STAY_ID = "0b6f3c2e-7d41-4a8e-9c55-2f1e8d7a6b90";

export function sampleOffer(over: Partial<Offer> = {}): Offer {
  return {
    id: "nd-offer-1",
    total: { amount: 48600, currency: "USD" },
    tax: { amount: 5832, currency: "USD" },
    refundable: true,
    freeCancellation: true,
    freeCancellationDeadline: "2026-12-08T18:00:00Z",
    cancellations: [{ from: "2026-12-08T18:00:00Z", to: null, fee: { amount: 16200, currency: "USD" } }],
    valueAdds: ["Breakfast"],
    rooms: [
      {
        idx: 0,
        name: "Garden Twin",
        boardBasis: "Room only",
        boardCode: "RO",
        beds: ["1 Double bed"],
        occupancy: 2,
        areaSqm: 22,
        amenities: ["Desk"],
        images: [],
        propertyRoomId: "nd-room-101",
      },
    ],
    ...over,
  };
}

export function sampleStayView(over: Partial<StayView> = {}): StayView {
  return {
    stayId: SAMPLE_STAY_ID,
    state: "held",
    expiresAt: "2026-11-20T12:30:00.000Z",
    hotel: { id: "nd-h-1001", name: "The Lantern Rooms" },
    search: {
      checkIn: "2026-12-10",
      checkOut: "2026-12-12",
      nights: 2,
      rooms: [{ adults: 2, children: [] }],
      searchId: "nd-search-0001.c2lnbmF0dXJlLW9mLXRlc3Q",
      currency: "USD",
    },
    offer: sampleOffer(),
    total: { amount: 48600, currency: "USD" },
    acknowledgedTotal: { amount: 48600, currency: "USD" },
    dueAtHotel: [],
    travelers: null,
    contact: null,
    contactEmail: null,
    priceChange: null,
    failure: null,
    payment: { mode: "none", status: "unpaid" },
    booking: null,
    ...over,
  };
}
