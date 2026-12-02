// The judges' sample for `/gallery#last-free-minute`: offer `nd-offer-1` of
// `fixtures/partner/rooms.refundable.json` as the Worker normalises it (invented data), and a fixed
// sample clock so the demo opens one minute before the first fee change on any real date.
// `worker/partner/last-free-minute-sample.test.ts` keeps it equal to the fixture. Never used by the room door.
import type { Offer } from "../schemas/offer";

const usd = (amount: number) => ({ amount, currency: "USD" });

export const SAMPLE_OFFER: Offer = {
  id: "nd-offer-1",
  total: usd(48600),
  tax: usd(5832),
  refundable: true,
  freeCancellation: true,
  freeCancellationDeadline: "2026-12-08T18:00:00Z",
  cancellations: [
    { from: "2026-11-20T00:00:00Z", to: "2026-12-08T18:00:00Z", fee: usd(0) },
    { from: "2026-12-08T18:00:00Z", to: "2026-12-09T18:00:00Z", fee: usd(16200) },
    { from: "2026-12-09T18:00:00Z", to: "2026-12-10T15:00:00Z", fee: usd(48600) },
  ],
  valueAdds: ["Breakfast: Served 7:00 to 10:00 am"],
  rooms: [
    {
      idx: 1,
      name: "Standard Double Room",
      boardBasis: "Room only",
      boardCode: "RO",
      beds: ["Double"],
      occupancy: 2,
      areaSqm: 22,
      amenities: ["Desk", "Reading lamp"],
      images: ["https://img.example.test/r/101-lg.jpg"],
      propertyRoomId: "nd-room-101",
    },
  ],
};

/** 8 Dec 2026 17:59:00 UTC, one minute before the sample's first fee change. */
export const SAMPLE_NOW_MS = Date.UTC(2026, 11, 8, 17, 59, 0);
