// What the payment page says about a stay, built from its StayView alone (R06.8.1). Pure: no DOM, no clock.
import { moneyEquals } from "../../../shared/stay-money";
import { breakDown } from "../../../shared/price-breakdown";
import type { PriceBreakdown } from "../../../shared/offer-terms";
import type { StayView } from "../../../shared/schemas/stay";
import { paymentCopy } from "./copy";

const copy = paymentCopy.stay;

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "10 Dec 2026" for "2026-12-10". A calendar date, read in UTC so no time zone moves it a day. */
export function longDate(iso: string): string {
  const at = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(at) ? dateFormat.format(at) : iso;
}

export interface StayLines {
  /** Null when the hotel's content could not be read at create (R06.10.6). */
  hotel: string | null;
  dates: string;
  party: string;
  /** One row per room in offer order: "Room 1" with "Garden Twin, Room only". */
  rooms: { label: string; value: string }[];
}

/** Hotel, dates and night count, rooms and guests, and room name and board per room (R06.8.1). */
export function stayLines(view: Pick<StayView, "hotel" | "search" | "offer">): StayLines {
  const { search, offer } = view;
  const adults = search.rooms.reduce((n, r) => n + r.adults, 0);
  const children = search.rooms.reduce((n, r) => n + r.children.length, 0);
  // Offer order, as the ledger numbers them (expectedTravelers: searched room N is offer.rooms[N - 1]); idx is
  // only the partner's identifier.
  const rooms = offer.rooms.map((room, i) => ({
      label: copy.roomLabel(i + 1),
      value: copy.room(room.name.trim() || copy.unnamedRoom, room.boardBasis?.trim() || null),
    }));
  return {
    hotel: view.hotel.name?.trim() || null,
    dates: copy.dates(longDate(search.checkIn), longDate(search.checkOut), search.nights),
    party: copy.party(search.rooms.length, adults, children),
    rooms,
  };
}

/**
 * The closet for the stay. The total is the stay's own (`view.total`, the price the guest accepted), which can
 * differ from the offer's after a price change. The offer's tax splits only the total it belongs to; a moved total
 * gets no computed tax line rather than a made-up one. `dueAtHotel: null` means the lines could not be loaded,
 * never "None reported" (05 Requirement 4.12).
 */
export function stayBreakdown(view: Pick<StayView, "offer" | "total" | "search" | "dueAtHotel">): PriceBreakdown {
  const tax = moneyEquals(view.total, view.offer.total) ? view.offer.tax : null;
  return {
    ...breakDown({ total: view.total, tax }, null, view.search.nights),
    dueAtHotel: view.dueAtHotel ?? [],
    dueAtHotelEmpty: view.dueAtHotel !== null && view.dueAtHotel.length === 0,
    dueAtHotelUnavailable: view.dueAtHotel === null,
  };
}

const GIVEN_KEYS = ["first_name", "given_name"];
const FAMILY_KEYS = ["last_name", "family_name"];

function firstValue(values: Record<string, string>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = values[key]?.trim();
    if (value) return value;
  }
  return "";
}

/**
 * "Ada Lovelace": the lead guest, the first adult of the ledger's Room 1 (the offer's first room), whatever order the
 * travelers were saved in. Null when there is none.
 */
export function leadGuestName(view: Pick<StayView, "travelers" | "offer">): string | null {
  const first = view.offer.rooms[0]?.idx;
  const adults = view.travelers?.filter((t) => t.type === "adult") ?? [];
  const lead = adults.find((t) => t.room === first) ?? adults[0];
  if (!lead) return null;
  const name = [firstValue(lead.values, GIVEN_KEYS), firstValue(lead.values, FAMILY_KEYS)].filter(Boolean).join(" ");
  return name || null;
}

/** The booking contact's email address, or null when the ledger holds none. */
export function contactEmail(view: Pick<StayView, "contact">): string | null {
  const values = view.contact?.values;
  if (!values) return null;
  const direct = values.email?.trim();
  if (direct) return direct;
  // A partner may name the key differently ("email_address"). The view carries no field types, so take the first key
  // that says email and holds an address (an opt-in flag such as "email_opt_in" holds none).
  const key = Object.keys(values).find((k) => k.includes("email") && /^[^\s@]+@[^\s@]+$/.test(values[k]?.trim() ?? ""));
  return key ? (values[key] as string).trim() : null;
}
