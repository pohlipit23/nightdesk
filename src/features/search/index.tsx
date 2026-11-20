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

function prefill(search: string): Partial<SearchState> {
  const decoded = decodeSearch(new URLSearchParams(search), localTodayIso(Date.now()));
  return decoded.ok ? decoded.state : decoded.partial;
}

export default function SearchPage() {
  const location = useLocation();
  useRouteAnnouncer(doorCopy.routeName);
  // Read once per visit: the door owns its draft after that.
  const [initial] = useState(() => prefill(location.search));
  const [invalid] = useState(() => readInvalid(location.state));
  return <SearchDoor mode="page" initial={initial} invalid={invalid} />;
}
