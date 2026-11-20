// The navigation state that travels with /hotel/:id in history.state (never in the URL), and the links
// between /results and /hotel/:id. Read by brief 05 (property page) and brief 06 (ledger).
import { encodeSearch, encodeSearchParts } from "./search-url";
import type { SearchState } from "./search-url";

export interface HotelNavState {
  v: 1;
  /** Exactly as received from the stream or the page (session bound). Pass it back unchanged. */
  searchId: string;
  /** Epoch ms from the injected clock when the search started. Offers expire at this + SEARCH_LIFETIME_MS. */
  searchStartedAt: number;
  /** Fallback heading for the hotel page until its own data loads (R05.1.5). */
  hotelName: string;
  /** 0-based, the same as DoorOpened.doorIndex. */
  doorIndex: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The guard for `location.state`. Returns a fresh HotelNavState with only its own keys, or null for any
 * other value (absent on a shared link, a new tab or a direct load).
 */
export function readHotelNavState(value: unknown): HotelNavState | null {
  // Never throws: a throwing getter or a revoked proxy reads as "no state".
  try {
    if (!isRecord(value)) return null;
    const { v, searchId, searchStartedAt, hotelName, doorIndex } = value;
    if (v !== 1) return null;
    if (typeof searchId !== "string" || searchId.length === 0) return null;
    if (typeof searchStartedAt !== "number" || !Number.isFinite(searchStartedAt) || searchStartedAt < 0) return null;
    if (typeof hotelName !== "string") return null;
    if (typeof doorIndex !== "number" || !Number.isInteger(doorIndex) || doorIndex < 0) return null;
    return { v: 1, searchId, searchStartedAt, hotelName, doorIndex };
  } catch {
    return null;
  }
}

// encodeURIComponent throws on a lone UTF-16 surrogate. Replace it with U+FFFD first, as URLSearchParams
// does, so building a link never throws.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function withQuery(path: string, params: URLSearchParams): string {
  const query = params.toString();
  return query === "" ? path : `${path}?${query}`;
}

/**
 * `/hotel/:id?<query>`. The id is URL-encoded, so it cannot add a path segment, a query or a fragment.
 * Precondition: the id is not "." or ".." (no encoding survives URL dot-segment rules for those; partner
 * hotel ids are opaque codes, never dot-only).
 * A full state writes exactly the /results query (`encodeSearch`). A partial state (06's links back to a
 * hotel: dates, rooms, currency, no location) writes only the parameters it has, in canonical order; the
 * hotel page then decodes it as `{ ok: false, partial }` and shows its Check rates form prefilled.
 */
export function hotelHref(propertyId: string, state: SearchState | Partial<SearchState>): string {
  const id = encodeURIComponent(propertyId.replace(LONE_SURROGATE, "�"));
  return withQuery(`/hotel/${id}`, encodeSearchParts(state));
}

/** `/results?<encodeSearch(state)>`, the way back to the hall when there is no history entry to return to. */
export function resultsHref(state: SearchState): string {
  return withQuery("/results", encodeSearch(state));
}
