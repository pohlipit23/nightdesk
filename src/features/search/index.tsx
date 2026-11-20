// The search page at `/`: the search door, prefilled from its own query (a shared link, or the way back
// from /results) and from the parameters /results found invalid (R04.4.5).
import { useState } from "react";
import { useLocation } from "react-router";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import { decodeSearch, SEARCH_PARAMS } from "../../lib/handoff/search-url";
import type { SearchParam, SearchState } from "../../lib/handoff/search-url";
import { doorCopy } from "./copy";
import { SearchDoor } from "./search-door";
import { localTodayIso } from "./use-today";

/** The invalid parameter names /results passes in `location.state.invalid`; anything else is ignored. */
export function readInvalid(state: unknown): SearchParam[] {
  try {
    if (typeof state !== "object" || state === null) return [];
    const invalid = (state as { invalid?: unknown }).invalid;
    if (!Array.isArray(invalid)) return [];
    return SEARCH_PARAMS.filter((param) => invalid.includes(param));
  } catch {
    return [];
  }
}

/**
 * The prefill from the query, without any value /results named as invalid: a rejected value is never put
 * back in the form unchanged (R04.4.5).
 */
function prefill(search: string, invalid: readonly SearchParam[]): Partial<SearchState> {
  const decoded = decodeSearch(new URLSearchParams(search), localTodayIso(Date.now()));
  const out: Partial<SearchState> = decoded.ok ? { ...decoded.state } : { ...decoded.partial };
  const has = (...params: SearchParam[]) => params.some((p) => invalid.includes(p));
  if (has("loc", "lt", "ln")) delete out.location;
  if (has("in", "out")) {
    delete out.checkIn;
    delete out.checkOut;
  }
  if (has("rooms")) delete out.rooms;
  if (has("sort")) delete out.sort;
  if (has("cur")) delete out.currency;
  if (out.filter) {
    const filter = { ...out.filter };
    if (has("stars")) delete filter.stars;
    if (has("pmax")) delete filter.priceMax;
    if (has("name")) delete filter.name;
    if (Object.keys(filter).length > 0) out.filter = filter;
    else delete out.filter;
  }
  return out;
}

/** One history entry of `/`: its prefill and notice are read once, then the door owns its draft. */
function SearchEntry({ search, state }: { search: string; state: unknown }) {
  // Here, not in SearchPage: each entry's new heading takes focus and carries its own notice.
  useRouteAnnouncer(doorCopy.routeName);
  const [invalid] = useState(() => readInvalid(state));
  const [initial] = useState(() => prefill(search, invalid));
  return <SearchDoor mode="page" initial={initial} invalid={invalid} />;
}

export default function SearchPage() {
  const location = useLocation();
  // React Router keeps this component between two `/` entries; a new entry gets a new door and draft.
  return <SearchEntry key={location.key} search={location.search} state={location.state} />;
}
