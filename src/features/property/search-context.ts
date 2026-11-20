// The search the room door's offers belong to (R05.12.1, R05.12.2): the search keys from the query, read
// only with `decodeSearch`, and the `searchId` and start time from `HotelNavState`, read only with
// `readHotelNavState`. The `searchId` never comes from the query and is never changed: it is the session
// bound value the Worker handed out, passed back byte for byte.
import { DEFAULT_CURRENCY } from "../../../shared/currency";
import type { SupportedCurrency } from "../../../shared/currency";
import { parseIsoDate } from "../../../shared/search-request-rules";
import { hotelHref, readHotelNavState } from "../../lib/handoff/hotel-nav-state";
import { decodeSearch } from "../../lib/handoff/search-url";
import type { SearchState } from "../../lib/handoff/search-url";
import type { NavState, SearchContext } from "./types";

export type { NavState, SearchContext };

const DAY_MS = 86_400_000;
const FALLBACK_CURRENCY: SupportedCurrency = DEFAULT_CURRENCY;

/**
 * The search context of the page, or null when the query does not hold a whole valid search or the
 * navigation state is not a valid `HotelNavState` (a shared link, a new tab, a direct load). Then the page
 * shows its Check rates form (R05.8). Never throws, and never reads a `sid` or `st` query parameter.
 */
export function readSearchContext(params: URLSearchParams, navState: unknown, todayIso: string): SearchContext | null {
  try {
    const nav = readHotelNavState(navState);
    if (nav === null) return null;
    const decoded = decodeSearch(params, todayIso);
    if (!decoded.ok) return null;
    return {
      state: decoded.state,
      currency: decoded.state.currency ?? FALLBACK_CURRENCY,
      searchId: nav.searchId,
      startedAt: nav.searchStartedAt,
    };
  } catch {
    return null;
  }
}

/**
 * What the Check rates form starts from: the whole decoded search, or the valid parts of an incomplete one
 * (06's links back carry dates, rooms and currency only). Empty when nothing can be read. Never throws.
 */
export function prefillOf(params: URLSearchParams, todayIso: string): Partial<SearchState> {
  try {
    const decoded = decodeSearch(params, todayIso);
    return decoded.ok ? decoded.state : decoded.partial;
  } catch {
    return {};
  }
}

/** `/hotel/:id?<search keys>` for a whole or partial search, through `hotelHref`. Never carries a `searchId`. */
export function contextHref(propertyId: string, state: SearchState | Partial<SearchState>): string {
  return hotelHref(propertyId, state);
}

/** Calendar nights between the two ISO dates; 0 when either cannot be read or check-out is not after check-in. */
export function nightsOf(ctx: Pick<SearchState, "checkIn" | "checkOut">): number {
  const checkIn = parseIsoDate(ctx.checkIn);
  const checkOut = parseIsoDate(ctx.checkOut);
  if (checkIn === undefined || checkOut === undefined || checkOut <= checkIn) return 0;
  return Math.round((checkOut - checkIn) / DAY_MS);
}
