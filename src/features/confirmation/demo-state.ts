// The demo confirmation (amended 2026-11-22, owner feedback: "mock the standard confirmation page skipping payment").
// While card payment is closed (phase 1), the payment page offers "Skip payment (demo)": it hands the confirmation
// route a Deed of stay built from the stay's own details in the router's location state, and nothing else. No booking
// and no payment call is made, the stay is not changed, and the deed says plainly that it is a demonstration. The state
// lives in the browser's history entry only: a shared or reloaded link without it shows the not-found notice, as any
// confirmation link does in phase 1. Pure.
import type { DeedProps } from "../../../shared/deed";

/** Where the demo confirmation is shown: the confirmation route itself, under a stay id no real stay can have. */
export const DEMO_CONFIRMATION_PATH = "/confirmation/demo";

export interface DemoConfirmationState {
  demoDeed: DeedProps;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isText = (v: unknown): v is string => typeof v === "string";
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/**
 * The demo deed carried in a location's state, or null. History state can hold anything (another page's state, an
 * old version's), so every field is checked before the page draws it.
 */
export function demoDeedOf(state: unknown): DeedProps | null {
  if (!isRecord(state) || !isRecord(state.demoDeed)) return null;
  const d = state.demoDeed;
  const party = d.party;
  const total = d.total;
  const ok =
    isText(d.hotelName) &&
    isText(d.checkIn) &&
    isText(d.checkOut) &&
    isCount(d.nights) &&
    isRecord(party) &&
    isCount(party.adults) &&
    isCount(party.children) &&
    isCount(party.rooms) &&
    isText(d.leadGuest) &&
    isRecord(total) &&
    typeof total.amount === "number" &&
    Number.isFinite(total.amount) &&
    isText(total.currency) &&
    isText(d.bookingCode) &&
    isText(d.cancellation) &&
    typeof d.countersigned === "boolean";
  return ok ? (d as unknown as DeedProps) : null;
}
