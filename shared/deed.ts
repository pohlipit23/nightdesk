// The Deed of stay's data and words (R07.10.1, R07.10.5): what the confirmation page, the gallery and the confirmation
// email all say. Pure and free of React, the DOM and any stay or API type, so the page maps its stay to DeedProps and
// the email builder takes the same object. Voice: .kiro/steering/copy-voice.md. Money, dates and terms are typeset
// plain, never themed; a count the data lacks is never shown.
import { formatMoney } from "./money";
import type { Money } from "./money";

export interface DeedProps {
  hotelName: string;
  /** Calendar dates as "2026-12-10". */
  checkIn: string;
  checkOut: string;
  nights: number;
  party: { adults: number; children: number; rooms: number };
  /** The lead guest's name, as the ledger held it. */
  leadGuest: string;
  total: Money;
  bookingCode: string;
  /** Already typeset text from the data; never composed here. */
  cancellation: string;
  /** The desk has countersigned. */
  countersigned: boolean;
}

export const deedWords = {
  /** The heading: the costume line, then its plain meaning (copy-voice Rule 1). */
  heading: { costume: "Deed of stay", plain: "Booking confirmation" },
  intro: "Your stay is set down in writing and signed in the usual way. It has dried.",
  hotel: "Hotel",
  guest: "Lead guest",
  dates: "Dates",
  party: "Guests",
  total: "Total charged",
  code: "Booking code",
  terms: "Cancellation",
  signedBy: "Signed by the lead guest",
  countersign: "Countersigned by the night desk",
  /** The link in the email to the booking on the site. */
  openBooking: "Open your booking",
  /**
   * The demo confirmation reached by "Skip payment (demo)" (amended 2026-11-22, owner feedback): a stamp on the deed,
   * the heading's plain meaning and a note above it all say it is a demonstration and that nothing was booked.
   */
  demo: {
    stamp: "Demonstration - not a booking",
    plain: "Booking confirmation, demonstration",
    note: "A demonstration of the confirmation page, made from this stay's details. Nothing was booked and nothing was charged. For a real test booking, press Pay on the payment page (Stripe test mode).",
    again: "Start a new search",
    /** Nothing was charged, so the total is the quote and the code is a sample (the real deed's labels are unchanged). */
    total: "Quoted total",
    code: "Sample booking code",
  },
} as const;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The calendar day an ISO date names, as a Date at UTC midnight, or undefined for a day that does not exist. The year
 * is set with setUTCFullYear because Date.UTC reads the years 0 to 99 as 1900 to 1999. Year 0000 is not a year here.
 */
function calendarDay(iso: string): Date | undefined {
  const m = ISO_DAY.exec(iso);
  if (m === null) return undefined;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (year < 1) return undefined;
  const at = new Date(0);
  at.setUTCFullYear(year, month - 1, day);
  return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day ? at : undefined;
}

/** "10 Dec 2026" for "2026-12-10"; a calendar date, read in UTC so no time zone moves it a day. A date that does not exist ("2027-02-29") is given back as it came, never moved to another day. */
export function deedDate(iso: string): string {
  const at = calendarDay(iso);
  return at === undefined ? iso : dateFormat.format(at);
}

/** "10 Dec 2026 to 12 Dec 2026, 2 nights" */
export function deedDates(props: Pick<DeedProps, "checkIn" | "checkOut" | "nights">): string {
  return `${deedDate(props.checkIn)} to ${deedDate(props.checkOut)}, ${plural(props.nights, "night", "nights")}`;
}

/** "1 room, 2 adults", "2 rooms, 3 adults, 1 child": a count that is zero is left out. */
export function deedParty({ rooms, adults, children }: DeedProps["party"]): string {
  return [
    ...(rooms > 0 ? [plural(rooms, "room", "rooms")] : []),
    ...(adults > 0 ? [plural(adults, "adult", "adults")] : []),
    ...(children > 0 ? [plural(children, "child", "children")] : []),
  ].join(", ");
}

/** "USD 486" */
export function deedTotal(total: Money): string {
  return formatMoney(total);
}
