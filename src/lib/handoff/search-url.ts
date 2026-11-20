// The URL codec for a search. Read by /, /results (brief 04), /hotel/:id (brief 05) and the ledger (brief 06).
// Search state lives in the query string so a search can be shared and survives a reload (R04.4.2).
import { SUPPORTED_CURRENCIES } from "../../../shared/currency";
import type { SupportedCurrency } from "../../../shared/currency";
import { LocationTypeSchema } from "../../../shared/schemas/place";
import type { LocationType } from "../../../shared/schemas/place";
import { SORT_VALUES } from "../../../shared/schemas/search";
import {
  MAX_ADULTS,
  MAX_CHILD_AGE,
  MAX_CHILDREN,
  MAX_ROOMS,
  parseIsoDate,
  validateSearchRequest,
} from "../../../shared/search-request-rules";

export type { LocationType };
export type SortValue = (typeof SORT_VALUES)[number];

export interface SearchState {
  location: { id: string; type: LocationType; name: string };
  /** ISO dates (YYYY-MM-DD), local calendar dates of the guest. */
  checkIn: string;
  checkOut: string;
  /** One entry per room. Child ages in the order entered. */
  rooms: { adults: number; children: number[] }[];
  /** Absent means Recommended. */
  sort?: Exclude<SortValue, "recommended">;
  /** Absent when no filter is set. `priceMax` is the whole stay, all rooms, in major units of the currency. */
  filter?: { stars?: number[]; priceMax?: number; name?: string };
  /** Absent means DEFAULT_CURRENCY. Typed as SupportedCurrency so it fits DoorOpened.currency as is. */
  currency?: SupportedCurrency;
}

/** Every query parameter of a search, in canonical order. */
export const SEARCH_PARAMS = ["loc", "lt", "ln", "in", "out", "rooms", "sort", "stars", "pmax", "name", "cur"] as const;
export type SearchParam = (typeof SEARCH_PARAMS)[number];

export type DecodeResult =
  | { ok: true; state: SearchState }
  | { ok: false; invalid: SearchParam[]; partial: Partial<SearchState> };

/** Star values the Stars filter offers (R04.8.2). */
export const STAR_FILTER_VALUES = [3, 4, 5] as const;
/**
 * Longest display name (`ln`) in characters (code points). The places endpoint caps place names at 200
 * (worker CAPTION_CAP), so any suggestion a guest can pick survives the URL.
 */
export const MAX_LOCATION_NAME = 200;
export const MAX_HOTEL_NAME_FILTER = 60;
export const MAX_PRICE_FILTER = 999_999;

const REQUIRED: readonly SearchParam[] = ["loc", "lt", "ln", "in", "out", "rooms"];
const DIGITS = /^\d{1,7}$/;
const ROOM = /^(\d{1,2})(?::(\d{1,2}(?:,\d{1,2})*))?$/;
const DAY_MS = 86_400_000;

function isWholeInRange(n: number, min: number, max: number): boolean {
  return Number.isInteger(n) && n >= min && n <= max;
}

/**
 * The one canonical form of a state: drops `sort: "recommended"`, sorts and de-duplicates stars, trims the
 * name, and drops empty filters, so `searchKey` is stable and a filter change is a new key.
 */
export function normalizeSearchState(state: SearchState): SearchState {
  const out: SearchState = {
    location: { id: state.location.id, type: state.location.type, name: state.location.name },
    checkIn: state.checkIn,
    checkOut: state.checkOut,
    rooms: state.rooms.map((room) => ({ adults: room.adults, children: [...room.children] })),
  };
  if (state.sort !== undefined && (state.sort as SortValue) !== "recommended") out.sort = state.sort;
  const filter = normalizeFilter(state.filter);
  if (filter) out.filter = filter;
  if (state.currency !== undefined) out.currency = state.currency;
  return out;
}

function normalizeFilter(filter: SearchState["filter"]): SearchState["filter"] | undefined {
  if (!filter) return undefined;
  const out: NonNullable<SearchState["filter"]> = {};
  if (filter.stars && filter.stars.length > 0) out.stars = [...new Set(filter.stars)].sort((a, b) => a - b);
  if (filter.priceMax !== undefined) out.priceMax = filter.priceMax;
  const name = filter.name?.trim();
  if (name) out.name = name;
  return Object.keys(out).length > 0 ? out : undefined;
}

function encodeRooms(rooms: SearchState["rooms"]): string {
  return rooms
    .map((room) => (room.children.length > 0 ? `${room.adults}:${room.children.join(",")}` : String(room.adults)))
    .join("_");
}

/**
 * Writes the parameters a partial state has, in canonical order, with the same encoders as `encodeSearch`.
 * Used by `hotelHref` for links that carry dates, rooms and currency but no location (brief 06).
 * A partial location (missing id, type or name) writes nothing for the location.
 */
export function encodeSearchParts(state: Partial<SearchState>): URLSearchParams {
  const params = new URLSearchParams();
  const sort = state.sort !== undefined && (state.sort as SortValue) !== "recommended" ? state.sort : undefined;
  const filter = normalizeFilter(state.filter);
  const loc = state.location;
  const hasLocation = loc !== undefined && loc.id !== undefined && loc.type !== undefined && loc.name !== undefined;
  const values: Record<SearchParam, string | undefined> = {
    loc: hasLocation ? loc.id : undefined,
    lt: hasLocation ? loc.type : undefined,
    ln: hasLocation ? loc.name : undefined,
    in: state.checkIn,
    out: state.checkOut,
    rooms: state.rooms ? encodeRooms(state.rooms) : undefined,
    sort,
    stars: filter?.stars ? filter.stars.join(",") : undefined,
    pmax: filter?.priceMax !== undefined ? String(filter.priceMax) : undefined,
    name: filter?.name,
    cur: state.currency,
  };
  for (const param of SEARCH_PARAMS) {
    const value = values[param];
    if (value !== undefined) params.set(param, value);
  }
  return params;
}

/** The query of a search: always loc, lt, ln, in, out, rooms; sort, stars, pmax, name, cur only when set. */
export function encodeSearch(state: SearchState): URLSearchParams {
  // encodeSearchParts applies the same canonical form as normalizeSearchState, so full and partial links
  // share one path.
  return encodeSearchParts(state);
}

/** The identity of a search, filters included: `encodeSearch(normalize(state)).toString()`. */
export function searchKey(state: SearchState): string {
  return encodeSearch(state).toString();
}

function addDaysIso(iso: string, days: number): string {
  const t = parseIsoDate(iso);
  return t === undefined ? iso : new Date(t + days * DAY_MS).toISOString().slice(0, 10);
}

const ONE_ROOM = [{ adults: 1, children: [] }];

function decodeRooms(raw: string): SearchState["rooms"] | undefined {
  const parts = raw.split("_");
  if (parts.length < 1 || parts.length > MAX_ROOMS) return undefined;
  const rooms: SearchState["rooms"] = [];
  for (const part of parts) {
    const m = ROOM.exec(part);
    if (!m) return undefined;
    const adults = Number(m[1]);
    const children = m[2] === undefined ? [] : m[2].split(",").map(Number);
    if (!isWholeInRange(adults, 1, MAX_ADULTS)) return undefined;
    if (children.length > MAX_CHILDREN) return undefined;
    if (!children.every((age) => isWholeInRange(age, 0, MAX_CHILD_AGE))) return undefined;
    rooms.push({ adults, children });
  }
  return rooms;
}

function decodeStars(raw: string): number[] | undefined {
  const values = raw.split(",");
  const stars: number[] = [];
  for (const value of values) {
    const n = Number(value);
    if (!/^\d$/.test(value) || !(STAR_FILTER_VALUES as readonly number[]).includes(n)) return undefined;
    stars.push(n);
  }
  return [...new Set(stars)].sort((a, b) => a - b);
}

/**
 * Reads a search from a query string. Never throws.
 * Every invalid parameter, and every missing required one, is listed in `invalid` in canonical order.
 * Every valid value is kept in `partial` (the location only when loc, lt and ln are all valid), so `/` can
 * prefill the form after a redirect (R04.4.5). A parameter given more than once is invalid. Unknown
 * parameters are ignored. An optional parameter with an empty value counts as not set.
 */
export function decodeSearch(params: URLSearchParams, todayIso: string): DecodeResult {
  const invalid = new Set<SearchParam>();
  const raw: Partial<Record<SearchParam, string>> = {};
  for (const param of SEARCH_PARAMS) {
    const all = params.getAll(param);
    if (all.length > 1) invalid.add(param);
    else if (all.length === 1 && all[0] !== "") raw[param] = all[0];
    else if (REQUIRED.includes(param)) invalid.add(param);
  }
  const partial: Partial<SearchState> = {};

  // Location.
  const id = raw.loc;
  if (id !== undefined && id.trim() === "") invalid.add("loc");
  const type = raw.lt === undefined ? undefined : LocationTypeSchema.safeParse(raw.lt);
  if (type && !type.success) invalid.add("lt");
  const name = raw.ln;
  if (name !== undefined && (name.trim() === "" || Array.from(name).length > MAX_LOCATION_NAME)) invalid.add("ln");
  if (id !== undefined && type?.success && name !== undefined && !invalid.has("loc") && !invalid.has("ln")) {
    partial.location = { id, type: type.data, name };
  }

  // Dates, against the guest's local today, with the shared rules.
  const checkIn = raw.in;
  const checkOut = raw.out;
  const inOk =
    checkIn !== undefined &&
    validateSearchRequest({ checkIn, checkOut: addDaysIso(checkIn, 1), rooms: ONE_ROOM }, todayIso).ok;
  if (checkIn !== undefined && !inOk) invalid.add("in");
  if (checkOut !== undefined) {
    const outOk = inOk
      ? validateSearchRequest({ checkIn: checkIn as string, checkOut, rooms: ONE_ROOM }, todayIso).ok
      : validateSearchRequest({ checkIn: addDaysIso(checkOut, -1), checkOut, rooms: ONE_ROOM }, todayIso).ok;
    if (!outOk) invalid.add("out");
  }
  if (inOk) partial.checkIn = checkIn;
  if (checkOut !== undefined && !invalid.has("out")) partial.checkOut = checkOut;

  // Rooms.
  if (raw.rooms !== undefined) {
    const rooms = decodeRooms(raw.rooms);
    if (rooms) partial.rooms = rooms;
    else invalid.add("rooms");
  }

  // Sort. "recommended" is valid and is the same as no sort.
  if (raw.sort !== undefined) {
    const sort = SORT_VALUES.find((value) => value === raw.sort);
    if (sort === undefined) invalid.add("sort");
    else if (sort !== "recommended") partial.sort = sort;
  }

  // Filters.
  const filter: NonNullable<SearchState["filter"]> = {};
  if (raw.stars !== undefined) {
    const stars = decodeStars(raw.stars);
    if (stars) filter.stars = stars;
    else invalid.add("stars");
  }
  if (raw.pmax !== undefined) {
    const n = Number(raw.pmax);
    if (DIGITS.test(raw.pmax) && isWholeInRange(n, 1, MAX_PRICE_FILTER)) filter.priceMax = n;
    else invalid.add("pmax");
  }
  if (raw.name !== undefined) {
    const trimmed = raw.name.trim();
    if (trimmed.length > MAX_HOTEL_NAME_FILTER) invalid.add("name");
    else if (trimmed !== "") filter.name = trimmed;
  }
  if (Object.keys(filter).length > 0) partial.filter = filter;

  // Currency.
  if (raw.cur !== undefined) {
    const cur = SUPPORTED_CURRENCIES.find((c): c is SupportedCurrency => c === raw.cur);
    if (cur === undefined) invalid.add("cur");
    else partial.currency = cur;
  }

  if (invalid.size > 0) {
    return { ok: false, invalid: SEARCH_PARAMS.filter((p) => invalid.has(p)), partial };
  }
  const state = partial as SearchState;
  // The checks above are the shared rules taken one parameter at a time. Confirm the whole request too,
  // so a state this returns is always one the Worker accepts.
  const whole = validateSearchRequest(state, todayIso);
  if (!whole.ok) {
    const rest: Partial<SearchState> = { ...state };
    let param: SearchParam;
    if (whole.path[0] === "checkIn") {
      delete rest.checkIn;
      param = "in";
    } else if (whole.path[0] === "checkOut") {
      delete rest.checkOut;
      param = "out";
    } else {
      delete rest.rooms;
      param = "rooms";
    }
    return { ok: false, invalid: [param], partial: rest };
  }
  return { ok: true, state: normalizeSearchState(state) };
}
