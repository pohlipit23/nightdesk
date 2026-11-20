import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PHASE_1_STATES, PHASE_2_STATES, STAY_STATES, type StayState } from "../../../shared/schemas/stay";
import { routeForState, stayPagePath } from "./route-for-state";

// The R06.3.5 table, written out independently of the implementation.
const R06_3_5: Record<(typeof PHASE_1_STATES)[number], string> = {
  held: "ledger",
  travelers_saved: "ledger",
  contact_saved: "ledger",
  ready_for_payment: "payment",
  price_changed: "price",
  expired: "lapse",
  failed: "lapse",
  // Never resting in phase 1 (design, routeForState).
  created: "ledger",
  prebooked: "ledger",
};

describe("routeForState", () => {
  it("routes phase 2 states to the payment page until phase 2 replaces them", () => {
    for (const s of PHASE_2_STATES) expect(routeForState(s)).toBe("payment");
  });

  it("builds the page paths", () => {
    expect(stayPagePath("ledger", "abc")).toBe("/ledger/abc");
    expect(stayPagePath("payment", "a/b")).toBe("/payment/a%2Fb");
  });
});

describe("properties", () => {
  // Feature: guest-ledger-and-payment-page, Property 15: Every state routes to the right view
  it("P06.15 routeForState is total over StayState and maps every phase 1 state as R06.3.5 says", () => {
    fc.assert(
      fc.property(fc.constantFrom<StayState>(...STAY_STATES), (state) => {
        const route = routeForState(state);
        expect(["ledger", "payment", "price", "lapse"]).toContain(route);
        if (state in R06_3_5) expect(route).toBe(R06_3_5[state as keyof typeof R06_3_5]);
      }),
      { numRuns: 100 },
    );
  });
});
