// Copy and plain formatting for the stay pages (design "Copy"), in the night staff's voice (copy-voice.md).
// Every costume line has its plain meaning beside it. Nothing here is built from a guest value.
import { formatMoney, minorDigits, roundToWhole, WHOLE } from "../../../shared/money";
import type { StayRoom, StayView } from "../../../shared/schemas/stay";
import { moneyDiff } from "../../../shared/stay-money";
import type { Money } from "../../../shared/schemas/search";

export const stayCopy = {
  loading: "Finding your stay",
  notFound: { costume: "No such door on this floor", plain: "Not found", action: "Back to the front desk" },
  failed: {
    costume: "Something at the desk went wrong",
    plain: "The request failed. Try again.",
    action: "Try again",
    region: "Your stay could not be read",
  },
  summary: {
    heading: "Your stay",
    plain: "Hotel, dates and total",
    hotel: "Hotel",
    dates: "Dates",
    room: "Room",
    guests: "Guests",
    total: "Total",
    noName: "Name not available",
    details: "Stay details",
  },
  price: {
    title: "The price has shifted",
    subtitle: "The price changed since you chose this room",
    was: "Was",
    now: "Now",
    difference: "Difference",
    accept: "Accept new price",
    choose: "Choose another room",
    region: "Price change",
    lockNote: "Accept the new price or choose another room first",
    quiet: "The line went quiet. The new price was not accepted - try again.",
    changedAgain: "The price changed again. The new total is",
    restless: (seconds: number) =>
      seconds > 0
        ? `The spirits are restless. Too many requests - try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`
        : "The spirits are restless. You can try again now.",
  },
  // Spec 08: a payment that did not go through (cancelled, expired or unpaid), told on the payment page (R08.6.3).
  paymentFailed: {
    costume: "The ferryman turned back",
    plain: "Payment did not go through",
    note: "Nothing was charged and nothing was booked. Search again to choose a room and pay again.",
    // Said only as far as the stay knows the money: a recorded refund, or a payment with no refund recorded yet.
    noteRefunded: "Your payment was refunded and nothing was booked. Pay again, or search again to choose another room.",
    notePaid: "Nothing was booked. No refund is recorded on this stay yet.",
    action: "Search again",
    again: "Pay again",
    againFailed: "Payment could not be reopened. Try again.",
    // Shown on the payment page when the guest comes back from the hosted page without paying.
    cancelled: "Payment was cancelled. Nothing was charged.",
  },
  lapse: {
    expired: { costume: "The hold has lapsed", plain: "Your room is no longer held" },
    unavailable: { costume: "This room slipped away", plain: "The room is no longer available" },
    holdFailed: { costume: "This room slipped away", plain: "The room could not be held" },
    note: "Search again to see this hotel's rooms for the same dates and guests.",
    action: "Search again",
  },
} as const;

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** "12 Dec" for an ISO date (YYYY-MM-DD), read as a calendar day, never shifted by the guest's zone. */
export function shortDay(iso: string): string {
  const at = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(at) ? DAY.format(at) : iso;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "12 Dec to 14 Dec, 2 nights". */
export function stayDates(search: Pick<StayView["search"], "checkIn" | "checkOut" | "nights">): string {
  return `${shortDay(search.checkIn)} to ${shortDay(search.checkOut)}, ${plural(search.nights, "night", "nights")}`;
}

/** "2 adults, 1 child, 1 room": the counts the search holds, nothing more. */
export function partyText(rooms: readonly StayRoom[]): string {
  const adults = rooms.reduce((n, r) => n + r.adults, 0);
  const children = rooms.reduce((n, r) => n + r.children.length, 0);
  const parts = [plural(adults, "adult", "adults")];
  if (children > 0) parts.push(plural(children, "child", "children"));
  parts.push(plural(rooms.length, "room", "rooms"));
  return parts.join(", ");
}

/** The offer's room names in search order; an unnamed room says so instead of inventing a name. */
export function roomNames(view: Pick<StayView, "offer">): string[] {
  return view.offer.rooms.map((r) => (r.name.trim() === "" ? "Room name not given" : r.name.trim()));
}

/**
 * "Up USD 24" or "Down USD 12, a saving" (R06.7.6); amounts by the shared formatMoney. With `whole` (the ledger;
 * the payment page keeps exact cents) the difference is the shown new total minus the shown old total, each
 * rounded from its exact value, so the three figures on the notice always agree. When the totals differ by less
 * than they round apart, the notice says so: "Up less than USD 1".
 */
export function differenceText(current: Money, previous: Money, whole = false): string {
  const diff = moneyDiff(current, previous);
  if (diff.direction === "same") return "No change";
  if (!whole) {
    const amount = formatMoney(diff.amount);
    return diff.direction === "up" ? `Up ${amount}` : `Down ${amount}, a saving`;
  }
  const shown = moneyDiff(roundToWhole(current), roundToWhole(previous)).amount;
  const unit = formatMoney({ amount: 10 ** minorDigits(current.currency), currency: current.currency }, WHOLE);
  const amount = shown.amount === 0 ? `less than ${unit}` : formatMoney(shown, WHOLE);
  return diff.direction === "up" ? `Up ${amount}` : `Down ${amount}, a saving`;
}
