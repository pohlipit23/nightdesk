// The stay state machine: a pure transition function over the states of shared/schemas/stay.ts. It decides every
// move; the service only asks it, makes the partner call and persists. Anything the table does not list answers
// invalid_state and leaves the state as it was (R06.1.4).
import type { Money } from "../../shared/schemas/search";
import {
  isBookingCodeText,
  isExpirableState,
  isPhase2State,
  type PriceChange,
  type StayFailure,
  type StayState,
} from "../../shared/schemas/stay";
import { moneyEquals } from "../../shared/stay-money";

export type StayEvent =
  | { type: "HOLD_PLACED"; total: Money; priceChanged: boolean } // cart ok
  | { type: "HOLD_FAILED" }
  | { type: "TRAVELERS_ACCEPTED" }
  | { type: "CONTACT_ACCEPTED" }
  | { type: "PREBOOK_CONFIRMED"; total: Money } // no error items
  | { type: "PREBOOK_ERROR_ITEMS" }
  | { type: "ACKNOWLEDGE"; total: Money }
  | { type: "EXPIRE" } // alarm, or the partner says the cart is gone
  | { type: "BEGIN_PAYMENT" } // phase 2 edges from here on, all rejected in phase 1
  | { type: "PAYMENT_CONFIRMED" } // the provider says the acknowledged total is paid
  | { type: "PAYMENT_FAILED" } // cancelled, expired or unpaid
  | { type: "RESTART_PAYMENT"; holdAlive: boolean } // the one explicit restart, back to the payment page
  | { type: "BOOK_CONFIRMED"; bookingCode: string }
  | { type: "BOOK_FAILED" }; // a definite refusal; an unknown outcome is not an event

export type StayEventType = StayEvent["type"];

export interface MachineState {
  state: StayState;
  total: Money;
  acknowledgedTotal: Money;
  priceChange: PriceChange | null;
  travelersSaved: boolean;
  contactSaved: boolean;
  failure: StayFailure | null;
}

export type TransitionResult =
  | { ok: true; next: MachineState; path: StayState[] }
  | { ok: false; code: "invalid_state"; state: StayState };

export type StayOperation = "get" | "fields" | "saveTravelers" | "saveContact" | "prebook" | "acknowledge" | "expire";

export interface MachineOptions {
  phase: 1 | 2;
}

// The diagram of the design, one pair per arrow. The pairs from ready_for_payment to paying on are phase 2.
export const EDGES: ReadonlyArray<readonly [StayState, StayState]> = [
  ["created", "held"],
  ["created", "failed"],
  ["held", "travelers_saved"],
  ["travelers_saved", "contact_saved"],
  ["contact_saved", "prebooked"],
  ["prebooked", "ready_for_payment"],
  ["held", "price_changed"],
  ["contact_saved", "price_changed"],
  ["price_changed", "held"],
  ["price_changed", "ready_for_payment"],
  ["contact_saved", "failed"],
  ["held", "expired"],
  ["travelers_saved", "expired"],
  ["contact_saved", "expired"],
  ["price_changed", "expired"],
  ["ready_for_payment", "expired"],
  ["ready_for_payment", "paying"],
  ["paying", "booking"],
  ["paying", "payment_failed"],
  ["payment_failed", "ready_for_payment"],
  ["payment_failed", "expired"], // a restart after the hold ran out
  ["booking", "confirmed"],
  ["booking", "booking_failed"],
];

// get and expire are answered by allows itself, so the table lists only the operations it decides.
const ALLOWED: Readonly<Record<Exclude<StayOperation, "get" | "expire">, ReadonlySet<StayState>>> = {
  fields: new Set<StayState>(["held", "travelers_saved", "contact_saved", "price_changed"]),
  saveTravelers: new Set<StayState>(["held", "travelers_saved", "contact_saved"]),
  saveContact: new Set<StayState>(["travelers_saved", "contact_saved"]),
  // ready_for_payment answers the stored view: prebook already succeeded (R06.1.5).
  prebook: new Set<StayState>(["contact_saved", "ready_for_payment"]),
  acknowledge: new Set<StayState>(["price_changed"]),
};

/** Whether an operation may run in a state, checked before any partner call (R06.1.4). */
export function allows(state: StayState, op: StayOperation): boolean {
  if (op === "get") return true;
  // Phase 2 states are never expired by the hold alarm (R06.1.6).
  if (op === "expire") return isExpirableState(state);
  return ALLOWED[op].has(state);
}

function invalid(s: MachineState): TransitionResult {
  return { ok: false, code: "invalid_state", state: s.state };
}

function to(next: MachineState, path: StayState[]): TransitionResult {
  return { ok: true, next, path };
}

/**
 * Applies one event. `path` lists every state passed through, so every consecutive pair of [s.state, ...path] is
 * an edge of EDGES (P06.1). An accepted event that keeps the state has an empty path.
 */
export function transition(s: MachineState, e: StayEvent, opts: MachineOptions = { phase: 1 }): TransitionResult {
  const result = step(s, e, opts);
  // Defensive: no phase 2 state is reachable in phase 1, whatever the table says (R06.1.8).
  if (result.ok && opts.phase === 1 && (isPhase2State(result.next.state) || result.path.some(isPhase2State))) return invalid(s);
  return result;
}

function step(s: MachineState, e: StayEvent, opts: MachineOptions): TransitionResult {
  switch (s.state) {
    case "created":
      if (e.type === "HOLD_PLACED") {
        if (!e.priceChanged && moneyEquals(e.total, s.acknowledgedTotal)) {
          return to({ ...s, state: "held", total: s.acknowledgedTotal }, ["held"]);
        }
        const priceChange: PriceChange = { previous: s.acknowledgedTotal, current: e.total, resumeTo: "held" };
        return to({ ...s, state: "price_changed", total: e.total, priceChange }, ["held", "price_changed"]);
      }
      if (e.type === "HOLD_FAILED") return to({ ...s, state: "failed", failure: "hold_failed" }, ["failed"]);
      return invalid(s);

    case "held":
      if (e.type === "TRAVELERS_ACCEPTED") return to({ ...s, state: "travelers_saved", travelersSaved: true }, ["travelers_saved"]);
      if (e.type === "EXPIRE") return to({ ...s, state: "expired" }, ["expired"]);
      return invalid(s);

    case "travelers_saved":
      if (e.type === "TRAVELERS_ACCEPTED") return to({ ...s, travelersSaved: true }, []);
      if (e.type === "CONTACT_ACCEPTED" && s.travelersSaved) {
        return to({ ...s, state: "contact_saved", contactSaved: true }, ["contact_saved"]);
      }
      if (e.type === "EXPIRE") return to({ ...s, state: "expired" }, ["expired"]);
      return invalid(s);

    case "contact_saved":
      if (e.type === "TRAVELERS_ACCEPTED") return to({ ...s, travelersSaved: true }, []);
      if (e.type === "CONTACT_ACCEPTED") return to({ ...s, contactSaved: true }, []);
      if (e.type === "PREBOOK_CONFIRMED") {
        if (!s.travelersSaved || !s.contactSaved) return invalid(s);
        if (moneyEquals(e.total, s.acknowledgedTotal)) {
          return to({ ...s, state: "ready_for_payment", total: s.acknowledgedTotal }, ["prebooked", "ready_for_payment"]);
        }
        const priceChange: PriceChange = { previous: s.acknowledgedTotal, current: e.total, resumeTo: "ready_for_payment" };
        return to({ ...s, state: "price_changed", total: e.total, priceChange }, ["price_changed"]);
      }
      if (e.type === "PREBOOK_ERROR_ITEMS") return to({ ...s, state: "failed", failure: "room_unavailable" }, ["failed"]);
      if (e.type === "EXPIRE") return to({ ...s, state: "expired" }, ["expired"]);
      return invalid(s);

    case "price_changed": {
      if (e.type === "EXPIRE") return to({ ...s, state: "expired" }, ["expired"]);
      const change = s.priceChange;
      if (e.type !== "ACKNOWLEDGE" || change === null) return invalid(s);
      // An acknowledgement of any other total is stale: the price has moved again (R06.7.4).
      if (!moneyEquals(e.total, change.current)) return invalid(s);
      // The stored copy of the confirmed total is kept, so its currency code is the partner's, not the browser's.
      return to(
        { ...s, state: change.resumeTo, acknowledgedTotal: change.current, total: change.current, priceChange: null },
        [change.resumeTo],
      );
    }

    case "ready_for_payment":
      if (e.type === "EXPIRE") return to({ ...s, state: "expired" }, ["expired"]);
      // The total the guest acknowledged is the total that is paid and booked.
      if (e.type === "BEGIN_PAYMENT" && opts.phase === 2 && moneyEquals(s.total, s.acknowledgedTotal)) {
        return to({ ...s, state: "paying" }, ["paying"]);
      }
      return invalid(s);

    case "paying":
      if (opts.phase !== 2) return invalid(s);
      if (e.type === "PAYMENT_CONFIRMED") return to({ ...s, state: "booking", total: s.acknowledgedTotal }, ["booking"]);
      if (e.type === "PAYMENT_FAILED") return to({ ...s, state: "payment_failed", failure: "payment_failed" }, ["payment_failed"]);
      return invalid(s);

    case "booking":
      if (opts.phase !== 2) return invalid(s);
      // A second confirmation (a return visited twice) keeps the state: the booking is made once, by settle.
      if (e.type === "PAYMENT_CONFIRMED") return to(s, []);
      if (e.type === "BOOK_CONFIRMED" && isBookingCodeText(e.bookingCode)) return to({ ...s, state: "confirmed" }, ["confirmed"]);
      if (e.type === "BOOK_FAILED") return to({ ...s, state: "booking_failed", failure: "booking_failed" }, ["booking_failed"]);
      return invalid(s);

    case "payment_failed":
      if (opts.phase !== 2 || e.type !== "RESTART_PAYMENT") return invalid(s);
      return e.holdAlive
        ? to({ ...s, state: "ready_for_payment", total: s.acknowledgedTotal, failure: null }, ["ready_for_payment"])
        : to({ ...s, state: "expired", failure: null }, ["expired"]);

    // prebooked is passed through in one call and never rests in phase 1. expired, failed, confirmed and
    // booking_failed are terminal; cancelled has no event yet.
    default:
      return invalid(s);
  }
}
