import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PHASE_1_STATES, PHASE_2_STATES, STAY_STATES, type StayState } from "../../../shared/schemas/stay";
import { isPolledState, POLLED_STATES, routeForState, stayConfirmationPath, stayPagePath } from "./route-for-state";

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

// R08.6.3, written out independently of the implementation.
const R08_6_3: Record<(typeof PHASE_2_STATES)[number], string> = {
  paying: "confirmation",
  booking: "confirmation",
  confirmed: "confirmation",
  booking_failed: "confirmation",
  payment_failed: "payment",
  cancelled: "payment",
};

describe("routeForState", () => {
  it("routes the phase 2 states: the confirmation page for paying, booking, confirmed and booking_failed, the payment page for payment_failed", () => {
    for (const s of PHASE_2_STATES) expect(routeForState(s)).toBe(R08_6_3[s]);
  });

  it("polls only the states that are waiting for the desk", () => {
    expect([...POLLED_STATES].sort()).toEqual(["booking", "paying"]);
    for (const s of STAY_STATES) expect(isPolledState(s)).toBe(POLLED_STATES.includes(s));
    // Every polled state is read on the confirmation page, which is where the answer is shown.
    for (const s of POLLED_STATES) expect(routeForState(s)).toBe("confirmation");
  });

  it("builds the page paths", () => {
    expect(stayPagePath("ledger", "abc")).toBe("/ledger/abc");
    expect(stayPagePath("payment", "a/b")).toBe("/payment/a%2Fb");
  });

  it("builds the confirmation path, escaping the id", () => {
    expect(stayConfirmationPath("abc")).toBe("/confirmation/abc");
    expect(stayConfirmationPath("a/b")).toBe("/confirmation/a%2Fb");
  });
});

describe("properties", () => {
  // Feature: guest-ledger-and-payment-page, Property 15: Every state routes to the right view
  it("P06.15 routeForState is total over StayState and maps every phase 1 state as R06.3.5 says", () => {
    fc.assert(
      fc.property(fc.constantFrom<StayState>(...STAY_STATES), (state) => {
        const route = routeForState(state);
        expect(["ledger", "payment", "confirmation", "price", "lapse"]).toContain(route);
        if (state in R06_3_5) expect(route).toBe(R06_3_5[state as keyof typeof R06_3_5]);
        if (state in R08_6_3) expect(route).toBe(R08_6_3[state as keyof typeof R08_6_3]);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: payment, Property 8 (task 2.2): Every state belongs to exactly one page, so the payment page and the confirmation page never send a stay to each other
  it("P08.8 the pages partition the states: each state is held by exactly one page, and a page that holds a state keeps it", () => {
    const pages = ["ledger", "payment", "confirmation", "price", "lapse"] as const;
    fc.assert(
      fc.property(fc.constantFrom<StayState>(...STAY_STATES), (state) => {
        const holders = pages.filter((page) => STAY_STATES.filter((s) => routeForState(s) === page).includes(state));
        expect(holders).toEqual([routeForState(state)]);
        // A gate that follows the route lands on a page whose own route for the state is that page: no second hop.
        expect(routeForState(state)).toBe(holders[0]);
      }),
      { numRuns: 100 },
    );
  });
});
