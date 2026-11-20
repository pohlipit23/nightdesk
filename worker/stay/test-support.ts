// Test-only builders for stay records. Invented data.
import { SAMPLE_STAY_ID, sampleOffer } from "../../shared/testing/stay-view";
import type { StayRecord } from "./store";

export const OWNER = "a".repeat(64);
export const OTHER_OWNER = "b".repeat(64);
export const T0 = Date.UTC(2026, 10, 20, 12);

export function sampleRecord(over: Partial<StayRecord> = {}): StayRecord {
  return {
    version: 1,
    stayId: SAMPLE_STAY_ID,
    ownerDigest: OWNER,
    state: "held",
    failure: null,
    createdAt: T0,
    heldAt: T0,
    expiresAt: T0 + 30 * 60_000,
    purgeAt: T0 + 24 * 3_600_000,
    propertyId: "nd-h-1001",
    partnerSearchId: "nd-search-0001",
    offerId: "nd-offer-1",
    search: {
      checkIn: "2026-12-10",
      checkOut: "2026-12-12",
      nights: 2,
      rooms: [{ adults: 2, children: [] }],
      searchId: "nd-search-0001.c2lnbmF0dXJlLW9mLXRlc3Q",
      currency: "USD",
    },
    offer: sampleOffer(),
    hotelName: "The Lantern Rooms",
    dueAtHotel: [],
    shoppingId: "nd-shop-secret",
    total: { amount: 48600, currency: "USD" },
    acknowledgedTotal: { amount: 48600, currency: "USD" },
    priceChange: null,
    fields: null,
    travelers: null,
    contact: null,
    digests: {},
    ...over,
  };
}
