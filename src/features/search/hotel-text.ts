// Text for one hotel, shared by the list options, the blade signs and the status line, so every view says
// the same thing. Each part appears only when the result has the field (P04.14). Nothing here says "left",
// "sold out" or "unavailable" (R04.11.2). All text comes from copy.ts; this file only formats values.
import { currencyExponent } from "../../../shared/currency";
import type { HotelSummary, Money } from "../../../shared/schemas/search";
import { parseIsoDate } from "../../../shared/search-request-rules";
import { hotelCopy } from "./copy";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const counts = new Intl.NumberFormat("en-GB");
const decimals = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });

const moneyFormats = new Map<string, { digits: number; whole: Intl.NumberFormat; exact: Intl.NumberFormat }>();

function moneyFormat(currency: string) {
  let format = moneyFormats.get(currency);
  if (!format) {
    const base = { style: "currency", currency, currencyDisplay: "code" } as const;
    // The Worker's exponent, not Intl's, so a total reads back exactly as the Worker stored it.
    const digits = currencyExponent(currency);
    format = {
      digits,
      whole: new Intl.NumberFormat("en-GB", { ...base, minimumFractionDigits: 0, maximumFractionDigits: 0 }),
      exact: new Intl.NumberFormat("en-GB", { ...base, minimumFractionDigits: digits, maximumFractionDigits: digits }),
    };
    moneyFormats.set(currency, format);
  }
  return format;
}

/**
 * A total for display: "USD 412", or "USD 412.50" when the amount is not whole. `amount` is in minor
 * units and is divided by the currency's own digits. A malformed currency code never throws.
 */
export function formatTotal(money: Money): string {
  try {
    const { digits, whole, exact } = moneyFormat(money.currency);
    const unit = 10 ** digits;
    return (money.amount % unit === 0 ? whole : exact).format(money.amount / unit);
  } catch {
    const digits = currencyExponent(money.currency);
    return `${money.currency} ${(money.amount / 10 ** digits).toFixed(digits)}`;
  }
}

function dayMonth(iso: string): { day: number; month: (typeof MONTHS)[number] } | null {
  const m = ISO_DATE.exec(iso);
  if (!m || parseIsoDate(iso) === undefined) return null;
  return { day: Number(m[3]), month: MONTHS[Number(m[2]) - 1] as (typeof MONTHS)[number] };
}

/** The raked day and month of a stay date: "12 DEC". Empty for a date that is not valid. */
export function echoDate(iso: string): string {
  const d = dayMonth(iso);
  return d ? `${d.day} ${d.month.toUpperCase()}` : "";
}

/** A stay date in plain type: "12 Dec". Empty for a date that is not valid. */
export function shortDate(iso: string): string {
  const d = dayMonth(iso);
  return d ? `${d.day} ${d.month}` : "";
}

/**
 * When a free-cancellation deadline ends, as epoch ms, and the day and month to show for it; null when it
 * cannot be read. Only a timestamp with an explicit offset ("Z" or "+02:00") names one instant for every
 * guest; a date-only value or a timestamp without an offset has no time zone contract, so it is not read
 * and the guest is pointed to the terms instead of a free-cancellation promise that may already be past.
 * The calendar part is checked first, so an impossible date such as 30 Feb is never rolled into March.
 */
function readDeadline(deadline: string): { endsAt: number; date: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(deadline)) return null;
  if (!dayMonth(deadline.slice(0, 10))) return null;
  const endsAt = Date.parse(deadline);
  if (Number.isNaN(endsAt)) return null;
  const local = new Date(endsAt);
  return { endsAt, date: `${local.getDate()} ${MONTHS[local.getMonth()]}` };
}

/** "Free cancellation until 29 Oct" while the deadline is after `now`, else "See cancellation terms". */
export function cancellationLine(hotel: Pick<HotelSummary, "freeCancellationDeadline">, now: number): string {
  const read = hotel.freeCancellationDeadline === null ? null : readDeadline(hotel.freeCancellationDeadline);
  if (read === null || read.endsAt <= now) return hotelCopy.seeTerms;
  return hotelCopy.freeCancellation(read.date);
}

function starsPart(hotel: HotelSummary): string | null {
  if (hotel.stars === null) return null;
  const shown = decimals.format(hotel.stars);
  // The noun follows the number shown, so 1.04 reads "1 star".
  return hotelCopy.stars(shown, shown === "1" ? 1 : 2);
}

function ratingPart(hotel: HotelSummary, withCount: boolean): string | null {
  const rating = hotel.guestRating;
  if (rating === null) return null;
  const overall = decimals.format(rating.overall);
  // The review count is always shown with the rating in the list (R04.7.2), even when it is 0.
  return withCount ? hotelCopy.ratedBy(overall, counts.format(rating.count), rating.count) : hotelCopy.rated(overall);
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const present = (parts: (string | null)[]): string[] => parts.filter((p): p is string => p !== null && p !== "");

/** The visible lines of a list row; null for a part the result does not have. */
export interface HotelRowText {
  name: string;
  /** "4 stars" */
  stars: string | null;
  /** "Rated 8.6 by 412 guests" */
  rating: string | null;
  /** "USD 412 for 3 nights" */
  total: string;
  /** "Free cancellation until 29 Oct" or "See cancellation terms" */
  cancellation: string;
}

export function rowText(hotel: HotelSummary, now: number): HotelRowText {
  const rating = ratingPart(hotel, true);
  return {
    name: hotel.name,
    stars: starsPart(hotel),
    rating: rating === null ? null : upperFirst(rating),
    total: hotelCopy.totalStay(formatTotal(hotel.total), hotel.nights),
    cancellation: cancellationLine(hotel, now),
  };
}

/**
 * The full accessible name of a list option (R04.7.2):
 * "Hollow Pines Inn, 4 stars, rated 8.6 by 412 guests, USD 412 total for 3 nights, free cancellation until 29 Oct".
 */
export function optionLabel(hotel: HotelSummary, now: number): string {
  return present([
    hotel.name,
    starsPart(hotel),
    ratingPart(hotel, true),
    hotelCopy.totalFor(formatTotal(hotel.total), hotel.nights),
    lowerFirst(cancellationLine(hotel, now)),
  ]).join(", ");
}

/** The lines of a blade sign (R04.11.2): name, "from USD 412", and "rated 8.6" when rated. */
export function signLines(hotel: HotelSummary): string[] {
  return present([hotel.name, hotelCopy.from(formatTotal(hotel.total)), ratingPart(hotel, false)]);
}

/** The status line (R04.11.8): "Door 2 of 9. Hollow Pines Inn, from USD 412, rated 8.6". `index` is 0-based. */
export function statusLine(index: number, count: number, hotel: HotelSummary): string {
  return `${hotelCopy.door(index + 1, count)}. ${signLines(hotel).join(", ")}`;
}
