// The search request built from the URL state (R04.8.5). Filters and sort go to the partner; nothing is
// filtered or sorted in the browser.
import type { SearchRequest } from "../../../shared/schemas/search";
import type { SearchState } from "../../lib/handoff/search-url";

/** Hotels per page, for polling and for "Show more hotels" (R04.7.5). */
export const PAGE_SIZE = 20;

/**
 * Maps the state one to one. `filter` only when the state has a filter value, with exactly those keys
 * (P04.10): the door's only filter is Stars. `filter.priceMax` and `filter.name` stay in the shared request
 * schema for the property-limited search of brief 05, which builds its own request. `currency` and `sort`
 * only when set. The stream request has no `page` or `perPage`.
 */
export function toSearchRequest(state: SearchState, page?: number, perPage?: number): SearchRequest {
  const req: SearchRequest = {
    location: { id: state.location.id, type: state.location.type },
    checkIn: state.checkIn,
    checkOut: state.checkOut,
    rooms: state.rooms.map((room) => ({ adults: room.adults, children: [...room.children] })),
  };
  if (page !== undefined) req.page = page;
  if (perPage !== undefined) req.perPage = perPage;
  if (state.currency !== undefined) req.currency = state.currency;
  if (state.sort !== undefined) req.sort = state.sort;
  const filter: NonNullable<SearchRequest["filter"]> = {};
  if (state.filter?.stars !== undefined) filter.stars = [...state.filter.stars];
  if (Object.keys(filter).length > 0) req.filter = filter;
  return req;
}
