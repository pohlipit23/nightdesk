import type { StayState } from "../../../shared/schemas/stay";

/** What a stay page shows. The last three come from loading, not from the stay state. */
export type StayRoute = "loading" | "ledger" | "payment" | "confirmation" | "price" | "lapse" | "not_found" | "error";
export type StateRoute = Exclude<StayRoute, "loading" | "not_found" | "error">;

// R06.3.5, and R08.6.3 for the phase 2 states. Typed as a Record over every state, so adding a state fails to compile
// until it is routed here. created and prebooked never rest in phase 1; if seen they go to the ledger, which refreshes.
// Each state has exactly one page, so the payment page and the confirmation page never send a stay to each other.
const ROUTES: Readonly<Record<StayState, StateRoute>> = {
  created: "ledger",
  held: "ledger",
  travelers_saved: "ledger",
  contact_saved: "ledger",
  prebooked: "ledger",
  ready_for_payment: "payment",
  price_changed: "price",
  expired: "lapse",
  failed: "lapse",
  // Phase 2. A stay that is paying, being booked, booked or refused by the hotel is read on the confirmation page; a
  // payment that did not go through is told on the payment page, where the guest pays again.
  paying: "confirmation",
  booking: "confirmation",
  confirmed: "confirmation",
  booking_failed: "confirmation",
  payment_failed: "payment",
  // Cancelling is out of scope for spec 08; the payment page shows its plain failure.
  cancelled: "payment",
};

/** States the stay hook keeps reading until the desk's answer arrives (R08.6.3). Every other state is final for the page. */
export const POLLED_STATES: readonly StayState[] = ["paying", "booking"];

export function isPolledState(state: StayState): boolean {
  return POLLED_STATES.includes(state);
}

export function routeForState(state: StayState): StateRoute {
  return ROUTES[state];
}

/** The page path for a stay view: `/ledger/:id` or `/payment/:id`. */
export function stayPagePath(page: "ledger" | "payment", stayId: string): string {
  return `/${page}/${encodeURIComponent(stayId)}`;
}

/** Where a stay goes once Pay has started its booking, and where a booked or refused stay is read: `/confirmation/:id`. */
export function stayConfirmationPath(stayId: string): string {
  return `/confirmation/${encodeURIComponent(stayId)}`;
}
