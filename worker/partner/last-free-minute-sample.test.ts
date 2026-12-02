import { describe, expect, it } from "vitest";
import { SAMPLE_OFFER } from "../../shared/last-free-minute/sample";
import { bundledFixtureLoader } from "./fixtures";
import { normalizeRooms } from "./normalize";
import { PartnerRoomsDataSchema } from "./schemas";

describe("last free minute sample", () => {
  it("is nd-offer-1 of rooms.refundable.json after normalisation, so the gallery cannot drift from the fixture", () => {
    const raw = bundledFixtureLoader("rooms.refundable.json") as { data: unknown };
    const rooms = normalizeRooms(PartnerRoomsDataSchema.parse(raw.data), "USD");
    expect(rooms.offers.find((o) => o.id === "nd-offer-1")).toEqual(SAMPLE_OFFER);
  });
});
