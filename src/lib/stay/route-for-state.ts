import type { StayState } from "../../../shared/schemas/stay";

/** What a stay page shows. The last three come from loading, not from the stay state. */
export type StayRoute = "loading" | "ledger" | "payment" | "price" | "lapse" | "not_found" | "error";
export type StateRoute = Exclude<StayRoute, "loading" | "not_found" | "error">;

// R06.3.5. Typed as a Record over every state, so adding a state (phase 2 included) fails to compile until it is
// routed here. created and prebooked never rest in phase 1; if seen they go to the ledger, which refreshes.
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
  // Phase 2 replaces these with its own pages.
  paying: "payment",
  booking: "payment",
  confirmed: "payment",
  payment_failed: "payment",
  booking_failed: "payment",
  cancelled: "payment",
};

export function routeForState(state: StayState): StateRoute {
  return ROUTES[state];
}

/** The page path for a stay view: `/ledger/:id` or `/payment/:id`. */
export function stayPagePath(page: "ledger" | "payment", stayId: string): string {
  return `/${page}/${encodeURIComponent(stayId)}`;
}
