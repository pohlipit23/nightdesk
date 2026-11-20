// Test-only builders for stay records. Invented data, derived from the shared sample stay so the two never drift.
import { SAMPLE_STAY_ID, sampleOffer, sampleStayView } from "../../shared/testing/stay-view";
import { HOLD_DEFAULT_MS, PURGE_AFTER_MS } from "./stay-service";
import type { StayRecord } from "./store";

export const OWNER = "a".repeat(64);
export const T0 = Date.UTC(2026, 10, 20, 12);

export function sampleRecord(over: Partial<StayRecord> = {}): StayRecord {
  const { offer: offerOver, ...rest } = over;
  const offer = offerOver ?? sampleOffer();
  const view = sampleStayView();
  // Deadlines follow the times they are measured from, unless a test sets them itself.
  const createdAt = over.createdAt ?? T0;
  const heldAt = over.heldAt === undefined ? createdAt : over.heldAt;
  return {
    version: 1,
    stayId: SAMPLE_STAY_ID,
    ownerDigest: OWNER,
    state: "held",
    failure: null,
    createdAt,
    heldAt,
    expiresAt: (heldAt ?? createdAt) + HOLD_DEFAULT_MS,
    purgeAt: createdAt + PURGE_AFTER_MS,
    propertyId: view.hotel.id,
    partnerSearchId: "nd-search-0001",
    offerId: offer.id,
    search: view.search,
    offer,
    hotelName: view.hotel.name,
    dueAtHotel: view.dueAtHotel,
    shoppingId: "nd-shop-secret",
    total: { ...offer.total },
    acknowledgedTotal: { ...offer.total },
    priceChange: null,
    fields: null,
    travelers: null,
    contact: null,
    digests: {},
    ...rest,
  };
}
