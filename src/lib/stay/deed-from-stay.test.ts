import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { STAY_STATES, type StayState, type Traveler } from "../../../shared/schemas/stay";
import { sampleStayView } from "../../../shared/testing/stay-view";
import { DEED_MISSING, deedFromStay } from "./deed-from-stay";

const CODE = "ND-TEST-0001";
const confirmed = (over: Parameters<typeof sampleStayView>[0] = {}) =>
  sampleStayView({
    state: "confirmed",
    booking: { code: CODE, status: "confirmed" },
    travelers: [{ room: 0, type: "adult", values: { first_name: "Ada", last_name: "Thornfield" } }],
    ...over,
  });

describe("deedFromStay", () => {
  it("maps a confirmed stay to the deed with the partner's booking code", () => {
    expect(deedFromStay(confirmed())).toEqual({
      hotelName: "The Lantern Rooms",
      checkIn: "2026-12-10",
      checkOut: "2026-12-12",
      nights: 2,
      party: { rooms: 1, adults: 2, children: 0 },
      leadGuest: "Ada Thornfield",
      total: { amount: 48600, currency: "USD" },
      bookingCode: CODE,
      cancellation: expect.stringMatching(/^Free to cancel until/),
      countersigned: true,
    });
  });

  it("counts adults and children across rooms", () => {
    const deed = deedFromStay(confirmed({ search: { ...sampleStayView().search, rooms: [{ adults: 2, children: [4] }, { adults: 1, children: [] }] } }));
    expect(deed?.party).toEqual({ rooms: 2, adults: 3, children: 1 });
  });

  it("takes the lead guest from the first adult of the offer's first room, whatever order they were saved in", () => {
    const travelers: Traveler[] = [
      { room: 0, type: "child", age: 5, values: { first_name: "Kit" } },
      { room: 0, type: "adult", values: { given_name: "Ada", family_name: "Thornfield" } },
      { room: 0, type: "adult", values: { first_name: "Bo" } },
    ];
    expect(deedFromStay(confirmed({ travelers }))?.leadGuest).toBe("Ada Thornfield");
  });

  it("puts in a name and a hotel only when the stay holds them", () => {
    const deed = deedFromStay(confirmed({ travelers: null, hotel: { id: "nd-h-1001", name: null } }));
    expect(deed?.leadGuest).toBe(DEED_MISSING.guest);
    expect(deed?.hotelName).toBe(DEED_MISSING.hotel);
  });

  it("says so when the offer holds no cancellation terms", () => {
    const deed = deedFromStay(confirmed({ offer: { ...sampleStayView().offer, freeCancellationDeadline: null, cancellations: [] } }));
    expect(deed?.cancellation).toBe("No cancellation terms were provided");
  });

  it("gives no deed without a confirmed booking", () => {
    expect(deedFromStay(confirmed({ booking: null }))).toBeNull();
    expect(deedFromStay(confirmed({ booking: { code: CODE, status: "processing" } }))).toBeNull();
  });
});

describe("properties", () => {
  // Feature: payment, Property 9 (task 2.2): Only a confirmed stay has a deed, and its code is the stay's own booking code
  it("P08.9 a deed exists exactly for a confirmed stay with a confirmed booking, and carries that code, the stay's total and its dates", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<StayState>(...STAY_STATES),
        fc.stringMatching(/^[A-Z0-9-]{4,20}$/),
        fc.constantFrom("processing", "confirmed", "failed", null),
        (state, code, status) => {
          const view = sampleStayView({ state, booking: status === null ? null : { code, status } });
          const deed = deedFromStay(view);
          if (state === "confirmed" && status === "confirmed") {
            expect(deed?.bookingCode).toBe(code);
            expect(deed?.total).toEqual(view.total);
            expect([deed?.checkIn, deed?.checkOut, deed?.nights]).toEqual([view.search.checkIn, view.search.checkOut, view.search.nights]);
          } else {
            expect(deed).toBeNull();
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
