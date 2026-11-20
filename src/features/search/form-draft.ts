// The search door's form state before it becomes a SearchState: pure edits, the party summary and the
// rule that enables Knock (R04.4.1). Every value the guest can type is held here; nothing here renders.
import type { SupportedCurrency } from "../../../shared/currency";
import {
  MAX_ADULTS,
  MAX_CHILD_AGE,
  MAX_CHILDREN,
  MAX_ROOMS,
  parseIsoDate,
  validateSearchRequest,
} from "../../../shared/search-request-rules";
import { MAX_HOTEL_NAME_FILTER, MAX_PRICE_FILTER, normalizeSearchState } from "../../lib/handoff/search-url";
import type { SearchState, SortValue } from "../../lib/handoff/search-url";
import {
  adultsLabel,
  doorCopy,
  enterAgeReason,
  nameFilterError,
  partySummaryText,
  priceMaxError,
  rangeError,
  stayDatesError,
} from "./copy";
import { shortDate } from "./hotel-text";

export interface RoomDraft {
  adults: number | null;
  children: number | null;
  /** One entry per child; null until the guest enters an age. */
  ages: (number | null)[];
}

export interface FormDraft {
  /** Exactly what the Destination field shows. */
  text: string;
  /** Set only by choosing a row from the place list; cleared when the text is edited (R04.1.4). */
  location: SearchState["location"] | null;
  /** The Date Picker value: null until both ends are valid. */
  range: [string, string] | null;
  /** The Date Picker holds text that is not an allowed date. */
  rangeInvalid: boolean;
  rooms: RoomDraft[];
  sort: SortValue;
  stars: number[];
  priceMax: number | null;
  name: string;
  currency?: SupportedCurrency;
}

export const DEFAULT_ADULTS = 2;
const DAY_MS = 86_400_000;
/** The Date Picker's max is today plus this many days, inclusive (R04.2.2). */
export const BOOKING_HORIZON_DAYS = 365;

const isWhole = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;

const defaultRoom = (): RoomDraft => ({ adults: DEFAULT_ADULTS, children: 0, ages: [] });

/** The form for a partial search (a prefill from the URL or the current search in place). */
export function draftFrom(partial: Partial<SearchState>): FormDraft {
  const rooms =
    partial.rooms && partial.rooms.length > 0
      ? partial.rooms.map((room) => ({ adults: room.adults, children: room.children.length, ages: [...room.children] }))
      : [defaultRoom()];
  const draft: FormDraft = {
    text: partial.location?.name ?? "",
    location: partial.location ? { ...partial.location } : null,
    range: partial.checkIn && partial.checkOut ? [partial.checkIn, partial.checkOut] : null,
    rangeInvalid: false,
    rooms,
    sort: partial.sort ?? "recommended",
    stars: [...(partial.filter?.stars ?? [])],
    priceMax: partial.filter?.priceMax ?? null,
    name: partial.filter?.name ?? "",
  };
  if (partial.currency !== undefined) draft.currency = partial.currency;
  return draft;
}

function withRoom(d: FormDraft, room: number, edit: (r: RoomDraft) => RoomDraft): FormDraft {
  const current = d.rooms[room];
  if (!current) return d;
  const rooms = d.rooms.slice();
  rooms[room] = edit(current);
  return { ...d, rooms };
}

/** Raises or lowers the room count, keeping the rooms below `n` unchanged. Ignores a value out of range. */
export function setRoomCount(d: FormDraft, n: number): FormDraft {
  if (!isWhole(n, 1, MAX_ROOMS) || n === d.rooms.length) return d;
  const rooms = d.rooms.slice(0, n);
  while (rooms.length < n) rooms.push(defaultRoom());
  return { ...d, rooms };
}

/** Sets the adults of room `room` (0-based). Ignores a value out of range. */
export function setAdults(d: FormDraft, room: number, n: number): FormDraft {
  if (!isWhole(n, 1, MAX_ADULTS)) return d;
  return withRoom(d, room, (r) => ({ ...r, adults: n }));
}

/** Sets the children of room `room`, keeping the ages of the remaining children. Ignores a value out of range. */
export function setChildren(d: FormDraft, room: number, n: number): FormDraft {
  if (!isWhole(n, 0, MAX_CHILDREN)) return d;
  return withRoom(d, room, (r) => {
    const ages = r.ages.slice(0, n);
    while (ages.length < n) ages.push(null);
    return { ...r, children: n, ages };
  });
}

/** Sets the age of child `child` in room `room` (both 0-based); null empties it. Ignores a value out of range. */
export function setAge(d: FormDraft, room: number, child: number, age: number | null): FormDraft {
  if (age !== null && !isWhole(age, 0, MAX_CHILD_AGE)) return d;
  const current = d.rooms[room];
  if (!current || child < 0 || child >= current.ages.length) return d;
  return withRoom(d, room, (r) => {
    const ages = r.ages.slice();
    ages[child] = age;
    return { ...r, ages };
  });
}

/** Adults and children across all rooms. A missing count adds nothing. */
export function guestCount(rooms: readonly RoomDraft[]): number {
  return rooms.reduce((sum, r) => sum + (r.adults ?? 0) + (r.children ?? 0), 0);
}

/** "2 adults, 1 child, 1 room" (R04.3.3). */
export function partySummary(rooms: readonly RoomDraft[]): string {
  const adults = rooms.reduce((sum, r) => sum + (r.adults ?? 0), 0);
  const children = rooms.reduce((sum, r) => sum + (r.children ?? 0), 0);
  return partySummaryText(adults, children, rooms.length);
}

/**
 * Nights between two ISO dates: the calendar-day difference, read as UTC dates so no time zone or daylight
 * saving change can add or lose a night (P04.16). NaN when either date is not a valid ISO date.
 */
export function nightsBetween(checkIn: string, checkOut: string): number {
  const a = parseIsoDate(checkIn);
  const b = parseIsoDate(checkOut);
  if (a === undefined || b === undefined) return Number.NaN;
  return Math.round((b - a) / DAY_MS);
}

/** An ISO date plus `days` calendar days. */
export function addDays(iso: string, days: number): string {
  const t = parseIsoDate(iso);
  return t === undefined ? iso : new Date(t + days * DAY_MS).toISOString().slice(0, 10);
}

/** The last day a stay can start, for the stay dates rule: "20 Nov 2027". */
export function lastCheckInText(todayIso: string): string {
  const last = addDays(todayIso, BOOKING_HORIZON_DAYS - 1);
  const short = shortDate(last);
  return short === "" ? last : `${short} ${last.slice(0, 4)}`;
}

/** The trimmed name filter, or the error when it is too long. */
function nameFilter(name: string): { ok: true; value: string } | { ok: false } {
  const trimmed = name.trim();
  return Array.from(trimmed).length > MAX_HOTEL_NAME_FILTER ? { ok: false } : { ok: true, value: trimmed };
}

/**
 * The search the draft describes, or the reasons Knock is disabled, in field order (R04.4.1). `ok` exactly
 * when a place is chosen, the dates pass the shared rules for the guest's local today, and every room count
 * and child age is a whole number in range (P04.17).
 */
export function toState(
  d: FormDraft,
  todayIso: string,
): { ok: true; state: SearchState } | { ok: false; reasons: string[] } {
  const reasons: string[] = [];
  if (d.location === null) reasons.push(doorCopy.reasons.chooseDestination);

  if (d.range === null) {
    reasons.push(d.rangeInvalid ? stayDatesError(lastCheckInText(todayIso)) : doorCopy.reasons.chooseDates);
  } else {
    const [checkIn, checkOut] = d.range;
    const dates = validateSearchRequest({ checkIn, checkOut, rooms: [{ adults: 1, children: [] }] }, todayIso);
    if (!dates.ok) reasons.push(stayDatesError(lastCheckInText(todayIso)));
  }

  if (!isWhole(d.rooms.length, 1, MAX_ROOMS)) reasons.push(rangeError(doorCopy.guests.rooms, 1, MAX_ROOMS));
  d.rooms.forEach((room, r) => {
    if (!isWhole(room.adults, 1, MAX_ADULTS)) reasons.push(rangeError(adultsLabel(r + 1), 1, MAX_ADULTS));
    room.ages.forEach((age, c) => {
      if (!isWhole(age, 0, MAX_CHILD_AGE)) reasons.push(enterAgeReason(c + 1, r + 1));
    });
  });

  if (d.priceMax !== null && !isWhole(d.priceMax, 1, MAX_PRICE_FILTER)) reasons.push(priceMaxError);
  const name = nameFilter(d.name);
  if (!name.ok) reasons.push(nameFilterError);

  if (reasons.length > 0 || d.location === null || d.range === null || !name.ok) return { ok: false, reasons };

  const filter: NonNullable<SearchState["filter"]> = {};
  if (d.stars.length > 0) filter.stars = [...d.stars];
  if (d.priceMax !== null) filter.priceMax = d.priceMax;
  if (name.value !== "") filter.name = name.value;
  const state: SearchState = {
    location: { ...d.location },
    checkIn: d.range[0],
    checkOut: d.range[1],
    rooms: d.rooms.map((room) => ({ adults: room.adults as number, children: room.ages as number[] })),
  };
  if (d.sort !== "recommended") state.sort = d.sort;
  if (Object.keys(filter).length > 0) state.filter = filter;
  if (d.currency !== undefined) state.currency = d.currency;
  return { ok: true, state: normalizeSearchState(state) };
}

/**
 * The search `base` with the draft's sort and filters (the in-place door applies these at once, R04.8.3),
 * or null while a filter value is not valid (R04.8.12: the last valid filter stays in force).
 */
export function withSortAndFilters(base: SearchState, d: FormDraft): SearchState | null {
  if (d.priceMax !== null && !isWhole(d.priceMax, 1, MAX_PRICE_FILTER)) return null;
  const name = nameFilter(d.name);
  if (!name.ok) return null;
  const filter: NonNullable<SearchState["filter"]> = {};
  if (d.stars.length > 0) filter.stars = [...d.stars];
  if (d.priceMax !== null) filter.priceMax = d.priceMax;
  if (name.value !== "") filter.name = name.value;
  const next: SearchState = { ...base };
  delete next.sort;
  delete next.filter;
  if (d.sort !== "recommended") next.sort = d.sort;
  if (Object.keys(filter).length > 0) next.filter = filter;
  return normalizeSearchState(next);
}

/** True while any filter is set (Clear filters shows, R04.8.6). */
export function hasFilters(d: Pick<FormDraft, "stars" | "priceMax" | "name">): boolean {
  return d.stars.length > 0 || d.priceMax !== null || d.name.trim() !== "";
}

/** The draft with every filter removed and the sort kept. */
export function clearFilters(d: FormDraft): FormDraft {
  return { ...d, stars: [], priceMax: null, name: "" };
}
